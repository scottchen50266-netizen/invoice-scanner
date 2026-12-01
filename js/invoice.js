// 台灣電子發票 QR Code 解析 + 影像解碼
// 規格：左側 QR 前 77 碼為固定欄位，之後以 ":" 分隔；右側 QR 以 "**" 開頭，接續品項明細。
(function (global) {
  'use strict';

  const LEFT_RE = /^[A-Z]{2}\d{8}\d{7}\d{4}[0-9A-Fa-f]{16}\d{16}/;

  /** 判斷 QR 內容是左側、右側或其他 */
  function classify(text) {
    if (!text) return 'other';
    if (text.startsWith('**')) return 'right';
    if (text.length >= 77 && LEFT_RE.test(text)) return 'left';
    return 'other';
  }

  /** 從左側 QR 文字取得中文編碼參數 (0=Big5, 1=UTF-8, 2=Base64) */
  function getEncodingParam(leftText) {
    let rest = leftText.slice(77);
    if (rest.startsWith(':')) rest = rest.slice(1);
    const p = rest.split(':');
    return (p[3] || '').trim();
  }

  function bytesToLatin1(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  /** 依編碼把 QR 位元組轉成字串 */
  function decodeBytes(bytes, enc) {
    const label = enc === '0' ? 'big5' : 'utf-8';
    try {
      return new TextDecoder(label).decode(new Uint8Array(bytes));
    } catch (e) {
      return bytesToLatin1(bytes);
    }
  }

  function b64ToUtf8(s) {
    const bin = atob(s.trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

  function rocToIso(roc) {
    const y = parseInt(roc.slice(0, 3), 10) + 1911;
    return `${y}-${roc.slice(3, 5)}-${roc.slice(5, 7)}`;
  }

  function toNum(s) {
    const n = Number(String(s).trim());
    return Number.isFinite(n) ? n : null;
  }

  /**
   * 解析發票
   * @param {string} leftText 左側 QR 內容
   * @param {string|null} rightText 右側 QR 內容（含開頭 **）
   */
  function parseInvoice(leftText, rightText) {
    const head = leftText.slice(0, 77);
    const inv = {
      invoiceNo: head.slice(0, 10),
      rocDate: head.slice(10, 17),
      date: rocToIso(head.slice(10, 17)),
      random: head.slice(17, 21),
      sales: parseInt(head.slice(21, 29), 16),
      total: parseInt(head.slice(29, 37), 16),
      buyer: head.slice(37, 45),
      seller: head.slice(45, 53),
      items: [],
      qrCount: null,
      totalCount: null,
      encoding: '',
      hasRight: !!rightText,
      rawLeft: leftText,
      rawRight: rightText || '',
    };

    let rest = leftText.slice(77);
    if (rest.startsWith(':')) rest = rest.slice(1);
    const parts = rest.split(':');
    inv.qrCount = toNum(parts[1]);
    inv.totalCount = toNum(parts[2]);
    inv.encoding = (parts[3] || '').trim();

    let itemStr = parts.slice(4).join(':');
    if (rightText) {
      let r = rightText.slice(2);
      if (itemStr && r && !itemStr.endsWith(':') && !r.startsWith(':')) itemStr += ':';
      itemStr += r;
    }

    // Base64：先嘗試整段解碼，失敗再逐欄解碼品名
    let perFieldB64 = false;
    if (inv.encoding === '2') {
      const t = itemStr.trim().replace(/^:/, '');
      if (t && !t.includes(':') && B64_RE.test(t)) {
        try { itemStr = b64ToUtf8(t); } catch (e) { perFieldB64 = true; }
      } else {
        perFieldB64 = true;
      }
    }

    const f = itemStr.split(':').map((s) => s.trim());
    while (f.length && f[0] === '') f.shift();
    for (let i = 0; i < f.length; i += 3) {
      let name = f[i];
      const qty = f[i + 1] ? toNum(f[i + 1]) : null;
      const price = f[i + 2] ? toNum(f[i + 2]) : null;
      if (!name && qty === null && price === null) continue;
      if (perFieldB64 && name && B64_RE.test(name)) {
        try { name = b64ToUtf8(name); } catch (e) { /* 保留原文 */ }
      }
      inv.items.push({ name, qty, price });
    }

    // 狀態說明
    const notes = [];
    if (inv.totalCount !== null && inv.items.length < inv.totalCount) {
      if (inv.qrCount !== null && inv.qrCount < inv.totalCount) {
        notes.push(`QR 僅記載 ${inv.qrCount}/${inv.totalCount} 項`);
      } else if (!rightText) {
        notes.push('缺右側 QR，明細可能不完整');
      } else {
        notes.push(`明細 ${inv.items.length}/${inv.totalCount} 項`);
      }
    }
    inv.note = notes.join('；');
    inv.complete = notes.length === 0;
    return inv;
  }

  /** 左側 QR 是否還需要右側 QR 才能取得完整明細 */
  function needsRight(leftText) {
    const inv = parseInvoice(leftText, null);
    const want = Math.min(inv.qrCount ?? 0, inv.totalCount ?? 0);
    return inv.items.length < want;
  }

  // ---------------- 影像解碼 ----------------

  let detector = null;
  async function getDetector() {
    if (detector !== null) return detector;
    detector = false;
    try {
      if ('BarcodeDetector' in global) {
        const fmts = await global.BarcodeDetector.getSupportedFormats();
        if (fmts.includes('qr_code')) detector = new global.BarcodeDetector({ formats: ['qr_code'] });
      }
    } catch (e) { detector = false; }
    return detector;
  }

  /** 在 canvas 上用 jsQR 找出多個 QR（找到一個就塗白再找） */
  function jsqrMulti(canvas, maxCodes) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const out = [];
    for (let k = 0; k < maxCodes; k++) {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const res = global.jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
      if (!res || !res.binaryData || !res.binaryData.length) break;
      out.push(res);
      // 塗白已找到的 QR（稍微放大範圍）
      const L = res.location;
      const pts = [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner];
      const cx = pts.reduce((a, p) => a + p.x, 0) / 4;
      const cy = pts.reduce((a, p) => a + p.y, 0) / 4;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      pts.forEach((p, i) => {
        const x = cx + (p.x - cx) * 1.25;
        const y = cy + (p.y - cy) * 1.25;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
    }
    return out;
  }

  function drawScaled(source, sw, sh, maxDim, canvas, crop) {
    const c = crop || [0, 1];
    const cx = Math.round(sw * c[0]);
    const cw = Math.round(sw * (c[1] - c[0]));
    const s = Math.min(1, maxDim / Math.max(cw, sh));
    canvas.width = Math.round(cw * s);
    canvas.height = Math.round(sh * s);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, cx, 0, cw, sh, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function haveBoth(codes) {
    const left = codes.find((c) => classify(c.text) === 'left');
    if (!left) return false;
    if (codes.some((c) => classify(c.text) === 'right')) return true;
    return !needsRight(left.text);
  }

  function addUnique(list, items) {
    for (const it of items) if (!list.some((c) => c.text === it.text)) list.push(it);
  }

  /**
   * 從影像來源找出所有 QR 內容
   * @param source ImageBitmap / HTMLVideoElement / HTMLImageElement
   * @param {{fast?:boolean}} opts fast=true 用於即時掃描（較低解析度）
   * @returns {Promise<Array<{text:string}>>}
   */
  async function detectCodes(source, sw, sh, opts = {}) {
    const det = await getDetector();
    const codes = [];
    if (det) {
      try {
        const r = await det.detect(source);
        addUnique(codes, r.map((b) => ({ text: b.rawValue })));
        if (opts.fast || haveBoth(codes)) return codes;
      } catch (e) { /* 改用 jsQR */ }
    }
    if (!global.jsQR) return codes;
    // jsQR 在兩個 QR 並排時可能會認錯定位點，所以除了整張圖，也切成左右區塊各掃一次
    const canvas = document.createElement('canvas');
    const crops = opts.fast
      ? [[0, 1], [0, 0.5], [0.5, 1]]
      : [[0, 1], [0, 0.5], [0.5, 1], [0, 0.6], [0.4, 1], [0.25, 0.75]];
    const sizes = opts.fast ? [1280] : [1600, 2400, 1000];
    const raw = []; // {text(latin1), bytes}
    outer:
    for (const size of sizes) {
      for (const crop of crops) {
        drawScaled(source, sw, sh, crop[0] === 0 && crop[1] === 1 ? size : size * 0.75, canvas, crop);
        const found = jsqrMulti(canvas, opts.fast ? 2 : 3);
        addUnique(raw, found.map((r) => ({ text: bytesToLatin1(r.binaryData), bytes: r.binaryData })));
        if (haveBoth(raw)) break outer;
      }
    }
    // 依左側 QR 的編碼參數，把所有 QR 位元組解碼成文字
    const left = raw.find((c) => classify(c.text) === 'left');
    const enc = left ? getEncodingParam(left.text) : '1';
    addUnique(codes, raw.map((c) => ({ text: decodeBytes(c.bytes, enc) })));
    return codes;
  }

  /** 從 QR 內容清單組出發票（找不到左側 QR 回傳 null） */
  function buildInvoice(codes) {
    const left = codes.find((c) => classify(c.text) === 'left');
    if (!left) return null;
    const right = codes.find((c) => classify(c.text) === 'right');
    return parseInvoice(left.text, right ? right.text : null);
  }

  global.Invoice = { classify, parseInvoice, needsRight, detectCodes, buildInvoice, getDetector };
})(window);

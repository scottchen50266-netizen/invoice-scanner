(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const STORE_KEY = 'invoice-scanner.records.v1';

  let records = load();

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch (e) { return []; }
  }
  function save() { localStorage.setItem(STORE_KEY, JSON.stringify(records)); }

  // ---------------- 提示 ----------------
  let toastTimer = null;
  function toast(msg, type = '') {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast ' + type;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3000);
  }
  function vibrate(ms) { if (navigator.vibrate) navigator.vibrate(ms); }

  // ---------------- 新增紀錄 ----------------
  /** @returns {'added'|'updated'|'dup'} */
  function addRecord(inv) {
    const key = inv.invoiceNo + '|' + inv.date;
    const idx = records.findIndex((r) => r.invoiceNo + '|' + r.date === key);
    const rec = Object.assign({ id: Date.now() + Math.random().toString(16).slice(2), scannedAt: new Date().toISOString() }, inv);
    if (idx >= 0) {
      if (inv.items.length > records[idx].items.length) {
        rec.id = records[idx].id;
        records[idx] = rec;
        save(); render(rec.id);
        return 'updated';
      }
      return 'dup';
    }
    records.unshift(rec);
    save(); render(rec.id);
    return 'added';
  }

  function report(result, inv) {
    if (result === 'added') {
      vibrate(80);
      toast(`✅ 已新增 ${inv.invoiceNo}　$${inv.total}` + (inv.note ? `（${inv.note}）` : ''), inv.note ? '' : 'ok');
    } else if (result === 'updated') {
      vibrate(80);
      toast(`🔄 已補齊 ${inv.invoiceNo} 的明細`, 'ok');
    } else {
      toast(`⚠️ ${inv.invoiceNo} 已經掃過了`);
    }
  }

  // ---------------- 拍照掃描 ----------------
  async function loadImage(file) {
    if ('createImageBitmap' in window) {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        return { src: bmp, w: bmp.width, h: bmp.height };
      } catch (e) { /* fallback */ }
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    URL.revokeObjectURL(url);
    return { src: img, w: img.naturalWidth, h: img.naturalHeight };
  }

  $('photo').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const busy = document.createElement('div');
    busy.className = 'busy';
    busy.textContent = '🔍 辨識中…';
    document.body.appendChild(busy);
    try {
      const { src, w, h } = await loadImage(file);
      const codes = await Invoice.detectCodes(src, w, h);
      const inv = Invoice.buildInvoice(codes);
      if (!inv) {
        toast(codes.length ? '找到 QR Code，但不是電子發票左側的 QR Code' : '找不到 QR Code，請靠近一點、對焦清楚再拍', 'err');
        return;
      }
      report(addRecord(inv), inv);
    } catch (err) {
      console.error(err);
      toast('辨識失敗：' + err.message, 'err');
    } finally {
      busy.remove();
    }
  });

  // ---------------- 即時掃描（需要 HTTPS） ----------------
  const live = { stream: null, running: false, left: null, leftAt: 0, right: null, rightAt: 0, pauseUntil: 0, lastNo: '' };
  const canLive = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;

  if (!canLive) {
    $('liveBtn').disabled = true;
    $('liveHint').hidden = false;
    $('liveHint').textContent = '即時掃描需要 HTTPS（例如部署到 GitHub Pages 後的 App 版）。目前請使用「拍照掃描」。';
  }

  $('liveBtn').addEventListener('click', startLive);
  $('liveStop').addEventListener('click', stopLive);

  async function openCameraStream() {
    const tries = [
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      { video: { facingMode: 'environment' }, audio: false },
      { video: true, audio: false },
    ];
    let lastErr;
    for (const c of tries) {
      try { return await navigator.mediaDevices.getUserMedia(c); } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }

  async function startLive() {
    if (live.running) return;
    $('liveBtn').disabled = true;
    setLiveStatus('正在開啟相機…');
    $('liveBox').hidden = false;
    try {
      live.stream = await openCameraStream();
      const v = $('video');
      v.srcObject = live.stream;
      await v.play();
      live.running = true;
      live.left = live.right = null;
      live.firstLeftAt = 0;
      setLiveStatus('請將發票左右兩個 QR Code 同時對準鏡頭');
      liveLoop();
    } catch (err) {
      stopLive();
      const msg = '無法開啟相機：' + (err && err.message ? err.message : String(err));
      toast(msg, 'err');
      $('liveHint').hidden = false;
      $('liveHint').textContent = msg;
    } finally {
      $('liveBtn').disabled = false;
    }
  }

  function stopLive() {
    live.running = false;
    if (live.stream) live.stream.getTracks().forEach((t) => t.stop());
    live.stream = null;
    $('liveBox').hidden = true;
  }

  function setLiveStatus(s) { $('liveStatus').textContent = s; }

  async function liveLoop() {
    const v = $('video');
    while (live.running) {
      const now = Date.now();
      if (now >= live.pauseUntil && v.videoWidth) {
        try {
          const codes = await Invoice.detectCodes(v, v.videoWidth, v.videoHeight, { fast: true });
          handleLiveCodes(codes, Date.now());
        } catch (e) { console.warn(e); }
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  function handleLiveCodes(codes, now) {
    for (const c of codes) {
      const k = Invoice.classify(c.text);
      if (k === 'left') {
        if (live.left !== c.text) { live.left = c.text; live.firstLeftAt = 0; }
        live.leftAt = now;
      } else if (k === 'right') {
        live.right = c.text; live.rightAt = now;
      }
    }
    if (!live.left || now - live.leftAt > 4000) {
      if (codes.length === 0) setLiveStatus('請將發票左右兩個 QR Code 同時對準鏡頭');
      return;
    }
    const rightOk = live.right && Math.abs(live.rightAt - live.leftAt) < 3000;
    const needR = Invoice.needsRight(live.left);
    if (!needR || rightOk) {
      finishLive(Invoice.parseInvoice(live.left, rightOk ? live.right : null));
    } else {
      if (!live.firstLeftAt) live.firstLeftAt = now;
      setLiveStatus('已讀到左側 QR，請讓右側 QR 也入鏡…');
      // 超過 3 秒仍讀不到右側，就先以不完整明細加入
      if (now - live.firstLeftAt > 3000) finishLive(Invoice.parseInvoice(live.left, null));
    }
  }

  function finishLive(inv) {
    const res = addRecord(inv);
    report(res, inv);
    setLiveStatus(res === 'dup' ? `${inv.invoiceNo} 已經掃過，請換下一張` : `✅ ${inv.invoiceNo} 完成，請換下一張`);
    live.left = live.right = null;
    live.firstLeftAt = 0;
    live.pauseUntil = Date.now() + 1500;
  }

  // ---------------- 列表 ----------------
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function money(n) { return n === null || n === undefined || Number.isNaN(n) ? '' : Number(n).toLocaleString('zh-TW'); }

  function render(highlightId) {
    $('count').textContent = records.length + ' 筆';
    $('empty').hidden = records.length > 0;
    $('list').innerHTML = records.map((r) => {
      const items = r.items.length
        ? `<table class="items">${r.items.map((it) => `<tr><td>${esc(it.name)}</td><td class="n">× ${esc(it.qty ?? '')}</td><td class="n">$${esc(money(it.price))}</td></tr>`).join('')}</table>`
        : '<div class="meta">（QR Code 未提供品項明細）</div>';
      return `<article class="card${r.id === highlightId ? ' new' : ''}" data-id="${esc(r.id)}">
        <div class="card-head"><span class="inv-no">${esc(r.invoiceNo)}</span><span class="total">$${money(r.total)}</span></div>
        <div class="meta"><span>📅 ${esc(r.date)}</span><span>賣方 ${esc(r.seller)}</span>${r.buyer !== '00000000' ? `<span>買方 ${esc(r.buyer)}</span>` : ''}<span>未稅 $${money(r.sales)}</span><span>隨機碼 ${esc(r.random)}</span></div>
        ${r.note ? `<div class="note">⚠️ ${esc(r.note)}</div>` : ''}
        ${items}
        <details class="raw"><summary>原始 QR 內容</summary><pre>${esc(r.rawLeft)}\n${esc(r.rawRight)}</pre></details>
        <div class="card-foot"><button class="btn danger" data-del="${esc(r.id)}" type="button">刪除</button></div>
      </article>`;
    }).join('');
  }

  $('list').addEventListener('click', (e) => {
    const id = e.target.getAttribute && e.target.getAttribute('data-del');
    if (!id) return;
    const r = records.find((x) => x.id === id);
    if (r && confirm(`刪除 ${r.invoiceNo}？`)) {
      records = records.filter((x) => x.id !== id);
      save(); render();
    }
  });

  $('clearBtn').addEventListener('click', () => {
    if (!records.length) return;
    if (confirm(`確定清除全部 ${records.length} 筆資料？（建議先匯出 CSV）`)) {
      records = []; save(); render();
    }
  });

  // ---------------- CSV ----------------
  function csvCell(v, keepZero) {
    let s = v === null || v === undefined ? '' : String(v);
    if (keepZero && /^0\d+$/.test(s)) return `"=""${s}"""`;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function buildCsv(mode, excelFix) {
    const z = (v) => csvCell(v, excelFix);
    const c = (v) => csvCell(v, false);
    const rows = [];
    const scanned = (r) => new Date(r.scannedAt).toLocaleString('zh-TW', { hour12: false });
    if (mode === 'item') {
      rows.push(['發票號碼', '日期', '隨機碼', '總計', '買方統編', '賣方統編', '品名', '數量', '單價', '小計', '備註'].join(','));
      for (const r of records) {
        const list = r.items.length ? r.items : [{ name: '', qty: null, price: null }];
        for (const it of list) {
          const sub = it.qty !== null && it.price !== null ? Math.round(it.qty * it.price * 100) / 100 : '';
          rows.push([c(r.invoiceNo), c(r.date), z(r.random), c(r.total), z(r.buyer), z(r.seller), c(it.name), c(it.qty), c(it.price), c(sub), c(r.note)].join(','));
        }
      }
    } else {
      rows.push(['發票號碼', '日期', '隨機碼', '銷售額(未稅)', '總計', '買方統編', '賣方統編', '品項數', '品項明細', '備註', '掃描時間'].join(','));
      for (const r of records) {
        const detail = r.items.map((it) => `${it.name} x${it.qty ?? ''} @${it.price ?? ''}`).join('; ');
        const cnt = r.totalCount !== null ? `${r.items.length}/${r.totalCount}` : String(r.items.length);
        rows.push([c(r.invoiceNo), c(r.date), z(r.random), c(r.sales), c(r.total), z(r.buyer), z(r.seller), c(cnt), c(detail), c(r.note), c(scanned(r))].join(','));
      }
    }
    return '\uFEFF' + rows.join('\r\n') + '\r\n';
  }

  function csvData() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const name = `發票_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.csv`;
    const csv = buildCsv($('csvMode').value, $('excelFix').checked);
    return { name, csv };
  }

  function csvFile() {
    const { name, csv } = csvData();
    return new File([csv], name, { type: 'text/csv;charset=utf-8' });
  }

  const cap = window.Capacitor;
  const isNative = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());

  async function nativeShareCsv(name, csv) {
    const { Filesystem, Share } = cap.Plugins;
    const res = await Filesystem.writeFile({ path: name, data: csv, directory: 'CACHE', encoding: 'utf8' });
    await Share.share({ title: '發票 CSV', url: res.uri });
  }

  $('exportBtn').addEventListener('click', async () => {
    if (!records.length) { toast('沒有資料可以匯出'); return; }
    const { name, csv } = csvData();
    // 1. Android APK：開啟系統「另存新檔」，可自選資料夾與檔名
    if (isNative && cap.Plugins && cap.Plugins.SaveAs) {
      try {
        await cap.Plugins.SaveAs.save({ fileName: name, mimeType: 'text/csv', content: csv });
        toast(`已儲存 ${records.length} 筆：${name}`, 'ok');
      } catch (e) {
        if (e.message !== 'canceled') toast('儲存失敗：' + e.message, 'err');
      }
      return;
    }
    if (isNative && cap.Plugins && cap.Plugins.Filesystem) {
      try {
        await cap.Plugins.Filesystem.writeFile({ path: name, data: csv, directory: 'DOCUMENTS', encoding: 'utf8' });
        toast(`已儲存到「文件」資料夾：${name}`, 'ok');
      } catch (e) {
        try {
          await nativeShareCsv(name, csv);
        } catch (err) {
          if (err.message !== 'Share canceled') toast('匯出失敗：' + err.message, 'err');
        }
      }
      return;
    }
    // 2. 支援另存新檔的瀏覽器（如桌面版 Chrome / Edge）
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: 'CSV 檔案', accept: { 'text/csv': ['.csv'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(csv);
        await writable.close();
        toast(`已儲存 ${records.length} 筆：${handle.name}`, 'ok');
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
        // 若失敗則退回一般下載
      }
    }
    // 3. 一般瀏覽器下載（存到「下載」資料夾）
    const f = new File([csv], name, { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`已匯出 ${records.length} 筆：${f.name}`, 'ok');
  });

  // 分享（Android 可直接傳到 LINE / Gmail / 雲端硬碟）
  if (isNative && cap.Plugins && cap.Plugins.Share) {
    $('shareBtn').hidden = false;
  } else {
    try {
      const probe = new File(['x'], 'x.csv', { type: 'text/csv' });
      if (navigator.canShare && navigator.canShare({ files: [probe] })) $('shareBtn').hidden = false;
    } catch (e) { /* 不支援 */ }
  }

  $('shareBtn').addEventListener('click', async () => {
    if (!records.length) { toast('沒有資料可以分享'); return; }
    try {
      if (isNative && cap.Plugins && cap.Plugins.Share) {
        const { name, csv } = csvData();
        await nativeShareCsv(name, csv);
      } else {
        await navigator.share({ files: [csvFile()], title: '發票 CSV' });
      }
    } catch (e) {
      if (e.name !== 'AbortError' && e.message !== 'Share canceled') toast('分享失敗：' + e.message, 'err');
    }
  });

  // 記住 CSV 設定
  for (const id of ['csvMode', 'excelFix']) {
    const el = $(id);
    const saved = localStorage.getItem('invoice-scanner.' + id);
    if (saved !== null) el.type === 'checkbox' ? (el.checked = saved === '1') : (el.value = saved);
    el.addEventListener('change', () => localStorage.setItem('invoice-scanner.' + id, el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value));
  }

  // ---------------- PWA ----------------
  if (!isNative && 'serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW 註冊失敗', e));
  }

  render();
  window.__app = { buildCsv, addRecord, get records() { return records; } };
})();

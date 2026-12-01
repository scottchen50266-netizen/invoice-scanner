# 🧾 台灣電子發票 QR Code 掃描器

手機拍照或即時掃描台灣電子發票的左右兩個 QR Code，自動解析發票號碼、日期、金額、統編與品項明細，並支援多筆匯出 `.csv`（含 UTF-8 BOM，Excel 開啟不會亂碼）。

同時支援三種使用方式：**Android APK 安裝檔**、**電腦熱點網頁版**、**PWA 網頁 App**。

## 功能特色
- **同時解析左右兩個 QR Code**：自動合併品項明細，支援 UTF-8、Big5、Base64 編碼；缺少右側 QR 或商家未寫入完整明細時會提醒。
- **重複掃描保護**：同一張發票不會重複新增；如果原本明細不完整，重掃時會自動補齊。
- **兩種 CSV 格式**：可隨時切換「一張發票一列」或「一個品項一列」，並可勾選「Excel 保留開頭 0」（保留統編與隨機碼開頭的 `0`）。
- **自選保存位置**：在 Android APK 版按「⬇️ 匯出 CSV」會開啟系統**另存新檔**介面，可自行挑選手機資料夾（下載、文件、SD 卡、Google 雲端硬碟等）並修改檔名；也可以按「📤 分享」直接傳到 LINE / Gmail。
- **本機自動暫存**：資料存在本機 `localStorage`，關閉 App 或重新整理不會不見。

---

## 一、免費雲端打包成 Android `.apk`（推薦，電腦免裝工具）

這個專案已設定好 Capacitor 與 GitHub Actions，電腦完全不需要裝 Node.js 或 Android Studio：

1. 到 [GitHub](https://github.com) 建立一個新的 Repository（公開或私人皆可，例如 `invoice-scanner`）。
2. 把 `invoice-scanner` 資料夾內的**所有檔案與資料夾**（包含隱藏的 `.github/`）上傳到這個 Repository，確保 `package.json`、`index.html`、`.github/workflows/build-apk.yml` 在最外層。
   > 若用網頁版上傳：建立 Repository 後點 `uploading an existing file`，把資料夾內全部檔案拖進去並按 **Commit changes**。
3. 上傳完成後，點上方頁籤 **Actions**，會看到 **Build Android APK** 正在執行（約 2～3 分鐘）。
4. 等它變成綠色勾勾 ✅ 後點進去，在最下方的 **Artifacts** 下載 `invoice-scanner-apk`（解壓縮後就是 `app-debug.apk`）。
5. 把 `app-debug.apk` 傳到 Android 手機點開安裝（若系統詢問「允許安裝未知應用程式」，點允許即可）。

> APK 版內建相機權限與 HTTPS 本機環境，**「📷 拍照掃描」與「🔴 即時掃描」都可離線直接使用**，而且「⬇️ 匯出 CSV」可直接自選保存資料夾。

---

## 二、電腦熱點 + 手機直接用網頁（免上傳 GitHub）

1. 開啟 Windows「設定」→「網路和網際網路」→「行動熱點」，讓手機連上。
2. 對 `allow-firewall.bat` 按右鍵 → **以系統管理員身分執行**（只需做一次，開放 `8000` 連接埠）。
3. 點兩下 `start.bat`，用手機瀏覽器開啟畫面顯示的網址（通常是 `http://192.168.137.1:8000/`），按「📷 拍照掃描」即可使用。

> 註：區域網路 HTTP 模式下，瀏覽器會停用「🔴 即時掃描」，請使用「📷 拍照掃描」。

---

## 三、檔案結構
- `index.html` / `css/style.css` — 主頁面與手機版樣式
- `js/invoice.js` — 台灣電子發票 QR Code 解析與影像多碼辨識
- `js/app.js` — 拍照、即時掃描、清單管理、CSV 匯出（含 APK 另存新檔）與分享
- `vendor/jsQR.js` — 本機離線 QR Code 解碼函式庫
- `package.json` / `capacitor.config.json` — Capacitor Android 打包設定
- `.github/workflows/build-apk.yml` — GitHub Actions 自動編譯 `.apk` 工作流程
- `tools/prepare-web.js` / `tools/patch-android.js` — 打包前整理網頁檔、加入相機權限與 Android 原生另存新檔外掛（`SaveAsPlugin`）
- `start.bat` / `allow-firewall.bat` / `tools/serve.ps1` — Windows 區域網路啟動腳本
- `manifest.webmanifest` / `sw.js` / `icons/` — PWA 安裝與離線快取設定

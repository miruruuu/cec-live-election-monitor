# 115年地方公職人員選舉｜中選會即時開票監控儀表板

每分鐘自動向[中央選舉委員會計票資訊查詢網站](https://vote.cec.gov.tw/home/zh-TW)爬取最新開票結果，並可自行勾選在螢幕上同時顯示多個縣市的即時儀表板。

## 啟動方式

需要 Node.js 20+（無須安裝任何第三方套件）：

```bash
npm start
```

啟動後於瀏覽器開啟：`http://127.0.0.1:3000`

可透過環境變數調整埠號與位址：

```bash
PORT=8080 HOST=0.0.0.0 npm start
```

## GitHub Pages 部署與免費每分鐘更新（Cloudflare Worker）

1. **GitHub Pages（開箱即用，約每 5 分鐘更新）**：
   - 本專案內含 [deploy-pages.yml](.github/workflows/deploy-pages.yml)，每次推送至 `main` 或每 5 分鐘排程會自動抓取最新開票快照並部署 `public/` 至 GitHub Pages。
2. **Cloudflare Worker 免費版（維持每 60 秒即時爬取）**：
   - 線上版已預設連線至專屬 Cloudflare Worker（限制僅允許本 GitHub Pages 網域呼叫，且內建 45 秒快取與前端 15 秒手動更新冷卻；若超過免費額度會自動退回 GitHub 靜態快照）。
   - 若自行 Fork 部署，可將 `cloudflare/worker.js` 部署至自己的 Cloudflare Workers 並修改 `public/app.js` 中的 `DEFAULT_WORKER_URL`。

## 執行測試

```bash
npm test
```

## 功能特色

- **每分鐘自動同步**：內建 60 秒倒數自動更新（含手動「立即更新」與暫停開關），並自動標示與上一分鐘相比增加的票數（`+票數`）。
- **自由勾選顯示縣市**：涵蓋全臺 22 縣市（依六都、北、中、南、東、離島分組），支援搜尋（「台/臺」自動相容）、單區全選/取消、六都快選、全選與全清，勾選狀態會自動儲存於瀏覽器 `localStorage`。
- **多欄同螢幕排版**：可切換自動排版或固定 1–4 欄、欄位顯示／隱藏（號次、姓名、性別、得票數、得票率%、推薦之政黨，附「重設」按鈕）、投票率概況開關，以及依區域順序、開票進度或戰況膠著度排序；政黨欄位會完整顯示全名不截斷。

# 阿瓦隆｜祕密角色分配

阿瓦隆（The Resistance: Avalon）免主持人角色分配器。選好 5–10 位玩家後，大家輪流用同一支手機私下查看身分與陣營提示，最後公開座位表。

**Demo：** <https://zhaohoulin.github.io/avalon_role_setting/>

## 使用方式

1. 選擇玩家人數。
2. 將手機交給第一位玩家；確認沒人偷看後，按「查看我的角色」。
3. 記住自己的身分與提示，按鈕收起卡片並交給下一位。
4. 全員看完後查看座位表；需要重來時按「重新洗牌」。

角色只在目前瀏覽器記憶體中產生，不會送到伺服器或儲存在 localStorage。重新整理會重新洗牌；結束頁會顯示座位與角色，請等所有人都看完再查看。

## 多人連線

每人用自己的手機：建房、掃 QR code 或輸入房碼加入、在大廳等人到齊，開始後只看自己的牌。原本「一支手機傳著看」的玩法不變。

- **開啟方式**：建置或開發時設定環境變數 `NUXT_PUBLIC_MULTIPLAYER_API`，值是後端 Worker 的網址（例如 `https://rooms.example`，結尾不加斜線）。沒設定時首頁和以前完全一樣，沒有多人連線入口。後端見 `worker/README.md`。
- **頁面**：`/play`。`/play?room=<房碼>` 直接進房，或帶著房碼的加入表單；換手機的 QR code 會連到 `/play?room=<房碼>#move=<代碼>`。程式在 `app/pages/play.vue`，API、即時連線、中文說明與座位記憶分別在 `app/utils/` 的 `multiplayer.js`、`live-room.js`、`multiplayer-text.js`、`seat-store.js`。
- **這支手機存了什麼**：只在 `localStorage` 存座位憑證與玩家 id，鍵名是 `avalon-seat:<房碼>`，另有 `avalon-seat:last` 記最後一次的房碼（首頁用它顯示「回到房間」）。角色牌不存，每次都向後端取得。離開房間、座位換到別支手機或被移出時會刪除。
- **保密**：憑證、申請座位用的 key、換手機代碼都不顯示、不放進網址的查詢字串、不寫進 console。換手機代碼只在網址 `#` 後面，讀到後立即用 `history.replaceState` 拿掉。角色牌蓋住時，角色資料不在 DOM 裡，按住才顯示。

## 開發

需要 Node.js 22.22.3+、24.15.0+ 或 26+。

```sh
npm ci
npm test
npm run dev
```

Nuxt 4 靜態正式建置：

```sh
NUXT_APP_BASE_URL=/avalon_role_setting/ npm run generate
```

產物位於 `.output/public/`，會預先產生首頁、5–10 人局與舊版網址導向頁。

## 部署 GitHub Pages

```sh
./deploy.sh
```

這會建立靜態產物並推送至 `gh-pages` 分支；不會自動部署。執行前請確認已切換至預期版本並有 GitHub push 權限。

## 實作

- Nuxt 4、Vue 3；單頁動態玩家人數路由，保留 `/fiveRoles`–`/tenRoles` 舊網址導向。
- 隨機 Fisher–Yates 洗牌；角色組成沿用舊版 5–10 人設定。
- 私密提示保留梅林／派西維爾／邪惡陣營與莫德雷德、奧伯倫規則。
- `node:test` 單元測試涵蓋角色組成、洗牌、資訊可見性、輸入邊界及原創角色圖徽完整性。

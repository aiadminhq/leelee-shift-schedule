# 李李班表與業績助手 (Lee Lee Shift & Sales Assistant)

可安裝、可離線使用的 PWA，提供排班、工時統計、特休計算，以及每日／每月業績與 VIP 獎金記錄。

## 功能
- 月曆排班（點日期選班別，可連續輸入）
- 工時統計與目標比對（31天175h / 30天167h / 2月159h，國定假日與特休每日 -8h）
- 特休（年假）依勞基法第38條週年制計算
- 台灣國定假日與補假顯示
- **業績分頁**：當日業績與成交 VIP 數分開輸入（VIP 有 `+1`/`−1`），VIP 單筆獎金預設 700 元且可調整，全月即時重算
- 簡易 Excel 風格每日明細表（Enter 下一列、Tab 下一格、本月合計列）
- 匯出 `.xlsx`（含 SUM 與 VIP 獎金公式）、`.csv`、複製表格貼到 Excel；匯出 PNG 班表圖片與文字班表
- 深淺色主題、JSON 備份／匯入（含業績資料）
- **Google 試算表同步**：貼公開試算表連結即可唯讀讀取；加上 Apps Script 網址與同步密碼即可雙向同步（設定方式見 [`apps-script/README.md`](apps-script/README.md)）

## 計算規則
| 項目 | 公式 |
|---|---|
| 當日 VIP 獎金 | `vipCount × vipBonusUnit` |
| 當日總計 | `amount + 當日 VIP 獎金` |
| 本月總計 | `Σ amount + Σ vipCount × vipBonusUnit` |

## 檔案結構
```
index.html              主應用（單檔，含 CSS/JS）
manifest.webmanifest    PWA 安裝資訊
sw.js                   Service Worker（預快取、離線開啟、版本更新提示）
icons/                  icon-192 / icon-512 / icon-maskable-512 / apple-touch-icon / icon.svg
apps-script/Code.gs     Google 試算表同步後端（貼到試算表的 Apps Script）
templates/              Google 試算表範本（.xlsx，上傳後轉成 Google 試算表）
```

## 資料
- 儲存在瀏覽器 `localStorage` 的 `leelee-shift-v1`（資料版本 `v: 2`）。
- 舊版 `v: 1` 資料讀取時自動補上 `vipBonusUnit: 700` 與 `sales: {}`，不影響既有班表。
- 安裝後會請求瀏覽器將資料標為持久保存；仍建議定期從「設定」匯出 JSON 備份。

## 使用與部署
- 本機預覽：`python3 -m http.server 8000` 後開啟 `http://localhost:8000/`（Service Worker 需 HTTPS 或 localhost，直接雙擊 `index.html` 只能使用基本功能，無法離線安裝）。
- 部署：`.github/workflows/pages.yml` 會在推送到 `main` 時自動部署到 GitHub Pages（網址：`https://aiadminhq.github.io/leelee-shift-schedule/`）。首次使用需在 Settings → Pages → Source 選「GitHub Actions」。PR 只跑檔案檢查，不會部署。所有路徑皆為相對路徑，也可放到其他 HTTPS 靜態主機。
- 手機開啟網址後「加入主畫面」即可像 App 一樣使用並離線開啟。
- **發布新版本**：修改程式後請同步調整 `sw.js` 內的 `VERSION`，使用者開啟時會看到「有新版本可用」提示。

## 授權
MIT License

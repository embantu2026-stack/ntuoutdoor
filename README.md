# 台大 EMBA 門外社：報名與管理網站

純靜態網站，放在 **GitHub Pages**；登入和資料庫用 **Firebase**（Google 登入＋Firestore，免費方案就夠用）。
不需要自己架伺服器，也不需要編譯：改完檔案 push 到 GitHub 就上線。

## 功能

| 頁面 | 給誰用 | 內容 |
|---|---|---|
| `index.html` 首頁 | 所有人 | 社團宗旨、時間地點、注意事項、公告（後台可編輯） |
| `register.html` 報名 | 新社員 | Google 登入 → 5 步驟報名表（規則同意、基本資料、級別、其他、繳費）→ 進度頁 |
| `admin.html` 後台 | 幹部 | 審核名單、匯款與 LINE 對帳、公告管理、網站設定 |

**報名者**
- 系統依填寫的資料自動產生 LINE 社群暱稱（`中文全名-身分別-花名`，例：`陳美雲-107A-女王`、`張小惠-107眷-00`），附「複製」按鈕
- 進度頁會顯示：匯款核對、加入 LINE、暱稱是否符合、核准狀態，以及管理員的備註
- 在「審核中／退回修改」時可以自己修改資料
- 從 LINE 點開連結時，會自動改用手機的外部瀏覽器開啟（LINE 內建瀏覽器不能用 Google 登入）

**管理員**
- 審核名單：每筆資料都可以直接改「匯款狀態／已加入 LINE／實際暱稱／審核狀態」，自動儲存
  - 輸入社群裡的實際暱稱，系統會自動判斷是否符合規則；不符合時會自動寫一則「請改名為…」的備註給申請人看
  - 三項都 OK 時會出現「✓ 核准」按鈕
  - 篩選：未結案、匯款待核對、未加入 LINE、暱稱未符合、可核准、申請人修改過資料
  - 後五碼重複會標示「重複」
  - 匯出 CSV（Excel 可直接開）
- 對帳工具
  - **匯款對帳**：把網銀入帳明細貼上，自動用後五碼比對，一鍵標記「已核對」（後五碼重複的不會自動標記）
  - **LINE 名單比對**：把社群成員暱稱貼上（一行一位），找出：已加入且符合、已加入但暱稱不符、報名了卻沒加入、**在社群裡但沒有報名的人**
- 公告管理、網站設定（入社費、匯款帳號、LINE 邀請連結、首頁文字）

## 先看看效果（示範模式）

`js/config.js` 裡的 Firebase 設定還沒填時，網站會用「示範模式」執行，資料只存在你的瀏覽器裡。
在這個資料夾開終端機執行：

```bash
python3 -m http.server 8000
```

然後打開 http://localhost:8000。在報名頁登入會是「示範社員」，在後台登入會是「示範管理員」。

---

## 正式上線步驟

### 1. 建立 Firebase 專案（約 10 分鐘）

1. 到 https://console.firebase.google.com 建立專案（Google Analytics 可以不開）
2. **專案總覽 → 新增應用程式 → 網頁 (</>)**，取個名字，不用勾 Hosting。
   複製畫面上的 `firebaseConfig`，把 `apiKey`、`authDomain`、`projectId`、`appId` 貼進 `js/config.js`
   （這組 apiKey 本來就是公開的，可以放在 GitHub；真正的保護靠下面的安全規則）
3. **Authentication → 開始使用 → 登入方式 → Google → 啟用**
4. **Firestore Database → 建立資料庫**，位置選 `asia-east1（台灣）`，選「正式版模式」
5. **Firestore → 規則**：把 `firestore.rules` 整份貼上，按「發布」

### 2. 新增管理員

**第一位**管理員要在 Firestore 手動建立：**開始集合** → 集合 ID 填 `admins` → 文件 ID 填管理員的 Gmail（全小寫，要和登入用的 Email 完全一樣）→ 加一個欄位 `name`（字串）→ 儲存。

之後的管理員直接在後台的「**管理員**」分頁新增或移除即可（不能移除自己，避免沒人能登入後台）。

### 3. 放上 GitHub Pages

1. 在 GitHub 建一個新的 repository（免費帳號的 Pages 需要 public repo；程式碼公開沒關係，個資都在 Firebase）
2. 把這個資料夾的檔案 push 上去
3. Repository → **Settings → Pages** → Source 選 `Deploy from a branch`，Branch 選 `main`、`/ (root)` → Save
4. 幾分鐘後網址會是 `https://<你的帳號>.github.io/<repo 名稱>/`
5. 回到 Firebase：**Authentication → 設定 → 授權網域 → 新增網域**，加入 `<你的帳號>.github.io`

### 4.（可選）自訂網域

不買網域也能用 github.io 網址先上線。之後買了網域（例如 `ntuemba-outdoor.tw`）：

1. 在網域商的 DNS 設定：
   - `www` 新增 **CNAME** → `<你的帳號>.github.io`
   - 根網域（`@`）新增 4 筆 **A** 記錄：`185.199.108.153`、`185.199.109.153`、`185.199.110.153`、`185.199.111.153`
2. GitHub → Settings → Pages → **Custom domain** 填網域 → Save，等 DNS 生效後勾 **Enforce HTTPS**
3. Firebase → Authentication → 授權網域，加入新網域（`www.` 和不含 `www.` 的都加）

### 5. 第一次登入後台

打開 `admin.html` 用管理員帳號登入 → **網站設定**：填入社費、銀行、帳號、戶名、LINE 社群邀請連結 → 儲存。
（匯款帳號存在資料庫，報名者登入後才看得到，不會出現在 GitHub 上。）

---

## 馬拉松團報上傳（自動轉送 iRunner）

同學在 `marathon.html` 用 Google 登入，上傳大會的團報 Excel。系統先檢查格式，通過後自動送到運動筆記（iRunner）後台匯入，同學在同一頁就能看到結果。
幹部在 `marathon-admin.html`（管理後台有連結）看所有上傳、iRunner 登入狀態，也能重送。

```
同學 ──上傳──▶ Cloud Function「relay」── 檢查、整理格式、存進 Firestore（marathonJobs）
                                     │
                Firestore 有新的一筆 ──▶「onMarathonJob」── 用幹部的 iRunner 登入狀態匯入
                每 10 分鐘 ──────────▶「marathonTick」── 保持 iRunner 登入、送出等待中的
```

- 網站本身還是放在 GitHub Pages。轉送程式在 `functions/`，部署到同一個 Firebase 專案的 **Cloud Functions**（台灣機房 asia-east1）。
- iRunner 沒有公開 API，這是模擬幹部在後台按「確定匯入團報訂單」。iRunner 改版時 `functions/lib/irunner.js` 可能要跟著改。
- 同一份內容重複上傳不會再送一次。送出途中斷線、不確定有沒有成功時，會標成「待幹部確認」，**不會自動重送**，避免重複報名。

### 報名進度頁（progress.html）

- 登入 Google 就能看各班、各組別的報名隊伍、人數與繳費狀態（不顯示任何個人資料）。
- 資料由 Cloud Functions 每 30 分鐘用管理者的 iRunner 登入讀取「篩選訂單」與各訂單頁，存在 Firestore `marathonProgress/latest`（`config.json` 的 `progressMinutes` 可調整）。
- iRunner 狀態為「逾期」（超過繳費期限）的隊伍會另外列出，不算進隊數與人數；後台改成「已取消」後就不再顯示。
- 校友組、企業聯隊、小小馬依報名項目自動分類；在校生的班級從「團體名稱」或「小隊名稱」裡的級別判斷（例如 115C）。判斷錯或看不出來的，管理員在進度頁下方「幹部工具」指定，填「隱藏」可以不列入（例如測試訂單）。
- 各班統計表：競賽組（21K）、歡樂組（10.5K）的隊數與已繳／未繳；小小馬另計人數。

## 第一次部署

1. Firebase Console → 左下角 **升級** → 選 **Blaze（用多少付多少）** 並綁信用卡。Cloud Functions 一定要 Blaze；這個用量在免費額度內，通常每月 0 元。建議到 Google Cloud 的「預算與快訊」設一個 100 元的提醒。
2. 在電腦安裝 Firebase 工具並登入（只要做一次）：
   ```bash
   npm install -g firebase-tools
   ```
   ```bash
   firebase login
   ```
3. 在這個資料夾（網站根目錄）部署：
   ```bash
   cd functions && npm install && cd ..
   ```
   ```bash
   firebase deploy --only functions
   ```
   第一次會問要不要開啟幾個 Google Cloud API，都回答 Yes。完成後畫面會顯示 `relay` 的網址，應該是
   `https://asia-east1-ntuoutdoor-38ea6.cloudfunctions.net/relay`。如果不一樣，請改 `js/config.js` 的 `MARATHON.relayUrl`，以及 `marathon.html`、`marathon-admin.html` 最上面 CSP 的 `connect-src`。
4. 把網站 push 到 GitHub（GitHub Pages 會自動更新）。
5. 打開 `marathon-admin.html`，依畫面說明貼上 iRunner 的登入 Cookie，確認顯示「登入中」。
6. 目前是**測試模式**（`functions/config.json` 的 `dryRun: true`）：上傳只檢查、不送出。自己上傳幾份確認沒問題後，把 `dryRun` 改成 `false`，再執行一次 `firebase deploy --only functions`。
7. 正式模式下先上傳一份 **1–2 人的測試團報**，到 iRunner 後台確認訂單正確，再開放給同學。

### 設定（`functions/config.json`，改完要重新部署）

| 欄位 | 說明 |
|---|---|
| `actid` | iRunner 活動編號（iRunner 後台網址 `/dashboard/858/...` 裡的數字） |
| `dryRun` | `true` 只檢查不送出；`false` 正式送到 iRunner |
| `ageBaseDate` | 判斷「未滿 18 歲要填監護人」的基準日，請改成比賽日 |
| `allowedOrigins` | 可以呼叫的網站網址 |
| `notifyWebhook` | 選填。登入失效或需要人工確認時通知（Slack／Discord／Teams 的 webhook 網址） |
| `importOptions` | 對應 iRunner 匯入頁的選項：`isfree` 訂單付費（0 全付費、1 全免費、2–6 其他組合）、`paymode` 付款方式（`ECCVS` 超商代碼、`ECATM` ATM，`bankcode` 選銀行）、`checkin` 報到方式、其餘 `chk_*` 等勾選框 |

### iRunner 登入失效時

Cookie 過期、在 iRunner 按了登出，或平台要求重新登入，都會讓登入失效。這時上傳的檔案會停在「等待轉送」，不會遺失。到 `marathon-admin.html` 貼上新的 Cookie 後會自動繼續送出。

### 本機測試（不需要 Firebase，也不會送到 iRunner）

1. 暫時把 `js/config.js` 的 `apiKey` 改成 `YOUR_` 開頭，網站就會進入示範模式（**測完記得改回來，不要 commit**）
2. 開兩個終端機：
   ```bash
   cd functions && npm install && npm run dev
   ```
   ```bash
   python3 -m http.server 8000
   ```
3. 打開 http://localhost:8000/marathon.html（示範社員）與 http://localhost:8000/marathon-admin.html（示範管理員）

---

## 檔案說明

```
index.html          首頁（公開資訊、公告）
register.html       報名頁
admin.html          管理後台
css/style.css       樣式
js/config.js        ★ Firebase 設定、網站名稱、預設文字
js/store.js         資料層入口（自動選 Firebase 或示範模式）
js/store-firebase.js
js/store-demo.js
js/common.js        共用工具、LINE 暱稱規則（suggestLineName）
js/register.js      報名流程
js/admin.js         後台
js/home.js          首頁
marathon.html       馬拉松團報上傳（js/marathon.js）
marathon-admin.html 馬拉松團報管理（js/marathon-admin.js）
js/marathon-common.js 呼叫 Cloud Functions 的共用工具
functions/          Cloud Functions：檢查 Excel、轉送 iRunner（lib/excel.js、lib/irunner.js、lib/core.js）
firebase.json       部署設定（firebase deploy --only functions）
firestore.rules     ★ Firestore 安全規則（貼到 Firebase Console）
```

## 資料安全

- 報名者只能讀寫**自己**那一筆，而且不能改審核欄位；審核通過後就不能再改資料
- 只有 `admins` 名單裡的 Email 能看全部名單、改審核狀態、發公告、改設定、管理管理員名單
- 匯款帳號與 LINE 邀請連結只給已登入者讀取
- 報名表有個資法第 8 條告知與同意勾選
- 後台的 CSV 匯出含個資，下載後請妥善保管

## 費用

Firebase 免費方案（Spark）每天 5 萬次讀取、2 萬次寫入，社團規模用不完。GitHub Pages 免費。只有自訂網域需要付費（約每年幾百元）。

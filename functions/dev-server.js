// 本機測試：不用 Firebase，資料存在 functions/.data/，登入用網站示範模式的假帳號。
//   cd functions && npm install && npm run dev
//   另開一個終端機在網站根目錄：python3 -m http.server 8000
//   打開 http://localhost:8000/marathon.html（js/config.js 的 Firebase 設定要先改成 YOUR_ 開頭才會進入示範模式）
// 預設是測試模式（不會送到 iRunner）。
const { createDb } = require('./lib/db');
const { cfg, createApp, sendJob, tick } = require('./lib/core');

const db = createDb();
const app = createApp(db, { onQueued: (id) => sendJob(db, id).catch(console.error) });
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`本機轉送伺服器 http://localhost:${port}（${cfg.dryRun ? '測試模式' : '正式模式'}）`));
setInterval(() => tick(db).catch(console.error), cfg.keepAliveMinutes * 60 * 1000);

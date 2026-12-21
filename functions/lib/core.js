// 轉送的核心：排隊送出、保持登入、網站 API。Cloud Functions（index.js）和本機測試（dev-server.js）共用。
const crypto = require('crypto');
const express = require('express');
const Busboy = require('busboy');
const { parseAndValidate } = require('./excel');
const { IRunnerClient } = require('./irunner');
const progress = require('./progress');

const cfg = require('../config.json');
if (process.env.DRY_RUN !== undefined) cfg.dryRun = process.env.DRY_RUN !== '0';

const log = (...a) => console.log(...a);

// 狀態：queued 排隊 / sending 送出中 / sent 已匯入 / failed 退件 / waiting_login 等管理者更新登入
//       / uncertain 不確定是否已匯入（要人工確認） / dry_run 測試模式
const pub = (j) => ({ id: j.id, team: j.team, leaderName: j.leaderName, members: j.members, status: j.status,
  message: j.message, createdAt: j.createdAt, sentAt: j.sentAt || null });

function makeClient(db) {
  return new IRunnerClient({
    actid: cfg.actid,
    importOptions: cfg.importOptions,
    loadSession: async () => (await db.getSession()).cookies || {},
    saveSession: (c) => db.saveCookies(c),
    onStatus: (st) => db.saveLoginStatus(st),
    base: process.env.IRUNNER_BASE || undefined, // 只在測試時指向假的 iRunner
    log,
  });
}

async function notify(text) {
  log('[通知]', text);
  const url = process.env.NOTIFY_WEBHOOK || cfg.notifyWebhook;
  if (!url) return;
  try {
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, content: text }) });
  } catch (e) { log('通知失敗', e.message); }
}

/** 送出一份（狀態必須是 queued，會先搶下來改成 sending，避免重複送） */
async function sendJob(db, id) {
  const now = () => new Date().toISOString();
  if (cfg.dryRun) {
    await db.claimJob(id, 'queued', 'dry_run', { message: '測試模式：檢查通過，尚未實際送到 iRunner', sentAt: now() });
    return 'dry_run';
  }
  if (!(await db.claimJob(id, 'queued', 'sending', { message: '正在送到 iRunner…', sendingAt: now() }))) return 'skip';
  const job = await db.getJob(id);
  const r = await makeClient(db).importTeam(await db.getFile(id), `${id}.xlsx`, `門外社網站上傳 ${id}｜${job.team}`);
  if (r.ok) await db.updateJob(id, { status: 'sent', message: r.message, sentAt: now() });
  else if (r.needLogin) {
    await db.updateJob(id, { status: 'waiting_login', message: r.message });
    await notify('門外社網站：iRunner 登入已失效，有團報等待轉送，請到「馬拉松團報管理」更新登入狀態');
  } else if (r.uncertain) {
    await db.updateJob(id, { status: 'uncertain', message: r.message + '\n請幹部到 iRunner 確認；沒有匯入的話在管理頁按「重新送出」' });
    await notify(`門外社網站：團報 ${id}（${job.team}）送出結果不確定，請到 iRunner 確認`);
  } else if (r.retry) await db.updateJob(id, { status: 'queued', message: r.message + '（稍後自動重試）' });
  else await db.updateJob(id, { status: 'failed', message: r.message });
  log(`[轉送] ${id} ${job.team} → ${r.ok ? '成功' : r.message}`);
  return r.ok ? 'sent' : r.needLogin ? 'need_login' : 'other';
}

/** 依上傳順序把排隊中的送出；登入失效就停 */
async function processQueue(db) {
  const queued = (await db.findJobsByStatus('queued')).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const j of queued) {
    const r = await sendJob(db, j.id);
    if (r === 'need_login') break;
    if (r === 'sent' || r === 'other') await new Promise((s) => setTimeout(s, 3000));
  }
}

/** 從 iRunner 重新讀取報名進度（同時間只跑一個） */
let syncing = null;
async function syncProgress(db) {
  if (syncing) return syncing;
  syncing = (async () => {
    const orders = await progress.fetchOrders(makeClient(db));
    const snap = progress.toSnapshot(orders);
    await db.saveProgress(snap);
    log(`[進度] 讀到 ${snap.orders.length} 張訂單`);
    return snap;
  })().finally(() => { syncing = null; });
  return syncing;
}
/** 管理者手動指定＋設定檔固定排除的訂單（例如測試訂單） */
async function allOverrides(db) {
  const ov = await db.getOverrides();
  for (const code of cfg.hiddenOrders || []) ov[code] = progress.HIDE;
  return ov;
}
const PROGRESS_EVERY_MS = (cfg.progressMinutes || 30) * 60 * 1000;

/** 定時執行：保持 iRunner 登入、登入恢復後送出等待中的、處理卡住的 */
async function tick(db) {
  // 送出中超過 10 分鐘（程式中斷）→ 不知道有沒有送到，改成要人工確認
  const stale = Date.now() - 10 * 60 * 1000;
  for (const j of await db.findJobsByStatus('sending')) {
    const full = await db.getJob(j.id);
    if (!full.sendingAt || Date.parse(full.sendingAt) < stale) {
      await db.updateJob(j.id, { status: 'uncertain', message: '送出途中程式中斷，請幹部到 iRunner 確認；沒有匯入的話按「重新送出」' });
    }
  }
  if (cfg.dryRun) return processQueue(db);
  const before = (await db.getSession()).loggedIn;
  const ok = await makeClient(db).keepAlive();
  if (ok) {
    for (const j of await db.findJobsByStatus('waiting_login')) await db.updateJob(j.id, { status: 'queued', message: '排隊中，即將送到 iRunner' });
    await processQueue(db);
    const p = await db.getProgress();
    if (!p || Date.now() - Date.parse(p.updatedAt) > PROGRESS_EVERY_MS - 60 * 1000) {
      try { await syncProgress(db); } catch (e) { log('[進度] 更新失敗：' + e.message); }
    }
  } else if (before === true) {
    await notify('門外社網站：iRunner 登入已失效，請到「馬拉松團報管理」更新登入狀態');
  }
}

// ---------- 讀取上傳的檔案（Cloud Functions 會先把 body 讀成 req.rawBody） ----------
function readUpload(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let bb;
    try { bb = Busboy({ headers: req.headers, limits: { files: 1, fileSize: maxBytes } }); } catch { return resolve(null); }
    let file = null;
    bb.on('file', (name, stream, info) => {
      const chunks = [];
      stream.on('data', (c) => chunks.push(c));
      stream.on('limit', () => reject(Object.assign(new Error('too big'), { code: 'LIMIT' })));
      stream.on('end', () => { if (name === 'file') file = { buffer: Buffer.concat(chunks), filename: info.filename || '' }; });
    });
    bb.on('close', () => resolve(file));
    bb.on('error', reject);
    if (req.rawBody) bb.end(req.rawBody); else req.pipe(bb);
  });
}

/**
 * 網站 API
 * @param {object} db
 * @param {{onQueued?: (id:string) => void}} [hooks]  本機測試時上傳後直接送出；Cloud Functions 用 Firestore 觸發
 */
function createApp(db, hooks = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    const o = req.headers.origin;
    if (o && cfg.allowedOrigins.includes(o)) {
      res.set({ 'Access-Control-Allow-Origin': o, Vary: 'Origin',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '3600' });
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    res.set('Cache-Control', 'no-store');
    next();
  });

  async function auth(req, res, next) {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!token || token === 'null') return res.status(401).json({ error: '請先登入' });
    try {
      const t = await db.verifyToken(token);
      req.user = { uid: t.uid, email: (t.email || '').toLowerCase(), verified: !!t.email_verified };
      next();
    } catch { res.status(401).json({ error: '登入已過期，請重新整理頁面' }); }
  }
  async function adminOnly(req, res, next) {
    if (req.user.verified && (await db.isAdmin(req.user.email))) return next();
    res.status(403).json({ error: '沒有管理權限' });
  }

  // 誰可以上傳：預設只有門外社已核准社員與管理員，避免陌生人借用幹部的 iRunner 權限建立訂單
  async function uploader(req, res, next) {
    const isAdmin = req.user.verified && (await db.isAdmin(req.user.email));
    if (!isAdmin) {
      if (cfg.uploaders !== 'any' && !(await db.isApprovedMember(req.user.uid))) {
        return res.status(403).json({ error: '只有門外社已核准的社員可以上傳。還沒入社請先到「報名入社」，已入社請用報名時的 Google 帳號登入。' });
      }
      const mine = (await db.listJobsByUid(req.user.uid)).filter((j) => j.status !== 'failed');
      if (mine.length >= cfg.maxUploadsPerUser) {
        return res.status(429).json({ error: `每個帳號最多上傳 ${cfg.maxUploadsPerUser} 份團報，需要更多請聯絡幹部。` });
      }
    }
    next();
  }

  app.post('/api/upload', auth, uploader, async (req, res) => {
    try {
      let f;
      try { f = await readUpload(req, cfg.maxUploadMB * 1024 * 1024); }
      catch (e) { return res.status(400).json({ errors: [e.code === 'LIMIT' ? `檔案太大（上限 ${cfg.maxUploadMB} MB）` : '上傳失敗'] }); }
      if (!f || !f.buffer.length) return res.status(400).json({ errors: ['請選擇 Excel 檔案'] });
      const r = parseAndValidate(f.buffer, { ageBaseDate: cfg.ageBaseDate });
      if (r.errors.length) return res.status(422).json({ errors: r.errors });

      // 同一份內容重複上傳不再送一次（避免重複建立訂單）
      const hash = crypto.createHash('sha256').update(JSON.stringify([r.leader, r.members])).digest('hex');
      const dup = await db.findJobByHash(hash);
      if (dup) return res.json({ duplicate: true, job: pub(dup) });

      const id = new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomBytes(3).toString('hex');
      const job = {
        id, hash, uid: req.user.uid, email: req.user.email,
        team: r.leader[0] || r.leader[4], leaderName: r.leader[4], members: r.members.length,
        status: 'queued', message: '排隊中，即將送到 iRunner', createdAt: new Date().toISOString(), sentAt: null,
        originalName: String(f.filename).slice(0, 120),
      };
      await db.createJob(job, r.workbook);
      log(`[上傳] ${id} ${job.team} ${job.members} 人 ${job.email}`);
      hooks.onQueued?.(id);
      res.json({ job: pub(job) });
    } catch (e) { log('[上傳錯誤]', e); res.status(500).json({ errors: ['伺服器錯誤，請稍後再試'] }); }
  });

  app.get('/api/my-jobs', auth, async (req, res) => res.json((await db.listJobsByUid(req.user.uid)).map(pub)));

  // 報名進度：登入 Google 就能看（只有班級、組別、隊名、人數、繳費狀態）
  app.get('/api/progress', auth, async (req, res) => {
    res.json(progress.summarize(await db.getProgress(), await allOverrides(db)));
  });

  const admin = express.Router();
  admin.use(auth, adminOnly, express.json({ limit: '64kb' }));
  admin.get('/state', async (req, res) => {
    const s = await db.getSession();
    res.json({
      dryRun: cfg.dryRun, actid: cfg.actid, importOptions: cfg.importOptions,
      login: { hasCookies: !!s.cookies && Object.keys(s.cookies).length > 0, loggedIn: s.loggedIn ?? null, lastCheck: s.lastCheck || null, savedAt: s.savedAt || null },
      jobs: (await db.listJobs()).map((j) => ({ ...pub(j), email: j.email, originalName: j.originalName })),
    });
  });
  admin.post('/session', async (req, res) => {
    const cookie = String(req.body.cookie || '').trim();
    if (!cookie.includes('=')) return res.status(400).json({ error: 'Cookie 格式不對' });
    const c = makeClient(db);
    await c.setCookieHeader(cookie);
    const ok = await c.keepAlive();
    log(`[管理] ${req.user.email} 更新 iRunner 登入：${ok ? '成功' : '失敗'}`);
    if (ok) await tick(db);
    res.json({ loggedIn: ok });
  });
  admin.post('/check', async (req, res) => res.json({ loggedIn: await makeClient(db).keepAlive() }));
  admin.post('/jobs/:id/retry', async (req, res) => {
    const j = await db.getJob(req.params.id);
    if (!j) return res.status(404).json({ error: '找不到' });
    if (!['failed', 'uncertain', 'waiting_login', 'dry_run'].includes(j.status)) return res.status(409).json({ error: '這份已送出或正在排隊' });
    await db.updateJob(j.id, { status: 'queued', message: `幹部 ${req.user.email} 重新送出` });
    await processQueue(db);
    res.json({ ok: true });
  });
  admin.post('/jobs/:id/mark-sent', async (req, res) => {
    const j = await db.getJob(req.params.id);
    if (!j || j.status !== 'uncertain') return res.status(409).json({ error: '只有「待幹部確認」的可以標記' });
    await db.updateJob(j.id, { status: 'sent', message: `幹部 ${req.user.email} 確認 iRunner 已匯入`, sentAt: new Date().toISOString() });
    res.json({ ok: true });
  });
  admin.get('/progress', async (req, res) => {
    const p = await db.getProgress();
    const ov = await allOverrides(db);
    res.json({ updatedAt: p?.updatedAt || null, hide: progress.HIDE,
      orders: (p?.orders || []).map((o) => ({ code: o.code, status: o.status, teamName: o.teamName, people: o.people,
        teams: o.teams.map((t) => t.subteam).filter(Boolean), classAuto: progress.autoLabel(o), classOverride: ov[o.code] || '' })) });
  });
  admin.post('/progress/sync', async (req, res) => {
    try { const s = await syncProgress(db); res.json({ ok: true, orders: s.orders.length, updatedAt: s.updatedAt }); }
    catch (e) { res.status(e.needLogin ? 409 : 502).json({ error: e.needLogin ? 'iRunner 登入已失效，請先更新登入狀態' : '讀取 iRunner 失敗：' + e.message }); }
  });
  admin.post('/progress/class', async (req, res) => {
    const code = String(req.body.code || '');
    const cls = String(req.body.cls || '').trim().slice(0, 20);
    if (!/^[A-Z0-9]{3,30}$/.test(code)) return res.status(400).json({ error: '訂單編號不對' });
    await db.setOverride(code, cls);
    log(`[管理] ${req.user.email} 設定訂單 ${code} 班級：${cls || '（自動）'}`);
    res.json({ ok: true });
  });
  admin.get('/jobs/:id/file', async (req, res) => {
    const j = await db.getJob(req.params.id);
    const f = j && (await db.getFile(j.id));
    if (!f) return res.status(404).end();
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.attachment(`${j.id}.xlsx`).send(f);
  });
  app.use('/api/admin', admin);

  return app;
}

module.exports = { cfg, createApp, sendJob, processQueue, tick, syncProgress };

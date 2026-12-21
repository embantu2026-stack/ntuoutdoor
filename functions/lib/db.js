// 資料存放：正式環境用 Firestore（和網站同一個 Firebase 專案），本機測試用 .data/ 資料夾。
//
// Firestore 集合（只有 Cloud Functions 能讀寫；網頁端被 firestore.rules 預設擋住）：
//   marathonJobs/{id}          每一份上傳：團體、人數、狀態、iRunner 回覆、整理後的 Excel
//   marathonPrivate/irunner    管理者的 iRunner 登入 Cookie 與登入狀態
//   marathonProgress/latest    從 iRunner 讀到的報名進度快照（只有團名、組別、人數、繳費狀態，沒有個資）
//   marathonProgress/overrides 管理者手動指定的訂單班級
//   admins/{email}             沿用網站原本的管理員名單（只讀）
const fs = require('fs');
const path = require('path');

const LIST_FIELDS = ['uid', 'email', 'team', 'leaderName', 'members', 'status', 'message', 'createdAt', 'sentAt', 'hash', 'originalName'];

function firestoreDb() {
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp();
  const fdb = admin.firestore();
  const jobs = fdb.collection('marathonJobs');
  const session = fdb.doc('marathonPrivate/irunner');
  const progress = fdb.doc('marathonProgress/latest');
  const overrides = fdb.doc('marathonProgress/overrides');
  const plain = (snap) => {
    if (!snap.exists) return null;
    const { file, ...d } = snap.data();
    return { id: snap.id, ...d };
  };
  const list = async (q) => (await q.select(...LIST_FIELDS).get()).docs.map(plain);
  return {
    verifyToken: (t) => admin.auth().verifyIdToken(t),
    async isAdmin(email) { return (await fdb.doc(`admins/${email}`).get()).exists; },
    /** 門外社報名審核通過的社員 */
    async isApprovedMember(uid) {
      const s = await fdb.doc(`applications/${uid}`).get();
      return s.exists && s.data().review?.status === 'approved';
    },
    async getSession() { const s = await session.get(); return s.exists ? s.data() : {}; },
    async saveCookies(cookies) { await session.set({ cookies, savedAt: new Date().toISOString() }, { merge: true }); },
    async saveLoginStatus(st) { await session.set(st, { merge: true }); },
    async createJob(job, file) { await jobs.doc(job.id).set({ ...job, file }); },
    async getJob(id) { return plain(await jobs.doc(id).get()); },
    async getFile(id) { const s = await jobs.doc(id).get(); return s.exists ? Buffer.from(s.data().file) : null; },
    async updateJob(id, patch) { await jobs.doc(id).update(patch); },
    /** 只有狀態還是 from 時才改成 to（避免兩個程序同時送同一份） */
    async claimJob(id, from, to, patch = {}) {
      return fdb.runTransaction(async (tx) => {
        const s = await tx.get(jobs.doc(id));
        if (!s.exists || s.data().status !== from) return false;
        tx.update(jobs.doc(id), { status: to, ...patch });
        return true;
      });
    },
    listJobs: () => list(jobs.orderBy('createdAt', 'desc')),
    async listJobsByUid(uid) { return (await list(jobs.where('uid', '==', uid))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); },
    findJobsByStatus: (status) => list(jobs.where('status', '==', status)),
    async findJobByHash(hash) { return (await list(jobs.where('hash', '==', hash))).find((j) => j.status !== 'failed') || null; },
    async getProgress() { const s = await progress.get(); return s.exists ? s.data() : null; },
    async saveProgress(p) { await progress.set(p); },
    async getOverrides() { const s = await overrides.get(); return s.exists ? s.data().map || {} : {}; },
    async setOverride(code, cls) {
      const map = await this.getOverrides();
      if (cls) map[code] = cls; else delete map[code];
      await overrides.set({ map });
    },
  };
}

// ---- 本機測試用：存在 functions/.data/ ----
function localDb() {
  const dir = path.join(__dirname, '..', '.data');
  fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
  const P = (f) => path.join(dir, f);
  const read = (f, d) => { try { return JSON.parse(fs.readFileSync(P(f), 'utf8')); } catch { return d; } };
  const write = (f, v) => fs.writeFileSync(P(f), JSON.stringify(v, null, 1));
  const all = () => read('jobs.json', []);
  const admins = (process.env.DEV_ADMINS || 'admin@demo.local').split(',').map((s) => s.trim().toLowerCase());
  const approved = (process.env.DEV_APPROVED || 'member@demo.local').split(',').map((s) => s.trim().toLowerCase());
  const db = {
    async verifyToken(t) {
      if (!t.startsWith('dev:')) throw new Error('bad token');
      const email = t.slice(4).toLowerCase();
      return { uid: 'dev-' + email, email, email_verified: true };
    },
    async isAdmin(email) { return admins.includes(email); },
    async isApprovedMember(uid) { return approved.includes(uid.replace(/^dev-/, '')); },
    async getSession() { return read('session.json', {}); },
    async saveCookies(cookies) { write('session.json', { ...read('session.json', {}), cookies }); },
    async saveLoginStatus(st) { write('session.json', { ...read('session.json', {}), ...st }); },
    async createJob(job, file) { fs.writeFileSync(P(`files/${job.id}.xlsx`), file); write('jobs.json', [...all(), job]); },
    async getJob(id) { return all().find((j) => j.id === id) || null; },
    async getFile(id) { try { return fs.readFileSync(P(`files/${id}.xlsx`)); } catch { return null; } },
    async updateJob(id, patch) { write('jobs.json', all().map((j) => (j.id === id ? { ...j, ...patch } : j))); },
    async claimJob(id, from, to, patch = {}) {
      const j = await db.getJob(id);
      if (!j || j.status !== from) return false;
      await db.updateJob(id, { status: to, ...patch });
      return true;
    },
    async listJobs() { return all().reverse(); },
    async listJobsByUid(uid) { return all().filter((j) => j.uid === uid).reverse(); },
    async findJobsByStatus(s) { return all().filter((j) => j.status === s); },
    async findJobByHash(h) { return all().find((j) => j.hash === h && j.status !== 'failed') || null; },
    async getProgress() { return read('progress.json', null); },
    async saveProgress(p) { write('progress.json', p); },
    async getOverrides() { return read('overrides.json', {}); },
    async setOverride(code, cls) {
      const map = read('overrides.json', {});
      if (cls) map[code] = cls; else delete map[code];
      write('overrides.json', map);
    },
  };
  return db;
}

// 在 Cloud Functions 上（有 K_SERVICE）一律用 Firestore 與真正的 Google 登入驗證，不可能進入本機測試模式
const createDb = () => (process.env.DEV_AUTH === '1' && !process.env.K_SERVICE ? localDb() : firestoreDb());

module.exports = { createDb };

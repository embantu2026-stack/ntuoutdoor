// 示範模式：所有資料存在這台瀏覽器的 localStorage，方便在設定 Firebase 前先看畫面與流程。
const KEY = 'mws-demo-v2';
const USER_KEY = 'mws-demo-user';
const now = () => new Date().toISOString();

const MEMBER = { uid: 'demo-member', email: 'member@demo.local', displayName: '示範社員', photoURL: '' };
const ADMIN = { uid: 'demo-admin', email: 'admin@demo.local', displayName: '示範管理員', photoURL: '' };

function seed() {
  const base = {
    nameEn: '', birthday: '1980-01-01', phone: '0912345678', lineId: '', emergencyName: '家人',
    emergencyPhone: '0922000000', referrer: '', goals: ['健康'], payDate: '', agreeRules: true,
    agreePrivacy: true, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
  };
  return {
    admins: {
      [ADMIN.email]: { name: '示範管理員' },
      'leader@demo.local': { name: '示範社長', addedBy: ADMIN.email, addedAt: '2026-12-01T10:00:00Z' },
    },
    applications: {
      a1: { ...base, uid: 'a1', email: 'queen@example.com', nameZh: '陳美雲', nameEn: 'May Chen', nickname: '女王',
        identity: '本人', program: 'EMBA', cohort: '107', classGroup: 'A 班', track: '財金組', gobi: '戈14A',
        payLast5: '12345', lineName: '陳美雲-107A-女王',
        review: { status: 'approved', payment: 'verified', lineJoined: true, lineActualName: '陳美雲-107A-女王',
          lineNameStatus: 'ok', note: '', reviewedAt: '2026-12-02T10:00:00Z', reviewedBy: 'admin@demo.local' } },
      a2: { ...base, uid: 'a2', email: 'daming@example.com', nameZh: '林光明', nickname: '大明',
        identity: '本人', program: 'iMBA', cohort: '1', classGroup: '', track: '', gobi: 'N/A',
        payLast5: '54321', lineName: '林光明-i1-大明', createdAt: '2026-12-10T09:00:00Z', updatedAt: '2026-12-10T09:00:00Z' },
      a3: { ...base, uid: 'a3', email: 'hui@example.com', nameZh: '張小惠', nickname: '',
        identity: '眷屬', program: 'EMBA', cohort: '107', classGroup: '', track: '', gobi: 'N/A',
        referrer: '陳美雲', payLast5: '67890', lineName: '張小惠-107眷-00',
        review: { status: 'pending', payment: 'verified', lineJoined: true, lineActualName: '小惠',
          lineNameStatus: 'mismatch', note: '請把 LINE 社群暱稱改為「張小惠-107眷-00」', reviewedAt: '2026-12-11T10:00:00Z',
          reviewedBy: 'admin@demo.local' } },
      a4: { ...base, uid: 'a4', email: 'nobita@example.com', nameZh: '吳偉雄', nickname: '大雄',
        identity: '本人', program: 'GMBA', cohort: '10', classGroup: '', track: '', gobi: 'N/A',
        payLast5: '11111', lineName: '吳偉雄-G10-大雄',
        review: { status: 'pending', payment: 'problem', lineJoined: false, lineActualName: '',
          lineNameStatus: 'unchecked', note: '查無此筆匯款，請確認後五碼', reviewedAt: '2026-12-11T10:00:00Z',
          reviewedBy: 'admin@demo.local' } },
    },
    settings: {
      private: { fee: 2500, feeNote: '一次匯款，終身會員，加贈衣保袋', bankName: '（示範）某某銀行',
        bankCode: '000', account: '0000-0000-0000', holder: '（示範）戶名', lineInvite: 'https://line.me/' },
    },
    posts: {
      p1: { title: '歡迎加入門外社！', body: '每週二晚上七點，台大田徑場司令台見。\n第一次來請先完成線上報名。',
        pinned: true, date: '2026-12-01', createdAt: '2026-12-01T00:00:00Z' },
    },
  };
}

function load() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(KEY)); } catch { /* ignore */ }
  if (!d) { d = seed(); save(d); }
  return d;
}
function save(d) { localStorage.setItem(KEY, JSON.stringify(d)); }
const clone = (x) => JSON.parse(JSON.stringify(x));

const listeners = [];
function currentUser() {
  try { return JSON.parse(sessionStorage.getItem(USER_KEY)); } catch { return null; }
}
function emit() { const u = currentUser(); listeners.forEach((cb) => cb(u)); }

export const store = {
  onAuth(cb) { listeners.push(cb); setTimeout(() => cb(currentUser()), 0); },
  async signIn() {
    const asAdmin = location.pathname.includes('admin');
    sessionStorage.setItem(USER_KEY, JSON.stringify(asAdmin ? ADMIN : MEMBER));
    emit();
  },
  async signOut() { sessionStorage.removeItem(USER_KEY); emit(); },
  // 示範模式：轉送伺服器用 DEV_AUTH=1 啟動時接受這種假 token
  async getIdToken() { const u = currentUser(); return u ? `dev:${u.email}` : null; },
  async isAdmin(user) { return !!user && !!load().admins[user.email]; },
  async listAdmins() { return Object.entries(load().admins).map(([email, a]) => ({ email, ...clone(a) })); },
  async addAdmin(email, name, byEmail) {
    const d = load();
    if (d.admins[email]) throw new Error('已在管理員名單中');
    d.admins[email] = { name, addedBy: byEmail, addedAt: now() };
    save(d);
  },
  async removeAdmin(email) { const d = load(); delete d.admins[email]; save(d); },

  async getApplication(uid) {
    const a = load().applications[uid];
    return a ? { id: uid, ...clone(a) } : null;
  },
  async createApplication(user, data) {
    const d = load();
    d.applications[user.uid] = { ...data, uid: user.uid, email: user.email, createdAt: now(), updatedAt: now() };
    save(d);
  },
  async updateApplication(uid, data) {
    const d = load();
    d.applications[uid] = { ...d.applications[uid], ...data, updatedAt: now() };
    save(d);
  },
  async listApplications() {
    return Object.entries(load().applications).map(([id, a]) => ({ id, ...clone(a) }));
  },
  async saveReview(uid, review, byEmail) {
    const d = load();
    d.applications[uid].review = { ...review, reviewedAt: now(), reviewedBy: byEmail };
    save(d);
  },

  async getSettings(name) { const s = load().settings[name]; return s ? clone(s) : null; },
  async saveSettings(name, data) { const d = load(); d.settings[name] = data; save(d); },

  async listPosts() { return Object.entries(load().posts).map(([id, p]) => ({ id, ...clone(p) })); },
  async savePost(post) {
    const d = load();
    const { id, ...data } = post;
    const key = id || 'p' + Date.now();
    d.posts[key] = { ...(d.posts[key] || { createdAt: now() }), ...data, updatedAt: now() };
    save(d);
  },
  async deletePost(id) { const d = load(); delete d.posts[id]; save(d); },
};

export function resetDemo() { localStorage.removeItem(KEY); }

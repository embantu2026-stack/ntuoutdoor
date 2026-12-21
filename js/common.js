import { SITE } from './config.js';
import { DEMO } from './store.js';

// ---------- 小工具 ----------
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// 先跳脫再把網址變連結、換行變 <br>
export function linkify(text) {
  return esc(text)
    .replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`)
    .replace(/\n/g, '<br>');
}

export function toDate(v) {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate();
  const d = new Date(v);
  return isNaN(d) ? null : d;
}

export function fmtDate(v, withTime = false) {
  const d = toDate(v);
  if (!d) return '';
  const p = (n) => String(n).padStart(2, '0');
  const s = `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
  return withTime ? `${s} ${p(d.getHours())}:${p(d.getMinutes())}` : s;
}

let toastTimer;
export function toast(msg, kind = 'ok') {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = msg;
  el.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ''), 2600);
}

// ---------- 審核狀態 ----------
export const STATUS = { pending: '審核中', returned: '退回修改', approved: '已核准', rejected: '不核准' };
export const PAYMENT = { unchecked: '待核對', verified: '已核對', problem: '有問題' };
export const LINE_NAME = { unchecked: '未檢查', ok: '符合', mismatch: '需改名' };
export const DEFAULT_REVIEW = {
  status: 'pending', payment: 'unchecked', lineJoined: false,
  lineActualName: '', lineNameStatus: 'unchecked', note: '',
};
export const reviewOf = (a) => ({ ...DEFAULT_REVIEW, ...(a?.review || {}) });

// ---------- LINE 社群暱稱規則：中文全名-身分別-戈壁花名或綽號 ----------
function classTag(classGroup) {
  const c = (classGroup || '').trim();
  if (!c) return '';
  const m = c.match(/^([A-Za-z])\s*班?$/);
  if (m) return m[1].toUpperCase();
  return c.replace(/班$/, '');
}

export function identityTag(a) {
  const c = (a.cohort || '').trim();
  if (a.identity === '師長') return '師';
  if (a.identity === '眷屬') return `${c}眷`;
  switch (a.program) {
    case 'EMBA': return c + classTag(a.classGroup);
    case 'iMBA': return `i${c}`;
    case 'GMBA': return `G${c}`;
    case 'Undergraduate': return `大${c}`;
    case 'Grad school': return `研${c}`;
    default: return c;
  }
}

export function suggestLineName(a) {
  const name = (a.nameZh || '').trim();
  const nick = (a.nickname || '').trim() || '00';
  return [name, identityTag(a), nick].filter(Boolean).join('-');
}

// 比對用：去空白、統一各種破折號、轉小寫
export function normName(s) {
  return String(s || '')
    .normalize('NFKC')
    .replace(/[\s　]/g, '')
    .replace(/[－—–─‐‑⁃ー_]/g, '-')
    .toLowerCase();
}

// ---------- 頁首、示範模式提示、LINE 內建瀏覽器處理 ----------
function escapeInAppBrowser() {
  const ua = navigator.userAgent || '';
  const url = new URL(location.href);
  // LINE 內建瀏覽器不能用 Google 登入，加上參數讓 LINE 改用外部瀏覽器開啟
  if (/\bLine\//i.test(ua) && !url.searchParams.has('openExternalBrowser')) {
    url.searchParams.set('openExternalBrowser', '1');
    location.replace(url.toString());
    return true;
  }
  if (/FBAN|FBAV|Instagram|MicroMessenger/i.test(ua)) {
    document.body.insertAdjacentHTML('afterbegin',
      `<div class="banner warn">這個 App 的內建瀏覽器無法使用 Google 登入，請點右上角選單「用瀏覽器開啟」（Safari / Chrome）。</div>`);
  }
  return false;
}

export function initChrome(page) {
  if (escapeInAppBrowser()) return;
  const nav = [
    ['index.html', '首頁', 'home'],
    ['register.html', '報名入社', 'register'],
    ['marathon.html', '馬拉松團報', 'marathon'],
    ['progress.html', '報名進度', 'progress'],
  ];
  const header = document.createElement('header');
  header.className = 'site-header';
  header.innerHTML = `
    <div class="wrap header-inner">
      <a class="brand" href="index.html"><span class="brand-mark" aria-hidden="true">⛰</span><span class="full">${esc(SITE.name)}</span><span class="short">${esc(SITE.shortName)}</span></a>
      <nav>${nav.map(([href, label, key]) =>
        `<a href="${href}" class="${key === page ? 'active' : ''}">${label}</a>`).join('')}</nav>
      <div id="auth-slot" class="auth-slot"></div>
    </div>`;
  document.body.prepend(header);
  if (DEMO) {
    header.insertAdjacentHTML('afterend',
      `<div class="banner demo">示範模式：尚未設定 Firebase，資料只存在這台瀏覽器。登入會使用示範帳號。
       <button type="button" class="link" id="demo-reset">重設示範資料</button></div>`);
    $('#demo-reset').addEventListener('click', async () => {
      const m = await import('./store-demo.js');
      m.resetDemo();
      sessionStorage.clear();
      location.reload();
    });
  }
  const year = new Date().getFullYear();
  document.body.insertAdjacentHTML('beforeend',
    `<footer class="site-footer"><div class="wrap">© ${year} ${esc(SITE.name)} ·
     <a href="admin.html">管理後台</a></div></footer>`);
}

export function renderAuthSlot(user, onSignOut) {
  const slot = $('#auth-slot');
  if (!slot) return;
  if (!user) { slot.innerHTML = ''; return; }
  slot.innerHTML = `<span class="who" title="${esc(user.email)}">${esc(user.displayName || user.email)}</span>
    <button type="button" class="btn small ghost" id="btn-signout">登出</button>`;
  $('#btn-signout').addEventListener('click', onSignOut);
}

export function signInErrorMessage(e) {
  const code = e?.code || '';
  if (code.includes('popup-blocked')) return '瀏覽器擋住了登入視窗，請允許彈出視窗後再試一次。';
  if (code.includes('popup-closed') || code.includes('cancelled-popup')) return '登入視窗已關閉。';
  if (code.includes('unauthorized-domain')) return '此網域尚未加入 Firebase 授權網域（請管理員設定）。';
  return `登入失敗：${e?.message || e}`;
}

import { store } from './store.js';
import { DEFAULT_PUBLIC, DEFAULT_PRIVATE } from './config.js';
import {
  $, $$, esc, toast, fmtDate, toDate, initChrome, renderAuthSlot, signInErrorMessage,
  suggestLineName, identityTag, normName, reviewOf, STATUS, PAYMENT, LINE_NAME,
} from './common.js';

initChrome('admin');

const app = $('#app');
let me = null;
let apps = [];
let filter = 'all';
let q = '';

const show = (tplId) => app.replaceChildren($(tplId).content.cloneNode(true));

store.onAuth(async (u) => {
  me = u;
  renderAuthSlot(u, () => store.signOut());
  if (!u) {
    show('#tpl-signin');
    $('#btn-signin').addEventListener('click', async () => {
      try { await store.signIn(); } catch (e) { $('#signin-error').textContent = signInErrorMessage(e); }
    });
    return;
  }
  app.innerHTML = '<p class="loading">確認權限中…</p>';
  if (!(await store.isAdmin(u))) {
    show('#tpl-denied');
    $('#denied-email').textContent = u.email;
    return;
  }
  show('#tpl-admin');
  setupTabs();
  setupReview();
  setupReconcile();
  setupPosts();
  setupSettings();
  setupAdmins();
  await loadApps();
});

function setupTabs() {
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => {
    $$('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
    $$('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== b.dataset.tab));
  }));
}

// =====================================================================
// 審核名單
// =====================================================================
const expectedName = (a) => a.lineName || suggestLineName(a);
const isReady = (r) => r.payment === 'verified' && r.lineJoined && r.lineNameStatus === 'ok';
const wasUpdated = (a, r) => r.reviewedAt && toDate(a.updatedAt) > toDate(r.reviewedAt);

const FILTERS = [
  ['all', '全部', () => true],
  ['open', '未結案', (a, r) => ['pending', 'returned'].includes(r.status)],
  ['pay', '匯款待核對', (a, r) => r.payment !== 'verified'],
  ['join', '未加入 LINE', (a, r) => !r.lineJoined],
  ['name', '暱稱未符合', (a, r) => r.lineNameStatus !== 'ok'],
  ['ready', '可核准', (a, r) => isReady(r) && r.status !== 'approved'],
  ['updated', '已更新', (a, r) => wasUpdated(a, r)],
  ['approved', '已核准', (a, r) => r.status === 'approved'],
];

async function loadApps() {
  try {
    apps = await store.listApplications();
    apps.sort((x, y) => (toDate(y.createdAt) || 0) - (toDate(x.createdAt) || 0));
    renderReview();
  } catch (e) {
    $('#grid tbody').innerHTML = `<tr><td colspan="7" class="error">讀取失敗：${esc(e.message || e)}</td></tr>`;
  }
}

function setupReview() {
  $('#q').addEventListener('input', (e) => { q = e.target.value.trim(); renderReview(); });
  $('#btn-refresh').addEventListener('click', loadApps);
  $('#btn-csv').addEventListener('click', exportCsv);
  $('#chips').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-filter]');
    if (!b) return;
    filter = b.dataset.filter;
    renderReview();
  });

  const tbody = $('#grid tbody');
  tbody.addEventListener('change', onRowChange);
  tbody.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.closest('tr').dataset.id;
    const a = apps.find((x) => x.id === id);
    if (b.dataset.act === 'detail') openDetail(a);
    if (b.dataset.act === 'copy') navigator.clipboard.writeText(expectedName(a)).then(() => toast('已複製'));
    if (b.dataset.act === 'approve') patchReview(id, { status: 'approved' });
  });
}

function matches(a) {
  if (!q) return true;
  const hay = [a.nameZh, a.nameEn, a.nickname, a.email, a.phone, a.payLast5, a.cohort, a.program,
    a.lineId, expectedName(a), reviewOf(a).lineActualName].join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).every((t) => hay.includes(t));
}

function renderReview() {
  const withR = apps.map((a) => [a, reviewOf(a)]);
  const count = (fn) => withR.filter(([a, r]) => fn(a, r)).length;

  const total = apps.length;
  $('#stats').innerHTML = [
    ['報名總數', total],
    ['已核准', count((a, r) => r.status === 'approved')],
    ['匯款已核對', `${count((a, r) => r.payment === 'verified')} / ${total}`],
    ['已加入 LINE', `${count((a, r) => r.lineJoined)} / ${total}`],
    ['暱稱符合', `${count((a, r) => r.lineNameStatus === 'ok')} / ${total}`],
    ['可核准', count((a, r) => isReady(r) && r.status !== 'approved')],
  ].map(([k, v]) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('');

  $('#chips').innerHTML = FILTERS.map(([key, label, fn]) =>
    `<button type="button" data-filter="${key}" class="chip ${filter === key ? 'active' : ''}">${label}<span>${count(fn)}</span></button>`).join('');

  const fn = FILTERS.find((f) => f[0] === filter)[2];
  const rows = withR.filter(([a, r]) => fn(a, r) && matches(a));
  const dupPay = duplicatesBy(apps, (a) => a.payLast5);

  $('#grid tbody').innerHTML = rows.length
    ? rows.map(([a, r]) => rowHtml(a, r, dupPay)).join('')
    : '<tr><td colspan="7" class="muted center">沒有符合的資料</td></tr>';
}

function duplicatesBy(list, key) {
  const seen = {};
  list.forEach((x) => { const k = key(x); if (k) seen[k] = (seen[k] || 0) + 1; });
  return new Set(Object.keys(seen).filter((k) => seen[k] > 1));
}

const opts = (map, val) => Object.entries(map)
  .map(([k, v]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${v}</option>`).join('');

function rowHtml(a, r, dupPay) {
  const exp = expectedName(a);
  const tag = identityTag(a);
  const sub = [a.program, a.classGroup, a.track].filter(Boolean).join('・');
  return `<tr data-id="${esc(a.id)}" class="st-${r.status}">
    <td>
      <button type="button" class="linklike" data-act="detail"><strong>${esc(a.nameZh)}</strong></button>
      ${a.nickname ? `<span class="muted">（${esc(a.nickname)}）</span>` : ''}
      ${wasUpdated(a, r) ? '<span class="badge s-updated">已更新</span>' : ''}
      <div class="muted small">${esc(a.email)}<br>${esc(a.phone)}・送出 ${fmtDate(a.createdAt)}</div>
    </td>
    <td><span class="tag">${esc(a.identity)}</span> <strong>${esc(tag)}</strong>
      <div class="muted small">${esc(sub)}${a.referrer ? `<br>推薦人：${esc(a.referrer)}` : ''}</div></td>
    <td><span class="mono">${esc(exp)}</span>
      <button type="button" class="icon-btn" data-act="copy" title="複製" aria-label="複製應設暱稱">⧉</button></td>
    <td>
      <span class="mono big">${esc(a.payLast5)}</span>
      ${dupPay.has(a.payLast5) ? '<span class="badge s-rejected" title="有其他報名者使用相同後五碼">重複</span>' : ''}
      ${a.payDate ? `<div class="muted small">${esc(a.payDate)}</div>` : ''}
      <select data-f="payment" class="sel p-${r.payment}" aria-label="匯款狀態">${opts(PAYMENT, r.payment)}</select>
    </td>
    <td>
      <label class="check inline"><input type="checkbox" data-f="lineJoined" ${r.lineJoined ? 'checked' : ''}> 已加入</label>
      <input data-f="lineActualName" class="small-input" value="${esc(r.lineActualName)}" placeholder="社群中的實際暱稱" aria-label="實際暱稱">
      <select data-f="lineNameStatus" class="sel n-${r.lineNameStatus}" aria-label="暱稱狀態">${opts(LINE_NAME, r.lineNameStatus)}</select>
    </td>
    <td>
      <select data-f="status" class="sel s-${r.status}" aria-label="審核狀態">${opts(STATUS, r.status)}</select>
      ${isReady(r) && r.status !== 'approved' ? '<button type="button" class="btn small primary" data-act="approve">✓ 核准</button>' : ''}
      ${r.reviewedBy ? `<div class="muted small">${esc(r.reviewedBy.split('@')[0])}・${fmtDate(r.reviewedAt)}</div>` : ''}
    </td>
    <td><button type="button" class="btn small ghost" data-act="detail">詳細${r.note ? ' 💬' : ''}</button></td>
  </tr>`;
}

async function onRowChange(e) {
  const el = e.target;
  const f = el.dataset.f;
  if (!f) return;
  const id = el.closest('tr').dataset.id;
  const a = apps.find((x) => x.id === id);
  const r = reviewOf(a);
  const val = el.type === 'checkbox' ? el.checked : el.value.trim();
  const patch = { [f]: val };
  const exp = expectedName(a);

  if (f === 'lineActualName') {
    if (val) {
      patch.lineJoined = true;
      patch.lineNameStatus = normName(val) === normName(exp) ? 'ok' : 'mismatch';
    } else {
      patch.lineNameStatus = 'unchecked';
    }
  }
  const newNameStatus = patch.lineNameStatus ?? (f === 'lineNameStatus' ? val : null);
  if (newNameStatus === 'mismatch' && !r.note) patch.note = `請將 LINE 社群暱稱改為「${exp}」`;
  if (newNameStatus === 'ok' && r.note.startsWith('請將 LINE 社群暱稱改為')) patch.note = '';
  await patchReview(id, patch);
}

async function patchReview(id, patch, { quiet = false, rerender = true } = {}) {
  const a = apps.find((x) => x.id === id);
  const { reviewedAt, reviewedBy, ...cur } = reviewOf(a);
  const next = { ...cur, ...patch };
  try {
    await store.saveReview(id, next, me.email);
    a.review = { ...next, reviewedAt: new Date(), reviewedBy: me.email };
    if (!quiet) toast('已儲存');
  } catch (e) {
    toast(`儲存失敗：${e.message || e}`, 'err');
  }
  if (rerender) renderReview();
}

// ---------- 詳細資料 ----------
const FIELD_LABELS = [
  ['nameZh', '中文姓名'], ['nameEn', '英文姓名'], ['nickname', '小名'], ['birthday', '生日'],
  ['phone', '行動電話'], ['lineId', 'LINE ID'], ['email', 'Google 帳號'],
  ['emergencyName', '緊急聯絡人'], ['emergencyPhone', '緊急聯絡人電話'],
  ['identity', '身分'], ['program', '學程'], ['cohort', '級別'], ['classGroup', '班別'], ['track', '組別'],
  ['referrer', '推薦人'], ['gobi', '戈友'], ['goals', '跑步目標'],
  ['payLast5', '匯款後五碼'], ['payDate', '匯款日期'], ['lineName', '應設 LINE 暱稱'],
  ['createdAt', '送出時間'], ['updatedAt', '最後修改'],
];

function openDetail(a) {
  const dlg = $('#detail');
  const r = reviewOf(a);
  $('#d-title').textContent = `${a.nameZh} 的報名資料`;
  $('#d-fields').innerHTML = FIELD_LABELS.map(([k, label]) => {
    let v = a[k];
    if (Array.isArray(v)) v = v.join('、');
    if (k === 'createdAt' || k === 'updatedAt') v = fmtDate(v, true);
    return `<dt>${label}</dt><dd>${esc(v || '—')}</dd>`;
  }).join('');
  const form = $('#detail-form');
  form.note.value = r.note || '';
  $('#d-save').onclick = async () => {
    await patchReview(a.id, { note: form.note.value.trim() });
    dlg.close();
  };
  dlg.showModal();
}

// ---------- 匯出 ----------
function exportCsv() {
  const cols = [
    ...FIELD_LABELS,
    ['_status', '審核狀態'], ['_payment', '匯款狀態'], ['_joined', '已加入LINE'],
    ['_actual', 'LINE實際暱稱'], ['_nameStatus', '暱稱狀態'], ['_note', '備註'], ['_reviewedBy', '審核人'],
  ];
  const rows = apps.map((a) => {
    const r = reviewOf(a);
    const ext = {
      _status: STATUS[r.status], _payment: PAYMENT[r.payment], _joined: r.lineJoined ? '是' : '否',
      _actual: r.lineActualName, _nameStatus: LINE_NAME[r.lineNameStatus], _note: r.note, _reviewedBy: r.reviewedBy,
    };
    return cols.map(([k]) => {
      let v = k.startsWith('_') ? ext[k] : a[k];
      if (Array.isArray(v)) v = v.join('、');
      if (k === 'createdAt' || k === 'updatedAt') v = fmtDate(v, true);
      if (k === 'payLast5' || k === 'phone' || k === 'emergencyPhone') v = v ? `="${v}"` : '';
      return csvCell(v);
    }).join(',');
  });
  const csv = '﻿' + [cols.map(([, l]) => csvCell(l)).join(','), ...rows].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `門外社報名名單_${fmtDate(new Date()).replace(/\//g, '')}.csv` });
  link.click();
  URL.revokeObjectURL(url);
}
const csvCell = (v) => {
  const s = String(v ?? '');
  // 公式型的 ="..." 是我們自己產生的（保留前導 0），其餘以 = + - @ 開頭的值加上 ' 防止 CSV 公式注入
  if (/^="\d+"$/.test(s)) return s;
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

// =====================================================================
// 對帳工具
// =====================================================================
function setupReconcile() {
  $('#btn-bank').addEventListener('click', reconcileBank);
  $('#btn-line').addEventListener('click', reconcileLine);
}

function reconcileBank() {
  const text = $('#bank-text').value;
  const codes = new Set();
  for (const m of text.matchAll(/\d[\d\- ]{3,}\d/g)) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length >= 5) codes.add(digits.slice(-5));
  }
  const byCode = {};
  apps.forEach((a) => (byCode[a.payLast5] ||= []).push(a));

  const matched = apps.filter((a) => codes.has(a.payLast5));
  const toMark = matched.filter((a) => reviewOf(a).payment !== 'verified');
  const missing = apps.filter((a) => !codes.has(a.payLast5) && reviewOf(a).payment !== 'verified');
  const unknown = [...codes].filter((c) => !byCode[c]);

  const li = (a) => `<li><strong>${esc(a.nameZh)}</strong> <span class="mono">${esc(a.payLast5)}</span>
    <span class="badge p-${reviewOf(a).payment}">${PAYMENT[reviewOf(a).payment]}</span>
    ${byCode[a.payLast5].length > 1 ? '<span class="badge s-rejected">後五碼重複，請人工確認</span>' : ''}</li>`;

  $('#bank-result').innerHTML = `
    <h3>明細中找到（${matched.length}）</h3>
    <ul class="result-list">${matched.map(li).join('') || '<li class="muted">無</li>'}</ul>
    ${toMark.length ? `<button type="button" class="btn primary" id="bank-apply">將 ${toMark.length} 筆標記為「已核對」</button>` : ''}
    <h3>尚未核對、且明細中找不到（${missing.length}）</h3>
    <ul class="result-list">${missing.map(li).join('') || '<li class="muted">無</li>'}</ul>
    <details><summary class="muted small">明細中其他無對應的 5 碼數字（${unknown.length}，可能是日期或金額）</summary>
      <p class="mono small">${unknown.map(esc).join('、') || '無'}</p></details>`;

  $('#bank-apply')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    const single = toMark.filter((a) => byCode[a.payLast5].length === 1);
    for (const a of single) await patchReview(a.id, { payment: 'verified' }, { quiet: true, rerender: false });
    renderReview();
    toast(`已標記 ${single.length} 筆${single.length < toMark.length ? `（${toMark.length - single.length} 筆後五碼重複未標記）` : ''}`);
    reconcileBank();
  });
}

function reconcileLine() {
  const members = $('#line-text').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const used = new Set();
  const exact = [];
  const partial = [];
  const notFound = [];

  apps.forEach((a) => {
    const exp = normName(expectedName(a));
    const hit = members.find((m) => normName(m) === exp);
    if (hit) { exact.push([a, hit]); used.add(hit); return; }
  });
  apps.forEach((a) => {
    if (exact.some(([x]) => x === a)) return;
    const keys = [a.nameZh, a.nickname].map(normName).filter((k) => k.length >= 2 && k !== '00');
    const hit = members.find((m) => {
      if (used.has(m)) return false;
      const nm = normName(m);
      // 成員暱稱包含報名者姓名／小名，或成員暱稱（至少 2 字）是姓名的一部分（例：「小惠」→ 張小惠）
      return keys.some((k) => nm.includes(k)) || (nm.length >= 2 && normName(a.nameZh).includes(nm));
    });
    if (hit) { partial.push([a, hit]); used.add(hit); } else notFound.push(a);
  });
  const strangers = members.filter((m) => !used.has(m));

  const row = ([a, m]) => `<li><strong>${esc(a.nameZh)}</strong> → 「${esc(m)}」
    <span class="muted small">應為 ${esc(expectedName(a))}</span></li>`;
  $('#line-result').innerHTML = `
    <h3>✓ 已加入且暱稱符合（${exact.length}）</h3>
    <ul class="result-list">${exact.map(row).join('') || '<li class="muted">無</li>'}</ul>
    <h3>△ 疑似已加入但暱稱不符（${partial.length}）</h3>
    <ul class="result-list">${partial.map(row).join('') || '<li class="muted">無</li>'}</ul>
    ${exact.length + partial.length ? `<button type="button" class="btn primary" id="line-apply">套用到審核名單（${exact.length + partial.length} 筆）</button>` : ''}
    <h3>✗ 報名了但名單中找不到（${notFound.length}）</h3>
    <ul class="result-list">${notFound.map((a) => `<li><strong>${esc(a.nameZh)}</strong> <span class="muted small">應為 ${esc(expectedName(a))}</span></li>`).join('') || '<li class="muted">無</li>'}</ul>
    <h3>⚠ 社群中有、但沒有報名資料（${strangers.length}）</h3>
    <ul class="result-list">${strangers.map((m) => `<li>${esc(m)}</li>`).join('') || '<li class="muted">無</li>'}</ul>`;

  $('#line-apply')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    for (const [a, m] of exact) {
      await patchReview(a.id, { lineJoined: true, lineActualName: m, lineNameStatus: 'ok' }, { quiet: true, rerender: false });
    }
    for (const [a, m] of partial) {
      const r = reviewOf(a);
      await patchReview(a.id, {
        lineJoined: true, lineActualName: m, lineNameStatus: 'mismatch',
        ...(r.note ? {} : { note: `請將 LINE 社群暱稱改為「${expectedName(a)}」` }),
      }, { quiet: true, rerender: false });
    }
    renderReview();
    toast(`已更新 ${exact.length + partial.length} 筆`);
  });
}

// =====================================================================
// 公告
// =====================================================================
let posts = [];

function setupPosts() {
  const form = $('#post-form');
  const reset = () => {
    form.reset();
    form.postId.value = '';
    form.date.value = new Date().toISOString().slice(0, 10);
    $('#post-form-title').textContent = '新增公告';
  };
  reset();
  $('#post-reset').addEventListener('click', reset);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.postTitle.value.trim()) { form.postTitle.classList.add('invalid'); return; }
    const post = {
      title: form.postTitle.value.trim(), body: form.body.value, date: form.date.value,
      pinned: form.pinned.checked,
    };
    if (form.postId.value) post.id = form.postId.value;
    try {
      await store.savePost(post);
      toast('公告已儲存');
      reset();
      loadPosts();
    } catch (err) { toast(`儲存失敗：${err.message || err}`, 'err'); }
  });

  $('#post-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const p = posts.find((x) => x.id === b.dataset.id);
    if (b.dataset.act === 'edit') {
      form.postId.value = p.id;
      form.postTitle.value = p.title || '';
      form.body.value = p.body || '';
      form.date.value = p.date || '';
      form.pinned.checked = !!p.pinned;
      $('#post-form-title').textContent = '編輯公告';
      form.scrollIntoView({ behavior: 'smooth' });
    }
    if (b.dataset.act === 'del' && confirm(`確定要刪除「${p.title}」？`)) {
      await store.deletePost(p.id);
      toast('已刪除');
      loadPosts();
    }
  });
  loadPosts();
}

async function loadPosts() {
  posts = await store.listPosts();
  posts.sort((a, b) => (b.pinned - a.pinned) || String(b.date).localeCompare(String(a.date)));
  $('#post-list').innerHTML = posts.map((p) => `<li>
      <div><strong>${p.pinned ? '📌 ' : ''}${esc(p.title)}</strong><div class="muted small">${esc(p.date || '')}</div></div>
      <div class="row-actions">
        <button type="button" class="btn small ghost" data-act="edit" data-id="${esc(p.id)}">編輯</button>
        <button type="button" class="btn small danger" data-act="del" data-id="${esc(p.id)}">刪除</button>
      </div></li>`).join('') || '<li class="muted">尚無公告</li>';
}

// =====================================================================
// 網站設定
// =====================================================================
async function setupSettings() {
  const [pub, priv] = await Promise.all([store.getSettings('public'), store.getSettings('private')]);
  const P = { ...DEFAULT_PUBLIC, ...(pub || {}) };
  const V = { ...DEFAULT_PRIVATE, ...(priv || {}) };

  const pf = $('#public-form');
  ['tagline', 'purpose', 'time', 'place', 'dress'].forEach((k) => (pf[k].value = P[k] || ''));
  pf.notes.value = (P.notes || []).join('\n');
  pf.rules.value = (P.rules || []).join('\n');
  pf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const lines = (s) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const data = {
      tagline: pf.tagline.value.trim(), purpose: pf.purpose.value.trim(), time: pf.time.value.trim(),
      place: pf.place.value.trim(), dress: pf.dress.value.trim(),
      notes: lines(pf.notes.value), rules: lines(pf.rules.value),
    };
    try { await store.saveSettings('public', data); toast('公開資訊已儲存'); } catch (err) { toast(`儲存失敗：${err.message}`, 'err'); }
  });

  const vf = $('#private-form');
  Object.keys(DEFAULT_PRIVATE).forEach((k) => (vf[k].value = V[k] ?? ''));
  setupQrUpload(vf);
  vf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = {};
    Object.keys(DEFAULT_PRIVATE).forEach((k) => (data[k] = vf[k].value.trim()));
    data.fee = Number(data.fee) || 0;
    try { await store.saveSettings('private', data); toast('繳費設定已儲存'); } catch (err) { toast(`儲存失敗：${err.message}`, 'err'); }
  });
}

// LINE 社群 QR Code：縮成 400px PNG 存在 private 設定（只有登入者讀得到）
function setupQrUpload(vf) {
  const img = $('#qr-preview');
  const msg = $('#qr-msg');
  const clear = $('#qr-clear');
  const refresh = () => {
    const v = vf.lineQr.value;
    img.hidden = !v;
    clear.hidden = !v;
    if (v) img.src = v; else img.removeAttribute('src');
  };
  refresh();
  clear.addEventListener('click', () => { vf.lineQr.value = ''; $('#qr-file').value = ''; refresh(); msg.textContent = '已移除，按「儲存」後生效。'; });
  $('#qr-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { msg.textContent = '圖片太大（上限 5MB）'; return; }
    try {
      const bmp = await createImageBitmap(file);
      const size = Math.min(400, bmp.width, bmp.height);
      const scale = size / Math.max(bmp.width, bmp.height);
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      vf.lineQr.value = c.toDataURL('image/png');
      refresh();
      msg.textContent = '已載入，按「儲存」後生效。';
      // 支援的瀏覽器（Chrome / Edge）會順便讀出 QR Code 裡的網址，和上面的連結核對
      if ('BarcodeDetector' in window) {
        const found = (await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(c))[0]?.rawValue || '';
        if (!found) msg.textContent = '已載入，但讀不到 QR Code 內容，請確認圖片清楚。按「儲存」後生效。';
        else if (!vf.lineInvite.value.trim()) { vf.lineInvite.value = found; msg.textContent = `已載入，並自動填入連結 ${found}。按「儲存」後生效。`; }
        else if (found !== vf.lineInvite.value.trim()) msg.textContent = `⚠ QR Code 的網址（${found}）和上面填的連結不一樣，請確認。`;
        else msg.textContent = '已載入，QR Code 與連結一致 ✓ 按「儲存」後生效。';
      }
    } catch (err) {
      msg.textContent = `讀取圖片失敗：${err.message || err}`;
    }
  });
}

// =====================================================================
// 管理員名單
// =====================================================================
let admins = [];

function setupAdmins() {
  const form = $('#admin-form');
  const err = $('#admin-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const email = form.adminEmail.value.trim().toLowerCase();
    const name = form.adminName.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = '請輸入正確的 Email'; return; }
    if (admins.some((a) => a.email === email)) { err.textContent = '這個 Email 已經是管理員了'; return; }
    if (!confirm(`確定要把 ${email} 加入管理員？\n對方將能看到所有報名者的個資。`)) return;
    try {
      await store.addAdmin(email, name, me.email);
      toast('已加入管理員');
      form.reset();
      loadAdmins();
    } catch (e2) { err.textContent = `加入失敗：${e2.message || e2}`; }
  });

  $('#admin-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act="remove"]');
    if (!b) return;
    const email = b.dataset.email;
    if (!confirm(`確定要移除管理員 ${email}？`)) return;
    try {
      await store.removeAdmin(email);
      toast('已移除');
      loadAdmins();
    } catch (e2) { toast(`移除失敗：${e2.message || e2}`, 'err'); }
  });
  loadAdmins();
}

async function loadAdmins() {
  try {
    admins = await store.listAdmins();
  } catch (e) {
    $('#admin-list').innerHTML = `<li class="error">讀取失敗：${esc(e.message || e)}</li>`;
    return;
  }
  admins.sort((a, b) => a.email.localeCompare(b.email));
  $('#admin-list').innerHTML = admins.map((a) => {
    const self = a.email === me.email;
    const meta = [a.addedBy && `由 ${a.addedBy} 加入`, a.addedAt && fmtDate(a.addedAt)].filter(Boolean).join('，');
    return `<li>
      <div><strong>${esc(a.name || '（未填名字）')}</strong>${self ? ' <span class="tag">你</span>' : ''}
        <div class="muted small">${esc(a.email)}</div>
        ${meta ? `<div class="muted small">${esc(meta)}</div>` : ''}</div>
      <div class="row-actions">${self ? '' : `<button type="button" class="btn small danger" data-act="remove" data-email="${esc(a.email)}">移除</button>`}</div>
    </li>`;
  }).join('') || '<li class="muted">（沒有資料）</li>';
}

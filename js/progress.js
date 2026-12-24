// 馬拉松報名進度：登入 Google 後查看各班報名統計與隊伍（資料由 Cloud Functions 定時從 iRunner 讀取）
// 管理員另外看得到「分類修正」：立即更新、手動指定班級或隱藏測試訂單。
import { store } from './store.js';
import { MARATHON } from './config.js';
import { $, esc, toast, fmtDate, initChrome, renderAuthSlot, signInErrorMessage } from './common.js';
import { api } from './marathon-common.js';

initChrome('progress');

const app = $('#app');

store.onAuth(async (u) => {
  renderAuthSlot(u, () => store.signOut());
  if (!u) return renderSignIn();
  renderMain();
  if (await store.isAdmin(u)) initAdmin();
});

function setTitle() {
  app.querySelectorAll('.p-title').forEach((h) => (h.textContent = `${MARATHON.title}：報名進度`));
}

function renderSignIn() {
  app.replaceChildren($('#tpl-signin').content.cloneNode(true));
  setTitle();
  $('#btn-signin').addEventListener('click', async () => {
    try { await store.signIn(); } catch (e) { $('#signin-error').textContent = signInErrorMessage(e); }
  });
}

/** 【在校學生組／教職員工組】21KM競賽組接力賽 → 競賽組 21K（在校／教職） */
function shortItem(item) {
  const grp = (item.match(/【(.+?)】/) || [])[1] || '';
  const g = grp.includes('在校') ? '在校／教職' : grp.includes('校友') ? '校友' : grp.includes('企業') ? '企業聯隊' : grp;
  const d = item.includes('21KM') ? '競賽組 21K' : item.includes('10.5KM') ? '歡樂組 10.5K' : item.replace(/【.+?】/, '');
  return g ? `${d}（${g}）` : d;
}

const payBadge = (t) => `<span class="badge ${t.paid ? 's-approved' : t.overdue ? 's-rejected' : 's-pending'}">${esc(t.overdue ? '逾期未繳' : t.status)}</span>`;
const num = (n, cls = '') => `<td class="num ${cls}${n ? '' : ' zero'}">${n}</td>`;
/** 一個分組（競賽組／歡樂組／合計）的四格：隊數、已繳、未繳、逾期；第一格畫分組隔線 */
const cells = (c, tot = '') => num(c.teams, `gs ${tot}`) + num(c.paid, `ok ${tot}`) + num(c.unpaid, `warn ${tot}`) + num(c.overdue, `bad ${tot}`);
/** 有逾期才顯示的補充文字 */
const late = (n, unit) => (n ? `／逾期 ${n}${unit}` : '');

async function renderMain() {
  app.replaceChildren($('#tpl-main').content.cloneNode(true));
  setTitle();
  let d;
  try { d = await api('/api/progress'); } catch (e) {
    $('#classes').innerHTML = `<section class="card"><p class="error">${esc(e.message)}</p></section>`;
    return;
  }
  $('#updated').textContent = d.updatedAt ? `最後更新：${fmtDate(d.updatedAt, true)}` : '尚未更新過，請稍後再來看。';
  const T = d.totals;
  $('#stats').innerHTML = [
    ['競賽組隊伍', `${T.comp.teams}`, `已繳 ${T.comp.paid}／未繳 ${T.comp.unpaid}${late(T.comp.overdue, '')}`],
    ['歡樂組隊伍', `${T.fun.teams}`, `已繳 ${T.fun.paid}／未繳 ${T.fun.unpaid}${late(T.fun.overdue, '')}`],
    ['接力報名人數', `${T.people}`, `${d.stats.filter((s) => s.all.teams).length} 個班級／分類`],
    ['小小馬', `${d.kids.people} 人`, `已繳 ${d.kids.list.filter((k) => k.paid).reduce((s, k) => s + k.people, 0)} 人`],
  ].map(([k, v, sub]) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}<br>${sub}</div></div>`).join('');

  $('#stat-table').innerHTML = `
    <thead>
      <tr><th rowspan="2" class="cls">班級</th><th colspan="4" class="grp gs">競賽組 21K</th><th colspan="4" class="grp gs">歡樂組 10.5K</th><th colspan="4" class="grp gs tot">合計</th></tr>
      <tr><th class="num gs">隊數</th><th class="num">已繳</th><th class="num">未繳</th><th class="num">逾期</th><th class="num gs">隊數</th><th class="num">已繳</th><th class="num">未繳</th><th class="num">逾期</th><th class="num gs tot">隊數</th><th class="num tot">已繳</th><th class="num tot">未繳</th><th class="num tot">逾期</th></tr>
    </thead>
    <tbody>${d.stats.map((s) => `<tr><th><a href="#c-${encodeURIComponent(s.cls)}">${esc(s.cls)}</a></th>
      ${cells(s.comp)}
      ${cells(s.fun)}
      ${cells(s.all, 'tot')}</tr>`).join('')
      || '<tr><td colspan="13" class="muted">目前還沒有接力隊伍報名</td></tr>'}</tbody>
    ${d.stats.length ? `<tfoot><tr><th>總計</th>
      ${cells(T.comp)}
      ${cells(T.fun)}
      ${cells(T, 'tot')}</tr></tfoot>` : ''}`;

  const K = d.kids;
  const kidsPaid = K.list.filter((k) => k.paid).reduce((s, k) => s + k.people, 0);
  const kidsLate = K.overduePeople ? `另有 <strong>${K.overduePeople}</strong> 人逾期未繳費，不計入。` : '';
  $('#kids').innerHTML = K.people
    ? `共 <strong>${K.people}</strong> 人報名（已繳 ${kidsPaid} 人、未繳 ${K.people - kidsPaid} 人），來自 ${K.teams} 份報名。${kidsLate}`
    : `<span class="muted">目前沒有有效的小小馬報名。</span>${kidsLate}`;

  $('#classes').innerHTML = d.classes.map((c) => `
    <section class="card" id="c-${esc(encodeURIComponent(c.cls))}">
      <h2>${esc(c.cls)} <span class="muted small">共 ${c.people} 人</span></h2>
      ${c.cls === '未分類' ? '<p class="muted small">團體名稱看不出班級的在校生報名；幹部可以在本頁下方指定班級。</p>' : ''}
      <div class="table-wrap flat"><table class="grid compact team-table">
        <colgroup><col class="c-item"><col class="c-team"><col class="c-num"><col class="c-pay"></colgroup>
        <thead><tr><th>組別</th><th>隊名</th><th>人數</th><th>繳費</th></tr></thead>
        <tbody>${c.groups.map((g) => g.teams.map((t, i) => `<tr${t.overdue ? ' class="overdue"' : ''}>
          ${i === 0 ? `<td rowspan="${g.teams.length}">${esc(shortItem(g.item))}</td>` : ''}
          <td class="t">${esc(t.team)}</td><td class="t">${t.people}</td><td>${payBadge(t)}</td></tr>`).join('')).join('')}</tbody>
      </table></div>
    </section>`).join('');
}

// ---------- 管理員：分類修正 ----------
function initAdmin() {
  const box = $('#admin-tools');
  if (!box) return;
  box.hidden = false;
  $('#btn-sync').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    b.textContent = '更新中…（約 1 分鐘）';
    try { const r = await api('/api/admin/progress/sync', { method: 'POST' }); toast(`已更新，共 ${r.orders} 張訂單`); }
    catch (err) { toast(err.message, 'err'); }
    b.disabled = false;
    b.textContent = '立即從 iRunner 更新';
    await renderMain();
    initAdmin();
  });
  $('#progress-rows').addEventListener('click', async (e) => {
    const code = e.target.dataset.save;
    if (!code) return;
    const cls = app.querySelector(`input[data-code="${CSS.escape(code)}"]`).value.trim();
    try {
      await api('/api/admin/progress/class', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, cls }) });
      toast(cls ? `${code} 設為「${cls}」` : `${code} 改回自動判斷`);
    } catch (err) { return toast(err.message, 'err'); }
    await renderMain();
    initAdmin();
  });
  loadAdminRows();
}

async function loadAdminRows() {
  let p;
  try { p = await api('/api/admin/progress'); } catch (e) {
    $('#progress-rows').innerHTML = `<tr><td colspan="7" class="error">${esc(e.message)}</td></tr>`;
    return;
  }
  $('#progress-time').textContent = p.updatedAt ? `最後更新 ${fmtDate(p.updatedAt, true)}` : '還沒有從 iRunner 讀過資料';
  const cancelled = (s) => ['已取消', '失效', '已退款', '交易失敗', '已併單', '核保失敗'].includes(s);
  $('#progress-rows').innerHTML = p.orders.filter((o) => !cancelled(o.status)).map((o) => `<tr>
    <td class="mono small">${esc(o.code)}</td>
    <td>${esc(o.teamName)}</td>
    <td class="small">${esc([...new Set(o.teams)].join('、'))}</td>
    <td>${o.people}</td>
    <td>${esc(o.status)}</td>
    <td>${esc(o.classAuto)}</td>
    <td><input class="small-input override-input" data-code="${esc(o.code)}" value="${esc(o.classOverride)}" placeholder="自動" aria-label="${esc(o.code)} 指定班級">
      <button type="button" class="btn small" data-save="${esc(o.code)}">儲存</button></td></tr>`).join('')
    || '<tr><td colspan="7" class="muted">沒有有效訂單</td></tr>';
}

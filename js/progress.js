// 馬拉松報名進度：登入 Google 後查看各班、各組別的報名隊伍（資料由 Cloud Functions 定時從 iRunner 讀取）
import { store } from './store.js';
import { MARATHON } from './config.js';
import { $, esc, fmtDate, initChrome, renderAuthSlot, signInErrorMessage } from './common.js';
import { api } from './marathon-common.js';

initChrome('progress');

const app = $('#app');

store.onAuth((u) => {
  renderAuthSlot(u, () => store.signOut());
  u ? renderMain() : renderSignIn();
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

/** 【在校學生組／教職員工組】21KM競賽組接力賽 → 在校／教職 21K 競賽 */
export function shortItem(item) {
  if (item === '小小馬') return '小小馬';
  const grp = (item.match(/【(.+?)】/) || [])[1] || '';
  const g = grp.includes('在校') ? '在校／教職' : grp.includes('校友') ? '校友' : grp.includes('企業') ? '企業' : grp;
  const d = item.includes('21KM') ? '21K 競賽' : item.includes('10.5KM') ? '10.5K 歡樂' : item.replace(/【.+?】/, '');
  return `${g} ${d}`;
}

const statusBadge = (t) => `<span class="badge ${t.paid ? 's-approved' : 's-pending'}">${esc(t.status)}</span>`;

async function renderMain() {
  app.replaceChildren($('#tpl-main').content.cloneNode(true));
  setTitle();
  let d;
  try { d = await api('/api/progress'); } catch (e) {
    $('#classes').innerHTML = `<section class="card"><p class="error">${esc(e.message)}</p></section>`;
    return;
  }
  $('#updated').textContent = d.updatedAt ? `最後更新：${fmtDate(d.updatedAt, true)}` : '尚未更新過，請稍後再來看。';
  $('#stats').innerHTML = [
    ['報名班級', d.classes.filter((c) => c.cls !== '未分類').length], ['接力隊伍', d.totals.teams],
    ['報名人數', d.totals.people], ['已繳費人數', d.totals.paidPeople],
  ].map(([k, v]) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('');

  if (!d.classes.length) {
    $('#matrix').innerHTML = '<tbody><tr><td class="muted">目前還沒有報名資料</td></tr></tbody>';
    return;
  }
  const cell = (c, item) => {
    const g = c.groups.find((x) => x.item === item);
    if (!g) return '<td class="muted">—</td>';
    const people = g.teams.reduce((s, t) => s + t.people, 0);
    return `<td>${item === '小小馬' ? `${people} 人` : `${g.teams.length} 隊／${people} 人`}</td>`;
  };
  $('#matrix').innerHTML = `<thead><tr><th>班級</th>${d.items.map((it) => `<th>${esc(shortItem(it))}</th>`).join('')}<th>合計人數</th></tr></thead>
    <tbody>${d.classes.map((c) => `<tr><th><a href="#c-${encodeURIComponent(c.cls)}">${esc(c.cls)}</a></th>${d.items.map((it) => cell(c, it)).join('')}<td><strong>${c.people}</strong></td></tr>`).join('')}</tbody>`;

  $('#classes').innerHTML = d.classes.map((c) => `
    <section class="card" id="c-${esc(encodeURIComponent(c.cls))}">
      <h2>${esc(c.cls)} <span class="muted small">共 ${c.people} 人</span></h2>
      ${c.cls === '未分類' ? '<p class="muted small">團體名稱看不出班級的報名；幹部可以在管理頁指定班級。</p>' : ''}
      <div class="table-wrap flat"><table class="grid compact team-table">
        <colgroup><col class="c-item"><col class="c-team"><col class="c-num"><col class="c-pay"></colgroup>
        <thead><tr><th>組別</th><th>隊名</th><th>人數</th><th>繳費</th></tr></thead>
        <tbody>${c.groups.map((g) => g.teams.map((t, i) => `<tr>
          ${i === 0 ? `<td rowspan="${g.teams.length}">${esc(shortItem(g.item))}</td>` : ''}
          <td>${esc(t.team)}</td><td>${t.people}</td><td>${statusBadge(t)}</td></tr>`).join('')).join('')}</tbody>
      </table></div>
    </section>`).join('');
}

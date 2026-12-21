// 馬拉松團報管理：iRunner 登入狀態、上傳紀錄、重送
import { store } from './store.js';
import { $, esc, toast, fmtDate, initChrome, renderAuthSlot, signInErrorMessage } from './common.js';
import { api, download, jobBadge } from './marathon-common.js';

initChrome('admin');

const app = $('#app');
let timer = null;
const show = (id) => app.replaceChildren($(id).content.cloneNode(true));

store.onAuth(async (u) => {
  renderAuthSlot(u, () => store.signOut());
  clearTimeout(timer);
  if (!u) {
    show('#tpl-signin');
    $('#btn-signin').addEventListener('click', async () => {
      try { await store.signIn(); } catch (e) { $('#signin-error').textContent = signInErrorMessage(e); }
    });
    return;
  }
  if (!(await store.isAdmin(u))) {
    show('#tpl-denied');
    $('#denied-email').textContent = u.email;
    return;
  }
  show('#tpl-admin');
  bind();
  load();
});

function bind() {
  $('#btn-save').addEventListener('click', async () => {
    const cookie = $('#cookie').value.trim();
    if (!cookie) return toast('請先貼上 cookie', 'err');
    try {
      const r = await api('/api/admin/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cookie }) });
      $('#cookie').value = '';
      r.loggedIn ? toast('已更新，iRunner 登入確認成功') : toast('已儲存，但 iRunner 顯示沒有登入，請確認複製的是完整 cookie', 'err');
    } catch (e) { toast(e.message, 'err'); }
    load();
  });
  $('#btn-check').addEventListener('click', async () => {
    try { await api('/api/admin/check', { method: 'POST' }); } catch (e) { toast(e.message, 'err'); }
    load();
  });
  $('#rows').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const { act, id, name } = b.dataset;
    if (act === 'file') return download(`/api/admin/jobs/${encodeURIComponent(id)}/file`, `${id}-${name}.xlsx`).catch((err) => toast(err.message, 'err'));
    const ask = act === 'retry'
      ? `確定要把 ${id} 重新送到 iRunner？\n如果之前其實已經匯入，會變成重複報名。`
      : `確定 ${id} 已經在 iRunner 後台匯入成功？`;
    if (!confirm(ask)) return;
    b.disabled = true;
    try {
      await api(`/api/admin/jobs/${encodeURIComponent(id)}/${act === 'retry' ? 'retry' : 'mark-sent'}`, { method: 'POST' });
      toast('已處理');
    } catch (err) { toast(err.message, 'err'); }
    load();
  });
}

async function load() {
  clearTimeout(timer);
  let s;
  try { s = await api('/api/admin/state'); } catch (e) {
    $('#rows').innerHTML = `<tr><td colspan="7" class="error">${esc(e.message)}</td></tr>`;
    return;
  }
  $('#dry-banner').hidden = !s.dryRun;
  $('#import-url').textContent = `https://irunner.biji.co/dashboard/${s.actid}/import_sign_up`;
  const L = s.login;
  $('#login-badge').innerHTML = !L.hasCookies ? '<span class="badge s-rejected">尚未設定</span>'
    : L.loggedIn ? '<span class="badge s-approved">登入中</span>'
    : L.loggedIn === false ? '<span class="badge s-rejected">已失效，請更新</span>'
    : '<span class="badge s-pending">尚未檢查</span>';
  $('#login-time').textContent = L.lastCheck ? `最後檢查 ${fmtDate(L.lastCheck, true)}` : '';

  const jobs = s.jobs;
  const n = (...st) => jobs.filter((j) => st.includes(j.status)).length;
  const people = jobs.filter((j) => j.status === 'sent').reduce((a, j) => a + j.members, 0);
  $('#stats').innerHTML = [
    ['總上傳', jobs.length], ['已完成報名', n('sent')], ['已報名人數', people],
    ['等待中', n('queued', 'sending', 'waiting_login')], ['待確認', n('uncertain')], ['退件', n('failed')],
  ].map(([k, v]) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('');

  $('#rows').innerHTML = jobs.map((j) => {
    const btns = [`<button type="button" class="btn small ghost" data-act="file" data-id="${esc(j.id)}" data-name="${esc(j.team)}">下載</button>`];
    if (['failed', 'uncertain', 'waiting_login', 'dry_run'].includes(j.status)) btns.push(`<button type="button" class="btn small" data-act="retry" data-id="${esc(j.id)}">重新送出</button>`);
    if (j.status === 'uncertain') btns.push(`<button type="button" class="btn small" data-act="mark" data-id="${esc(j.id)}">已確認匯入</button>`);
    return `<tr>
      <td><span class="mono small">${esc(j.id)}</span><br><span class="muted small">${fmtDate(j.createdAt, true)}</span></td>
      <td>${esc(j.team)}<br><span class="muted small">領隊 ${esc(j.leaderName)}｜${esc(j.originalName)}</span></td>
      <td>${j.members}</td>
      <td class="small">${esc(j.email)}</td>
      <td>${jobBadge(j.status)}</td>
      <td class="job-msg">${esc(j.message || '')}</td>
      <td class="row-actions">${btns.join(' ')}</td></tr>`;
  }).join('') || '<tr><td colspan="7" class="muted">還沒有人上傳</td></tr>';

  timer = setTimeout(load, 20000);
}

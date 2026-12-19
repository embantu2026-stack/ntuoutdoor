// 馬拉松團報上傳：Google 登入 → 上傳 Excel → Cloud Functions（functions/）檢查並自動送到 iRunner
import { store } from './store.js';
import { MARATHON } from './config.js';
import { $, esc, fmtDate, initChrome, renderAuthSlot, signInErrorMessage } from './common.js';
import { api, jobBadge } from './marathon-common.js';

initChrome('marathon');

const app = $('#app');
let pollTimer = null;

store.onAuth((u) => {
  renderAuthSlot(u, () => store.signOut());
  clearTimeout(pollTimer);
  u ? renderMain() : renderSignIn();
});

function setTitle() {
  app.querySelectorAll('.m-title').forEach((h) => (h.textContent = `${MARATHON.title}：團報上傳`));
}

function renderSignIn() {
  app.replaceChildren($('#tpl-signin').content.cloneNode(true));
  setTitle();
  $('#btn-signin').addEventListener('click', async () => {
    try { await store.signIn(); } catch (e) { $('#signin-error').textContent = signInErrorMessage(e); }
  });
}

function renderMain() {
  app.replaceChildren($('#tpl-main').content.cloneNode(true));
  setTitle();
  const drop = $('#drop');
  const input = $('#file');
  const btn = $('#btn-upload');
  let file = null;

  const pick = (f) => {
    file = f || null;
    $('#file-name').hidden = !file;
    $('#file-name').textContent = file ? `已選擇：${file.name}` : '';
    btn.disabled = !file;
  };
  input.addEventListener('change', () => { pick(input.files[0]); $('#upload-result').innerHTML = ''; });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); $('#upload-result').innerHTML = ''; });

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = '檢查中…';
    const out = $('#upload-result');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await api('/api/upload', { method: 'POST', body: fd });
      if (data.errors) {
        out.innerHTML = `<div class="note-box"><strong class="error">檔案有 ${data.errors.length} 個問題，請修改後重新上傳：</strong>
          <ul class="error-list">${data.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
      } else {
        const j = data.job;
        out.innerHTML = `<div class="note-box">${data.duplicate ? '<strong>這份資料之前已經上傳過，不會重複報名。</strong><br>' : '<strong>上傳成功！</strong><br>'}
          團體「${esc(j.team)}」${j.members} 位成員，目前狀態：${jobBadge(j.status)}</div>`;
        pick(null);
        input.value = '';
        loadMyJobs();
      }
    } catch (e) {
      out.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
    btn.textContent = '上傳並檢查';
    btn.disabled = !file;
  });

  loadMyJobs();
}

async function loadMyJobs() {
  clearTimeout(pollTimer);
  const box = $('#my-jobs');
  if (!box) return;
  try {
    const jobs = await api('/api/my-jobs');
    box.innerHTML = jobs.length ? `<div class="table-wrap"><table class="grid">
      <thead><tr><th>上傳時間</th><th>團體</th><th>人數</th><th>狀態</th><th>說明</th></tr></thead>
      <tbody>${jobs.map((j) => `<tr>
        <td>${fmtDate(j.createdAt, true)}<br><span class="muted small mono">${esc(j.id)}</span></td>
        <td>${esc(j.team)}<br><span class="muted small">領隊 ${esc(j.leaderName)}</span></td>
        <td>${j.members}</td>
        <td>${jobBadge(j.status)}</td>
        <td class="job-msg">${esc(j.message || '')}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">還沒有上傳紀錄。</p>';
    // 還在處理中就每 8 秒更新一次
    if (jobs.some((j) => ['queued', 'sending', 'waiting_login'].includes(j.status))) pollTimer = setTimeout(loadMyJobs, 8000);
  } catch (e) {
    box.innerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}

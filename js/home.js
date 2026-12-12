import { store } from './store.js';
import { SITE, DEFAULT_PUBLIC } from './config.js';
import { $, esc, linkify, initChrome, renderAuthSlot } from './common.js';

initChrome('home');
store.onAuth((u) => renderAuthSlot(u, () => store.signOut()));

function renderInfo(p) {
  $('#h-name').textContent = SITE.name;
  $('#h-tagline').textContent = p.tagline;
  $('#i-time').textContent = p.time;
  $('#i-place').textContent = p.place;
  $('#i-dress').textContent = p.dress;
  $('#i-purpose').textContent = p.purpose;
  $('#i-rules').innerHTML = (p.rules || []).map((r) => `<li>${esc(r)}</li>`).join('');
  $('#i-notes').innerHTML = (p.notes || []).map((n) => `<li>${esc(n)}</li>`).join('');
}

renderInfo(DEFAULT_PUBLIC);
store.getSettings('public').then((s) => s && renderInfo({ ...DEFAULT_PUBLIC, ...s }));

store.listPosts().then((posts) => {
  posts.sort((a, b) => (b.pinned - a.pinned) || String(b.date).localeCompare(String(a.date)));
  $('#posts').innerHTML = posts.length
    ? posts.map((p) => `<li class="post">
        <div class="post-head"><h3>${p.pinned ? '<span class="pin">置頂</span>' : ''}${esc(p.title)}</h3>
        <time>${esc(p.date || '')}</time></div>
        <div class="post-body">${linkify(p.body || '')}</div></li>`).join('')
    : '<li class="muted">目前沒有公告</li>';
}).catch(() => { $('#posts').innerHTML = '<li class="muted">公告暫時無法載入</li>'; });

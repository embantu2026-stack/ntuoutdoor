import { store } from './store.js';
import { DEFAULT_PUBLIC, DEFAULT_PRIVATE } from './config.js';
import {
  $, $$, esc, toast, fmtDate, initChrome, renderAuthSlot, signInErrorMessage,
  suggestLineName, reviewOf, STATUS, PAYMENT, LINE_NAME,
} from './common.js';

initChrome('register');

const app = $('#app');
let user = null;
let application = null;
let pub = DEFAULT_PUBLIC;
let priv = DEFAULT_PRIVATE;

const show = (tplId) => {
  app.replaceChildren($(tplId).content.cloneNode(true));
};

store.getSettings('public').then((s) => { if (s) pub = { ...DEFAULT_PUBLIC, ...s }; });

store.onAuth(async (u) => {
  user = u;
  renderAuthSlot(u, () => store.signOut());
  if (!u) return renderSignIn();
  app.innerHTML = '<p class="loading">載入中…</p>';
  try {
    const [a, p, s] = await Promise.all([
      store.getApplication(u.uid), store.getSettings('private'), store.getSettings('public'),
    ]);
    application = a;
    if (p) priv = { ...DEFAULT_PRIVATE, ...p };
    if (s) pub = { ...DEFAULT_PUBLIC, ...s };
    application ? renderStatus() : renderForm();
  } catch (e) {
    app.innerHTML = `<p class="card error">讀取資料失敗：${esc(e.message || e)}</p>`;
  }
});

// ---------------- 登入 ----------------
function renderSignIn() {
  show('#tpl-signin');
  $('#btn-signin').addEventListener('click', async () => {
    $('#signin-error').textContent = '';
    try { await store.signIn(); } catch (e) { $('#signin-error').textContent = signInErrorMessage(e); }
  });
}

// ---------------- 繳費資訊 ----------------
function payBoxHtml() {
  const fee = Number(priv.fee || 0).toLocaleString('zh-TW');
  const hasBank = priv.account || priv.bankName;
  return `
    <div class="pay-title">入社費 <strong>NT$ ${esc(fee)}</strong><span class="muted small">　${esc(priv.feeNote || '')}</span></div>
    ${hasBank ? `<dl class="kv">
      <dt>銀行</dt><dd>${esc(priv.bankName)} ${priv.bankCode ? `（${esc(priv.bankCode)}）` : ''}</dd>
      <dt>帳號</dt><dd class="mono">${esc(priv.account)}</dd>
      <dt>戶名</dt><dd>${esc(priv.holder)}</dd>
    </dl>` : '<p class="muted small">匯款帳號尚未設定，請洽社團幹部。</p>'}`;
}

// ---------------- 報名表 ----------------
const STEPS = 5;
let step = 0;

function renderForm(existing = null) {
  show('#tpl-form');
  const form = $('#reg-form');
  $('#rules-box').innerHTML = `<ol>${pub.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>
    <p><strong>宗旨：</strong>${esc(pub.tagline)}。${esc(pub.purpose)}</p>
    <p><strong>時間：</strong>${esc(pub.time)}<br><strong>地點：</strong>${esc(pub.place)}<br><strong>服裝：</strong>${esc(pub.dress)}</p>
    <p><strong>運動時注意事項：</strong></p><ul class="ticks">${pub.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`;
  $('#pay-box').innerHTML = payBoxHtml();

  if (existing) fill(form, existing);
  step = 0;
  goTo(0);
  updateConditional(form);

  form.addEventListener('input', () => { updateConditional(form); $('#form-error').textContent = ''; });
  form.addEventListener('change', () => updateConditional(form));
  // 點「其他」的文字框時，自動勾選該選項
  $$('.other input:not([type])', form).forEach((t) => t.addEventListener('focus', () => {
    const r = t.closest('label').querySelector('input[type=radio],input[type=checkbox]');
    if (r && !r.checked) { r.checked = true; updateConditional(form); }
  }));

  $('#btn-prev').addEventListener('click', () => (step === 0 ? cancelEdit(existing) : goTo(step - 1)));
  $('#btn-next').addEventListener('click', () => { if (validateStep(form, step)) goTo(step + 1); });
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(form, existing); });
}

function cancelEdit(existing) {
  if (existing) renderStatus();
  else location.href = 'index.html';
}

function goTo(i) {
  step = Math.max(0, Math.min(STEPS - 1, i));
  $$('.step').forEach((fs) => (fs.hidden = Number(fs.dataset.step) !== step));
  $$('.stepper li').forEach((li, idx) => {
    li.classList.toggle('done', idx < step);
    li.classList.toggle('current', idx === step);
  });
  $('#btn-next').hidden = step === STEPS - 1;
  $('#btn-submit').hidden = step !== STEPS - 1;
  $('#btn-prev').textContent = step === 0 ? '取消' : '返回';
  if (step === STEPS - 1) $('#line-name-preview').textContent = suggestLineName(collect($('#reg-form')));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateConditional(form) {
  const identity = form.identity.value;
  const program = radioValue(form, 'program');
  const isTeacher = identity === '師長';
  const isEmbaSelf = program === 'EMBA' && identity !== '眷屬' && !isTeacher;
  $('[data-group="program"]').hidden = isTeacher;
  $('#f-cohort').hidden = isTeacher;
  $('#f-class').hidden = !isEmbaSelf;
  $('#f-track').hidden = !isEmbaSelf;
  const refRequired = !isTeacher && (identity === '眷屬' || (program && program !== 'EMBA'));
  $('#f-referrer').classList.toggle('req', refRequired);
  const preview = $('#line-name-preview');
  if (preview) preview.textContent = suggestLineName(collect(form));
}

function radioValue(form, name) {
  const el = form.querySelector(`input[name="${name}"]:checked`);
  if (!el) return '';
  if (el.value === '__other') return (form[`${name}_other`]?.value || '').trim();
  return el.value;
}

const visible = (el) => !el.closest('[hidden]');

function validateStep(form, i) {
  const fs = $(`.step[data-step="${i}"]`);
  $$('.invalid', fs).forEach((el) => el.classList.remove('invalid'));
  const problems = [];

  $$('input:not([type=radio]):not([type=checkbox]), select', fs).forEach((el) => {
    if (!visible(el) || el.closest('.other')) return;
    if (!el.checkValidity()) { el.classList.add('invalid'); problems.push(el); }
  });
  $$('input[type=checkbox][required]', fs).forEach((el) => {
    if (!el.checked) { el.closest('label').classList.add('invalid'); problems.push(el); }
  });
  $$('.field.req[data-group]', fs).forEach((g) => {
    if (!visible(g)) return;
    if (!radioValue(form, g.dataset.group)) { g.classList.add('invalid'); problems.push(g); }
  });
  const ref = $('#f-referrer', fs);
  if (ref && visible(ref) && ref.classList.contains('req') && !form.referrer.value.trim()) {
    form.referrer.classList.add('invalid'); problems.push(ref);
  }

  if (problems.length) {
    $('#form-error').textContent = '還有必填欄位未完成或格式不正確（紅框處）。';
    problems[0].scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    return false;
  }
  $('#form-error').textContent = '';
  return true;
}

function collect(form) {
  const v = (n) => (form[n]?.value || '').trim();
  const identity = v('identity');
  const isTeacher = identity === '師長';
  const program = isTeacher ? '' : radioValue(form, 'program');
  const isEmbaSelf = program === 'EMBA' && identity !== '眷屬' && !isTeacher;
  const goals = $$('input[name=goals]:checked', form)
    .map((c) => (c.value === '__other' ? v('goals_other') : c.value)).filter(Boolean);
  const data = {
    nameZh: v('nameZh'), nameEn: v('nameEn'), nickname: v('nickname'), birthday: v('birthday'),
    phone: v('phone'), lineId: v('lineId'), emergencyName: v('emergencyName'), emergencyPhone: v('emergencyPhone'),
    identity, program, cohort: isTeacher ? '' : v('cohort'),
    classGroup: isEmbaSelf ? radioValue(form, 'classGroup') : '',
    track: isEmbaSelf ? radioValue(form, 'track') : '',
    referrer: v('referrer'), gobi: v('gobi'), goals,
    payLast5: v('payLast5'), payDate: v('payDate'),
    agreeRules: form.agreeRules.checked, agreePrivacy: form.agreePrivacy.checked,
  };
  data.lineName = suggestLineName(data);
  return data;
}

function fill(form, a) {
  const simple = ['nameZh', 'nameEn', 'nickname', 'birthday', 'phone', 'lineId', 'emergencyName',
    'emergencyPhone', 'identity', 'cohort', 'referrer', 'gobi', 'payLast5', 'payDate'];
  simple.forEach((k) => { if (form[k]) form[k].value = a[k] || ''; });
  form.agreeRules.checked = !!a.agreeRules;
  form.agreePrivacy.checked = !!a.agreePrivacy;
  ['program', 'classGroup', 'track'].forEach((name) => {
    const val = a[name];
    if (!val) return;
    const r = form.querySelector(`input[name="${name}"][value="${CSS.escape(val)}"]`);
    if (r) r.checked = true;
    else {
      form.querySelector(`input[name="${name}"][value="__other"]`).checked = true;
      form[`${name}_other`].value = val;
    }
  });
  const known = ['減重', '健康', '破 PB'];
  (a.goals || []).forEach((g) => {
    if (known.includes(g)) form.querySelector(`input[name=goals][value="${g}"]`).checked = true;
    else {
      form.querySelector('input[name=goals][value="__other"]').checked = true;
      form.goals_other.value = g;
    }
  });
}

async function submit(form, existing) {
  for (let i = 0; i < STEPS; i++) {
    if (!validateStep(form, i)) { goTo(i); validateStep(form, i); return; }
  }
  const data = collect(form);
  const btn = $('#btn-submit');
  btn.disabled = true;
  btn.textContent = '送出中…';
  try {
    if (existing) await store.updateApplication(user.uid, data);
    else await store.createApplication(user, data);
    application = await store.getApplication(user.uid);
    toast(existing ? '已更新報名資料' : '報名已送出！');
    renderStatus();
  } catch (e) {
    $('#form-error').textContent = `送出失敗：${e.message || e}`;
    btn.disabled = false;
    btn.textContent = '送出報名';
  }
}

// ---------------- 狀態頁 ----------------
function renderStatus() {
  show('#tpl-status');
  const a = application;
  const r = reviewOf(a);
  $('#st-title').textContent = r.status === 'approved' ? '歡迎加入門外社！' : '報名已送出';
  $('#st-sub').textContent = `${a.nameZh}・${a.email}・送出於 ${fmtDate(a.createdAt, true)}`;
  const badge = $('#st-badge');
  badge.textContent = STATUS[r.status] || r.status;
  badge.className = `badge s-${r.status}`;

  if (r.note) {
    $('#st-note').hidden = false;
    $('#st-note').innerHTML = `<strong>管理員備註：</strong>${esc(r.note)}`;
  }

  const items = [
    ['填寫報名表', true, '已完成'],
    ['匯款核對', r.payment === 'verified', r.payment === 'problem'
      ? `有問題，請確認匯款（後五碼 ${esc(a.payLast5)}）` : `${PAYMENT[r.payment]}（後五碼 ${esc(a.payLast5)}）`, r.payment === 'problem'],
    ['加入 LINE 社群', r.lineJoined, r.lineJoined ? '已加入' : '尚未確認加入'],
    ['LINE 社群暱稱', r.lineNameStatus === 'ok', r.lineNameStatus === 'mismatch'
      ? `需改名${r.lineActualName ? `（目前為「${esc(r.lineActualName)}」）` : ''}` : LINE_NAME[r.lineNameStatus],
    r.lineNameStatus === 'mismatch'],
    ['管理員核准', r.status === 'approved', STATUS[r.status], r.status === 'rejected'],
  ];
  $('#st-checklist').innerHTML = items.map(([label, ok, text, bad]) =>
    `<li class="${ok ? 'ok' : bad ? 'bad' : 'wait'}"><span class="dot" aria-hidden="true"></span>
     <span class="label">${label}</span><span class="state">${text}</span></li>`).join('');

  const lineName = a.lineName || suggestLineName(a);
  $('#st-line-name').textContent = lineName;
  $('#btn-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(lineName); toast('已複製暱稱'); } catch { toast('複製失敗，請手動選取', 'err'); }
  });

  const invite = /^https:\/\//.test(priv.lineInvite || '') ? priv.lineInvite : '';
  const qr = /^data:image\/(png|jpeg|webp);base64,/.test(priv.lineQr || '') ? priv.lineQr : '';
  if ((invite || qr) && r.status !== 'rejected') {
    $('#st-line-join').hidden = false;
    if (qr) { $('#st-line-qr').src = qr; $('#st-line-qr').hidden = false; }
    if (invite) {
      $('#btn-line').href = invite;
      $('#st-line-link').href = invite;
      $('#st-line-link').textContent = invite;
      $('#btn-copy-link').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(invite); toast('已複製連結'); } catch { toast('複製失敗，請手動選取', 'err'); }
      });
    } else {
      $('#btn-line').hidden = true;
      $('.line-link-row').hidden = true;
    }
  }
  if (['pending', 'returned'].includes(r.status)) {
    const edit = $('#btn-edit');
    edit.hidden = false;
    edit.addEventListener('click', () => renderForm(application));
  }
  if (r.payment !== 'verified') $('#st-pay').innerHTML = payBoxHtml();
}

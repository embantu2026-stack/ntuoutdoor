// 馬拉松團報：呼叫 Cloud Functions（functions/）的共用工具
import { store, DEMO } from './store.js';
import { MARATHON } from './config.js';

// 示範模式（本機測試）連到本機的轉送伺服器：cd functions && npm run dev
const BASE = DEMO ? 'http://localhost:3000' : MARATHON.relayUrl;

export async function api(path, opts = {}) {
  const token = await store.getIdToken();
  let res;
  try {
    res = await fetch(BASE + path, { cache: 'no-store', ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${token}` } });
  } catch {
    throw new Error('連不上上傳伺服器。伺服器可能正在啟動（約 30 秒），請稍後再試一次。');
  }
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : null;
  if (res.status === 422 || (res.status === 400 && data?.errors)) return data; // 檔案檢查不通過
  if (!res.ok) throw new Error(data?.error || data?.errors?.[0] || `伺服器錯誤（${res.status}）`);
  return data;
}

export async function download(path, filename) {
  const token = await store.getIdToken();
  const res = await fetch(BASE + path, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error('下載失敗');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const JOB_STATUS = {
  queued: '排隊中',
  sending: '送出中',
  sent: '已完成報名',
  failed: 'iRunner 退件',
  waiting_login: '等待轉送',
  uncertain: '待幹部確認',
  dry_run: '檢查通過（測試模式）',
};

export const jobBadge = (s) => `<span class="badge j-${s}">${JOB_STATUS[s] || s}</span>`;

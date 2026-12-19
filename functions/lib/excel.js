// 讀取同學上傳的「iRunner 團報範例檔」格式 Excel，檢查並整理成乾淨的匯入檔。
// 版面（依活動 858 的範例檔）：
//   第 3 列 領隊欄位標題、第 4 列 領隊資料（A–O）
//   第 6 列 成員欄位標題、第 7 列起 成員資料（A–Q）
const XLSX = require('xlsx');

const LEADER_HEADERS = ['團體名稱', '領隊國籍', '領隊身分證字號', '領隊出生年月日', '領隊姓名', '領隊性別', '領隊行動電話', '郵遞區號', '縣市', '鄉鎮市區', '地址', '電子信箱', 'line ID', '公司抬頭', '統一編號'];
const LEADER_REQUIRED = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MEMBER_HEADERS = ['成員序', '國籍', '身分證字號', '出生年月日', '姓名', '性別', '行動電話', '緊急聯絡人', '緊急聯絡人電話', '緊急聯絡人關係', '報名項目', '小隊名稱', '棒次', '監護人姓名', '監護人身份證字號', '監護人聯絡電話', '級別／教職'];
const MEMBER_REQUIRED = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const ITEMS = [
  '【在校學生組／教職員工組】21KM競賽組接力賽',
  '【校友組】21KM競賽組接力賽',
  '【企業聯隊】21KM競賽組接力賽',
  '【在校學生組／教職員工組】10.5KM歡樂組接力賽',
  '【校友組】10.5KM歡樂組接力賽',
  '【企業聯隊】10.5KM歡樂組接力賽',
  '小小馬',
];
const TW = 'TWN-Taiwan';

const NOTE = '1.領隊資料與成員資料皆必填\n2.領隊即團體聯絡人\n3.如果領隊也要報名 => 領隊在成員資料也需要再填寫一次\n4.成員同一人可多列加報／加購；合併後以一人計（姓名＋身分證須一致）\n5.有規格加價購請填規格欄＋數量欄（空白數量＝1）；紀念衫依設定筆數帶入不加倍\n6.如有不清楚的地方，游標停在標題有附註可以參考或加LINE@客服：@irunner 詢問\n7.填寫時，如有下拉選單可使用，請按照下拉選單選項填寫，未按照格式將退件。';

// ---------- 格式整理 ----------
function pad(n) { return String(n).padStart(2, '0'); }
function toText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  return String(v).replace(/\u00a0/g, ' ').trim();
}
function normDate(s) {
  s = toText(s);
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : s;
}
function normPhone(s) {
  s = toText(s).replace(/[\s-]/g, '');
  if (/^9\d{8}$/.test(s)) s = '0' + s; // Excel 把開頭的 0 吃掉
  return s;
}

// ---------- 檢查 ----------
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVXYWZIO';
function twIdOk(id) {
  if (!/^[A-Z][1289]\d{8}$/.test(id)) return false;
  const n = LETTERS.indexOf(id[0]) + 10;
  let s = Math.floor(n / 10) + (n % 10) * 9;
  for (let i = 1; i < 9; i++) s += +id[i] * (9 - i);
  return (s + +id[9]) % 10 === 0;
}
function dateOk(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
function ageAt(birth, base) {
  const [by, bm, bd] = birth.split('-').map(Number), [y, m, d] = base.split('-').map(Number);
  return y - by - ((m < bm || (m === bm && d < bd)) ? 1 : 0);
}

/**
 * @param {Buffer} buf 上傳的檔案
 * @param {{ageBaseDate:string}} opts
 * @returns {{errors:string[], leader?:string[], members?:string[][], workbook?:Buffer}}
 */
function parseAndValidate(buf, opts) {
  let wb;
  try { wb = XLSX.read(buf, { type: 'buffer', cellDates: true }); }
  catch { return { errors: ['無法讀取檔案，請上傳 .xlsx 或 .xls 格式的 Excel'] }; }
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  const errors = [];
  const cell = (r, c) => toText((rows[r] || [])[c]);

  // 標題要和範例檔一致，避免欄位錯位
  const lh = LEADER_HEADERS.map((_, c) => cell(2, c));
  const mh = MEMBER_HEADERS.map((_, c) => cell(5, c));
  if (lh.join('|') !== LEADER_HEADERS.join('|') || mh.join('|') !== MEMBER_HEADERS.join('|')) {
    return { errors: ['檔案格式和 iRunner 團報範例檔不同：請用原本的範例檔填寫，不要新增、刪除或移動欄位與列（第 1 個工作表、第 3 列與第 6 列是標題）'] };
  }

  // 領隊（第 4 列）
  const leader = LEADER_HEADERS.map((_, c) => cell(3, c));
  leader[2] = leader[2].toUpperCase();
  leader[3] = normDate(leader[3]);
  leader[6] = normPhone(leader[6]);
  for (const c of LEADER_REQUIRED) if (!leader[c]) errors.push(`領隊「${LEADER_HEADERS[c]}」未填`);
  if (leader[1] === TW && leader[2] && !twIdOk(leader[2])) errors.push(`領隊身分證字號「${leader[2]}」錯誤`);
  if (leader[3] && !dateOk(leader[3])) errors.push(`領隊出生年月日「${leader[3]}」請用 西元年-月-日`);
  if (leader[1] === TW && leader[6] && !/^09\d{8}$/.test(leader[6])) errors.push(`領隊行動電話「${leader[6]}」格式錯誤`);
  if (leader[11] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(leader[11])) errors.push(`領隊電子信箱「${leader[11]}」格式錯誤`);
  if (leader[4] === '範例兒' || leader[2] === 'Z123456789') errors.push('領隊資料還是範例內容，請改成真實資料');

  // 成員（第 7 列起，遇到整列空白就略過）
  const members = [];
  for (let r = 6; r < rows.length; r++) {
    const m = MEMBER_HEADERS.map((_, c) => cell(r, c));
    if (m.slice(1).every(v => v === '')) continue;
    if (m[0].startsWith('(範例)') || m[4] === '範例兒') { errors.push(`第 ${r + 1} 列是範例資料，請刪除這列`); continue; }
    m[2] = m[2].toUpperCase();
    m[3] = normDate(m[3]);
    m[6] = normPhone(m[6]);
    m[8] = normPhone(m[8]);
    m[15] = normPhone(m[15]);
    m[14] = m[14].toUpperCase();
    m._row = r + 1;
    members.push(m);
  }
  if (!members.length) errors.push('沒有任何成員資料（從第 7 列開始填）');

  const legs = {}, count = {};
  members.forEach((m, i) => {
    const who = `第 ${m._row} 列${m[4] ? '（' + m[4] + '）' : ''}`;
    for (const c of MEMBER_REQUIRED) if (!m[c]) errors.push(`${who}「${MEMBER_HEADERS[c]}」未填`);
    const isTW = m[1] === TW;
    if (isTW && m[2] && !twIdOk(m[2])) errors.push(`${who}身分證字號「${m[2]}」錯誤`);
    if (m[3] && !dateOk(m[3])) errors.push(`${who}出生年月日「${m[3]}」請用 西元年-月-日`);
    if (m[5] && !['男', '女'].includes(m[5])) errors.push(`${who}性別請填「男」或「女」`);
    if (isTW && m[6] && !/^09\d{8}$/.test(m[6])) errors.push(`${who}行動電話「${m[6]}」格式錯誤`);
    const item = m[10];
    if (item && !ITEMS.includes(item)) { errors.push(`${who}報名項目「${item}」不在選單中，請用下拉選單選擇`); return; }
    if (item && item !== '小小馬') {
      const max = item.includes('21KM') ? 9 : 7;
      if (!m[11]) errors.push(`${who}接力賽要填小隊名稱`);
      if (!/^\d+$/.test(m[12]) || +m[12] < 1 || +m[12] > max) errors.push(`${who}棒次請填 1–${max}${max === 9 ? '（8、9 為候補）' : ''}`);
      else (legs[`${item}「${m[11]}」第 ${m[12]} 棒`] ||= []).push(m._row);
      const k = `${item}「${m[11]}」`; count[k] = (count[k] || 0) + 1;
    }
    if (item.startsWith('【在校學生組／教職員工組】') && !m[16]) errors.push(`${who}在校學生組／教職員工組要填級別／教職`);
    if (m[3] && dateOk(m[3]) && ageAt(m[3], opts.ageBaseDate) < 18) {
      for (const c of [13, 14, 15]) if (!m[c]) errors.push(`${who}未滿 18 歲，「${MEMBER_HEADERS[c]}」必填`);
    }
  });
  for (const [k, rs] of Object.entries(legs)) if (rs.length > 1) errors.push(`${k}重複：第 ${rs.join('、')} 列`);
  for (const [k, c] of Object.entries(count)) {
    const max = k.includes('21KM') ? 9 : 7;
    if (c > max) errors.push(`${k}有 ${c} 人，超過上限 ${max} 人`);
  }
  if (errors.length) return { errors };

  return { errors: [], leader, members: members.map(m => m.slice(0, 17)), workbook: buildWorkbook(leader, members) };
}

// 用整理過的資料重新產生一份乾淨的匯入檔（全部存成文字，棒次存數字）
function buildWorkbook(leader, members) {
  const rows = [
    [NOTE],
    ['↓　領隊資料 (於第四列填寫)'],
    LEADER_HEADERS,
    leader,
    ['↓　成員資料 (於第七列開始填寫)'],
    MEMBER_HEADERS,
    ...members.map((m, i) => [i + 1, ...m.slice(1, 12), m[12] ? Number(m[12]) : '', ...m.slice(13, 17)]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  for (const a of Object.keys(ws)) {
    if (a[0] === '!') continue;
    if (typeof ws[a].v !== 'number') { ws[a].t = 's'; ws[a].z = '@'; }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '報名資料(範例)');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { parseAndValidate, ITEMS, LEADER_HEADERS, MEMBER_HEADERS };

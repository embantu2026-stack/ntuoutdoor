// 報名進度：從 iRunner 後台讀取所有訂單，依班級、報名組別匯總。
// 只保留統計需要的欄位（訂單編號、狀態、團體名稱、小隊名稱、報名項目、人數），不保存任何成員個資。
const { parse } = require('node-html-parser');
const { ITEMS } = require('./excel');

// 完全不列入進度的訂單狀態
const EXCLUDED = ['已取消', '失效', '已退款', '交易失敗', '已併單', '核保失敗'];
const PAID = ['已繳款', '訂單成立(0元)', '金額溢繳'];
const OVERDUE = '逾期'; // 超過繳費期限：另外列出，不算進隊數與人數
const HIDE = '隱藏'; // 管理者把班級設成「隱藏」＝不列入（例如測試訂單）

const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

/** 篩選訂單頁（/board/filter）回傳的表格 → [{code, status}] */
function parseOrderList(html) {
  const root = parse(html);
  return root.querySelectorAll('tbody tr').map((tr) => {
    const cells = tr.querySelectorAll('td');
    const a = tr.querySelector('a[href*="/dashboard/order/"]');
    return a && { code: text(a), status: text(cells[0]) };
  }).filter(Boolean);
}

/** 單一訂單頁（/dashboard/order/{code}）→ {teamName, members:[{item, subteam, leg}]} */
function parseOrder(html) {
  const root = parse(html);
  const teamName = text(root.querySelector('#leader_TeamName'));
  const table = root.querySelector('#dataTable-mem');
  if (!table) return null;
  const heads = table.querySelectorAll('thead th').map(text);
  const col = heads.indexOf('報名項目');
  if (col < 0) return null;
  const members = table.querySelectorAll('tbody tr').map((tr) => {
    const cell = tr.querySelectorAll('td')[col];
    if (!cell) return null;
    const badge = (suffix) => text(cell.querySelectorAll('span').find((s) => (s.getAttribute('id') || '').endsWith(suffix)));
    const item = cell.childNodes.find((n) => n.nodeType === 3 && n.text.trim());
    return { item: item ? item.text.trim() : text(cell).split(' ')[0], subteam: badge('_teamname'), leg: badge('_relayno') };
  }).filter(Boolean);
  return { teamName, members };
}

/** 從團體名稱或小隊名稱猜班級：115C、108A、112級…；猜不到回傳 '' */
function detectClass(...names) {
  for (const s of names) {
    const t = String(s || '').toUpperCase().replace(/[０-９Ａ-Ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    let m = t.match(/(?<![0-9])(9\d|1[0-2]\d)\s*(?:級)?\s*([A-F])(?![A-Z])/);
    if (m) return `${m[1]}${m[2]}`;
    m = t.match(/(?<![0-9])(9\d|1[0-2]\d)(?![0-9])/);
    if (m) return `${m[1]}級`;
  }
  return '';
}

/** 抓 iRunner 全部訂單（取消的不抓明細） */
async function fetchOrders(client, { delayMs = 400 } = {}) {
  const csrf = await client.fetchCsrf();
  if (!csrf) throw Object.assign(new Error('iRunner 登入已失效'), { needLogin: true });
  const body = new URLSearchParams({
    event: String(client.actid), order_state: '', order_mode: '', isfree: '', filter: '', filter_input: '',
    period: '', period_time: '', number_period: '', number_period_min: '', number_period_max: '',
    regitems: '', paymodes: '', addoptions: '', custom_forms: '', csrf_token: csrf,
  });
  const res = await client.request('/board/filter', {
    method: 'POST', body,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest',
      Origin: client.base, Referer: `${client.base}/dashboard/${client.actid}/filter` },
  });
  if (res.status !== 200) throw new Error(`讀取訂單清單失敗（HTTP ${res.status}）`);
  const list = parseOrderList(await res.text());
  const orders = [];
  for (const o of list) {
    if (EXCLUDED.includes(o.status)) { orders.push({ ...o, teamName: '', members: [] }); continue; }
    const r = await client.getFollow(`/dashboard/order/${encodeURIComponent(o.code)}`);
    const d = r.status === 200 ? parseOrder(await r.text()) : null;
    if (!d) throw new Error(`讀取訂單 ${o.code} 失敗`);
    orders.push({ ...o, teamName: d.teamName, members: d.members });
    await new Promise((s) => setTimeout(s, delayMs));
  }
  return orders;
}

/** 存進資料庫的快照：每張訂單一筆，小隊合併成人數 */
function toSnapshot(orders) {
  return {
    updatedAt: new Date().toISOString(),
    orders: orders.map((o) => {
      const teams = {};
      for (const m of o.members) {
        const k = `${m.item}\u0000${m.subteam}`;
        teams[k] ||= { item: m.item, subteam: m.subteam, people: 0 };
        teams[k].people++;
      }
      const list = Object.values(teams);
      return { code: o.code, status: o.status, teamName: o.teamName, people: o.members.length, teams: list,
        classAuto: detectClass(o.teamName, ...list.map((t) => t.subteam)) };
    }),
  };
}

/** 依報名項目分組：在校生依班級；校友、企業聯隊各自一類；小小馬另計 */
const KIDS = '小小馬', ALUMNI = '校友', CORP = '企業聯隊', UNKNOWN = '未分類';
function teamClass(item, order, overrides) {
  if (item === KIDS) return KIDS;
  if (item.includes('【校友組】')) return ALUMNI;
  if (item.includes('【企業聯隊】')) return CORP;
  return overrides[order.code] || order.classAuto || UNKNOWN;
}
/** 管理頁顯示用：這張訂單會被分到哪裡（不含手動指定） */
function autoLabel(order) {
  const set = new Set(order.teams.map((t) => teamClass(t.item, order, {})));
  return [...set].join('、') || UNKNOWN;
}
const division = (item) => (item.includes('21KM') ? 'comp' : item.includes('10.5KM') ? 'fun' : 'other');

/** 給網站看的匯總：各班統計（競賽組／歡樂組、繳費與否）＋各班隊伍明細＋小小馬人數 */
function summarize(snapshot, overrides = {}) {
  const rows = [];
  for (const o of snapshot?.orders || []) {
    if (EXCLUDED.includes(o.status) || overrides[o.code] === HIDE) continue;
    const paid = PAID.includes(o.status), overdue = o.status === OVERDUE;
    for (const t of o.teams) {
      rows.push({ cls: teamClass(t.item, o, overrides), item: t.item, div: division(t.item),
        team: t.subteam || o.teamName, people: t.people, status: o.status, paid, overdue });
    }
  }
  const kids = rows.filter((r) => r.cls === KIDS);
  const teams = rows.filter((r) => r.cls !== KIDS);
  const rankCls = (c) => (c === ALUMNI ? [1, ''] : c === CORP ? [2, ''] : c === UNKNOWN ? [3, ''] : [0, c]);
  const classes = [...new Set(teams.map((r) => r.cls))].sort((a, b) => {
    const [pa, sa] = rankCls(a), [pb, sb] = rankCls(b);
    return pa - pb || sb.localeCompare(sa, 'zh-Hant', { numeric: true }); // 新的級別在前
  });
  const rank = (it) => (ITEMS.includes(it) ? ITEMS.indexOf(it) : 99);
  const items = [...new Set(teams.map((r) => r.item))].sort((a, b) => rank(a) - rank(b));
  // teams／people 只算有效報名（已繳＋未繳）；逾期另計
  const sumPeople = (rs) => rs.reduce((s, r) => s + r.people, 0);
  const count = (rs) => {
    const live = rs.filter((r) => !r.overdue), late = rs.filter((r) => r.overdue);
    return { teams: live.length, paid: live.filter((r) => r.paid).length, unpaid: live.filter((r) => !r.paid).length,
      people: sumPeople(live), overdue: late.length, overduePeople: sumPeople(late) };
  };
  const pub = ({ team, people, status, paid, overdue }) => ({ team, people, status, paid, overdue });
  return {
    updatedAt: snapshot?.updatedAt || null,
    totals: { ...count(teams), comp: count(teams.filter((r) => r.div === 'comp')), fun: count(teams.filter((r) => r.div === 'fun')) },
    stats: classes.map((cls) => {
      const rs = teams.filter((r) => r.cls === cls);
      return { cls, comp: count(rs.filter((r) => r.div === 'comp')), fun: count(rs.filter((r) => r.div === 'fun')), all: count(rs) };
    }),
    kids: { ...count(kids), list: kids.map(pub) },
    classes: classes.map((cls) => {
      const rs = teams.filter((r) => r.cls === cls);
      return {
        cls,
        people: count(rs).people,
        groups: items.filter((it) => rs.some((r) => r.item === it)).map((it) => ({
          item: it,
          teams: rs.filter((r) => r.item === it).sort((a, b) => a.overdue - b.overdue).map(pub), // 逾期排最後
        })),
      };
    }),
  };
}

module.exports = { parseOrderList, parseOrder, detectClass, fetchOrders, toSnapshot, summarize, autoLabel, HIDE };

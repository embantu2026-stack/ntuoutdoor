// 用管理者的 iRunner 登入狀態（Cookie），做和後台「確定匯入團報訂單」按鈕一樣的事：
//   1. GET  /dashboard/{actid}/import_sign_up  取得 csrf_token（同時確認還在登入中）
//   2. POST /board/import_sign_up/import       multipart：匯入選項 + file
//   3. 回傳 JSON：{error} 失敗、{msg} 成功
// 這不是 iRunner 的正式 API；iRunner 改版時這個檔案可能要跟著改。

const BASE = 'https://irunner.biji.co';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const CHECKBOXES = ['chk_option12', 'chk_customform', 'ignore_deadline', 'no_discount', 'birth_trans',
  'chk_item_age', 'chk_regitem_full', 'chk_idnum', 'chk_phone', 'chk_col', 'chk_full'];

class IRunnerClient {
  /**
   * @param {object} o
   * @param {number|string} o.actid         iRunner 活動編號
   * @param {object} o.importOptions        匯入頁上的選項
   * @param {() => Promise<object|null>} o.loadSession   讀取保存的 cookies
   * @param {(cookies:object) => Promise<void>} o.saveSession
   * @param {(st:{loggedIn:boolean,lastCheck:string}) => Promise<void>} [o.onStatus]  每次檢查登入後呼叫
   */
  constructor({ actid, importOptions, loadSession, saveSession, onStatus, base = BASE, log = console.log }) {
    this.actid = String(actid);
    this.importOptions = importOptions;
    this.loadSession = loadSession;
    this.saveSession = saveSession;
    this.onStatus = onStatus || (async () => {});
    this.base = base;
    this.log = log;
    this.jar = null;
    this.loggedIn = null; // null = 還沒檢查
    this.lastCheck = null;
  }

  async ensureJar() {
    if (!this.jar) this.jar = (await this.loadSession()) || {};
  }
  async hasCookies() { await this.ensureJar(); return Object.keys(this.jar).length > 0; }

  /** 管理者貼上瀏覽器的整串 Cookie（name=value; name2=value2） */
  async setCookieHeader(header) {
    const jar = {};
    for (const part of String(header).split(';')) {
      const i = part.indexOf('=');
      if (i > 0) jar[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    this.jar = jar;
    this.loggedIn = null;
    await this.saveSession(jar);
  }

  cookieHeader() { return Object.entries(this.jar || {}).map(([k, v]) => `${k}=${v}`).join('; '); }

  async absorb(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    let changed = false;
    for (const sc of list) {
      const [pair, ...attrs] = sc.split(';');
      const i = pair.indexOf('=');
      if (i <= 0) continue;
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      const gone = attrs.some((a) => /max-age=0/i.test(a)) || value === '' || value === 'deleted';
      if (gone) delete this.jar[name]; else this.jar[name] = value;
      changed = true;
    }
    if (changed) await this.saveSession(this.jar);
  }

  async request(url, init = {}) {
    await this.ensureJar();
    const res = await fetch(this.base + url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(120_000),
      headers: { 'User-Agent': UA, Cookie: this.cookieHeader(), ...(init.headers || {}) },
    });
    await this.absorb(res);
    return res;
  }

  /**
   * GET，並跟著 iRunner 網站內的轉址走（每一步都更新 cookie）。
   * iRunner 的短效登入過期時，會轉到 /auth/callback 用長效登入自動續上，再轉回原頁。
   * 只跟同一個網站的轉址；轉到其他網站（例如登入頁）就停，代表真的要重新登入。
   */
  async getFollow(url, maxHops = 5) {
    let res = await this.request(url);
    for (let hop = 0; hop < maxHops && res.status >= 300 && res.status < 400; hop++) {
      const loc = res.headers.get('location');
      if (!loc) break;
      const next = new URL(loc, this.base + url);
      if (next.origin !== new URL(this.base).origin) break;
      url = next.pathname + next.search;
      res = await this.request(url);
    }
    return res;
  }

  /** 讀取匯入頁：回傳 csrf_token；沒登入回傳 null */
  async fetchCsrf() {
    const res = await this.getFollow(`/dashboard/${this.actid}/import_sign_up`);
    const html = res.status === 200 ? await res.text() : '';
    const m = html.match(/name="csrf_token"[^>]*value="([0-9a-f]{16,})"/i)
      || html.match(/value="([0-9a-f]{16,})"[^>]*name="csrf_token"/i);
    const ok = !!m && html.includes('btn_import_team');
    this.loggedIn = ok;
    this.lastCheck = new Date().toISOString();
    await this.onStatus({ loggedIn: ok, lastCheck: this.lastCheck });
    return ok ? m[1] : null;
  }

  /** 定時呼叫：讓登入不過期，並回報是否仍在登入中 */
  async keepAlive() {
    if (!(await this.hasCookies())) { this.loggedIn = false; return false; }
    try { return !!(await this.fetchCsrf()); }
    catch (e) { this.log('[iRunner] 連線失敗：' + e.message); return this.loggedIn; }
  }

  /**
   * 匯入一份團報檔
   * @returns {Promise<{ok:boolean, needLogin?:boolean, retry?:boolean, message:string}>}
   */
  async importTeam(fileBuf, filename, memo) {
    let csrf;
    try { csrf = await this.fetchCsrf(); }
    catch (e) { return { ok: false, retry: true, message: '連不上 iRunner：' + e.message }; }
    if (!csrf) return { ok: false, needLogin: true, message: 'iRunner 登入已失效，等管理者更新登入狀態後會自動送出' };

    const o = this.importOptions;
    const fd = new FormData();
    fd.append('csrf_token', csrf);
    fd.append('isfree', String(o.isfree));
    fd.append('checkin', String(o.checkin));
    fd.append('paymode', String(o.paymode));
    if (o.paymode === 'ECATM') fd.append('bankcode', String(o.bankcode));
    if (o.free_fee) fd.append('free_fee', '1');
    fd.append('file', new Blob([fileBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
    fd.append('excelsheet', '0');
    for (const k of CHECKBOXES) if (o[k]) fd.append(k, '1');
    fd.append('memo', memo || '');
    fd.append('actid', this.actid);

    let res;
    try {
      res = await this.request('/board/import_sign_up/import', {
      method: 'POST',
      body: fd,
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        Origin: this.base,
        Referer: `${this.base}/dashboard/${this.actid}/import_sign_up`,
      },
      });
    } catch (e) {
      // 還沒連上就失敗 → 可以安全重試；送出途中斷線或逾時 → 不知道 iRunner 有沒有收到
      const code = e.cause?.code || '';
      if (['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(code)) {
        return { ok: false, retry: true, message: '連不上 iRunner：' + code };
      }
      return { ok: false, uncertain: true, message: '送出途中和 iRunner 的連線中斷：' + (code || e.message) };
    }
    const text = await res.text();
    if (res.status === 504) return { ok: false, uncertain: true, message: 'iRunner 逾時（504）：可能已匯入也可能沒有，請管理者到 iRunner 後台確認' };
    let json;
    try { json = JSON.parse(text); } catch {
      const needLogin = /沒有權限/.test(text) || (res.status >= 300 && res.status < 400);
      return { ok: false, needLogin, uncertain: !needLogin, message: `iRunner 回應異常（HTTP ${res.status}）` };
    }
    const strip = (s) => String(s).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
    if (json.error) return { ok: false, message: strip(json.error) };
    if (json.msg) return { ok: true, message: strip(json.msg) };
    return { ok: false, message: '匯入未完成（iRunner 沒有回傳結果）' };
  }
}

module.exports = { IRunnerClient };

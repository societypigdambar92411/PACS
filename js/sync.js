/* Google Sheet सिंक — यूज़र एक बार Google से लॉगिन करता है, ऐप उसकी अपनी Drive में शीट खुद बनाता है।
   अनुमति केवल drive.file की है: ऐप सिर्फ अपनी बनाई शीट देख/बदल सकता है, Drive की बाकी फाइलें नहीं।
   फोन का डेटा असली है, शीट उसकी अपने आप बनती कॉपी। इंटरनेट या लॉगिन न हो तो बदलाव कतार में रहते हैं। */
(function () {
  const S = { cfg: null, busy: false, again: false, error: '', needLogin: false, noSheet: false, pending: 0, onchange() {}, ondata() {} };
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
  const DRIVE = 'https://www.googleapis.com/drive/v3/', SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/';
  const clientId = () => (window.PACS_CONFIG && PACS_CONFIG.GOOGLE_CLIENT_ID || '').trim();
  const pad = n => String(n).padStart(2, '0');
  const stampOf = t => { const d = new Date(t); return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const LIVE = 'चालू', DEL = 'हटाई गई';
  class SyncError extends Error { constructor(m, code) { super(m); this.code = code; } }

  /* ---------- शीट के टैब ---------- */
  const BASE = [['स्थिति', 'status', 's'], ['बनी', 'createdAt', 'n', 1], ['बदली', 'updatedAt', 'n', 1]];
  const ENTRY = [['तारीख', 'date', 's'], ['खाद का नाम', 'name', 's'], ['कंपनी', 'company', 's'], ['बोरियाँ', 'bags', 'n'], ['प्रति बोरी KG', 'bagKg', 'n'],
    ['खुला KG', 'looseKg', 'n'], ['कुल KG', 'totalKg', 'n'], ['कुल MT', 'totalMt', 'n']];
  const IDS = [['खाद ID', 'productId', 's', 1], ['ID', 'id', 's', 1]];
  const TABS = {
    products: { name: 'खाद मास्टर', cols: [['खाद का नाम', 'name', 's'], ['कंपनी', 'company', 's'], ['प्रकार', 'kind', 's'], ['प्रति बोरी KG', 'bagKg', 'n'], ['शुरुआती बोरियाँ', 'openBags', 'n'],
      ['शुरुआती बोरी वजन KG', 'openBagKg', 'n', 1], ['शुरुआती खुला KG', 'openLooseKg', 'n'], ['कम स्टॉक सीमा (बोरी)', 'lowBags', 'n'], ...BASE, IDS[1]] },
    in: { name: 'आवक', cols: [...ENTRY, ['सप्लायर / चालान', 'ref', 's'], ...BASE, ...IDS] },
    out: { name: 'बिक्री', cols: [...ENTRY, ['किसान', 'farmer', 's'], ['मोबाइल', 'mobile', 's'], ['रसीद नंबर', 'receipt', 's'], ...BASE, ...IDS] },
    audit: { name: 'इतिहास', cols: [['समय', 'when', 's'], ['काम', 'action', 's'], ['किसमें', 'kind', 's'], ['पहले', 'before', 's'], ['बाद में', 'after', 's'], ['at', 'at', 'n', 1], ['रिकॉर्ड ID', 'recordId', 's', 1], IDS[1]] }
  };
  const STOCK = 'स्टॉक रिपोर्ट';
  const L = i => String.fromCharCode(65 + i); // 26 से कम कॉलम हैं
  const cell = v => ({ userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: v == null ? '' : String(v) } });
  const rowOf = (t, o) => ({ values: t.cols.map(([, k, ty]) => cell(ty === 'n' ? Number(o[k]) || 0 : o[k])) });

  /* ---------- लॉगिन ---------- */
  S.ready = () => !!clientId();
  const token = async () => { const t = await DB.getMeta('gtoken'); return t && t.exp > Date.now() + 60000 ? t.t : null; };
  const redirect = () => location.origin + location.pathname.replace(/index\.html$/, '');
  S.login = silent => {
    const n = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('pacs_oauth', JSON.stringify({ n, silent: !!silent, at: Date.now(), route: location.hash.slice(1) }));
    const q = new URLSearchParams({ client_id: clientId(), redirect_uri: redirect(), response_type: 'token', scope: SCOPE, state: n });
    if (S.cfg && S.cfg.email) q.set('login_hint', S.cfg.email); else if (!silent) q.set('prompt', 'select_account');
    if (silent) q.set('prompt', 'none');
    location.assign(AUTH + '?' + q);
  };
  // Google से लौटने पर पते में टोकन आता है: तुरंत पते से हटाओ, state मिलाओ
  S.takeReturn = async () => {
    const h = new URLSearchParams(location.hash.slice(1));
    if (!h.has('state') || !(h.has('access_token') || h.has('error'))) return null;
    let o = null; try { o = JSON.parse(localStorage.getItem('pacs_oauth')); } catch (e) {}
    localStorage.removeItem('pacs_oauth');
    history.replaceState(null, '', location.pathname + '#' + (o && o.route || 'dash'));
    if (!o || o.n !== h.get('state') || Date.now() - o.at > 36e5) return { error: 'लॉगिन पूरा नहीं हुआ। दोबारा कोशिश करें।' };
    if (h.has('error')) return { silent: o.silent, error: h.get('error') === 'access_denied' ? 'लॉगिन रद्द हुआ। शीट में सेव करने के लिए अनुमति देना ज़रूरी है।' : 'Google लॉगिन नहीं हुआ (' + h.get('error') + ')।' };
    if (!(h.get('scope') || '').split(' ').includes(SCOPE)) return { error: 'Drive में शीट बनाने की अनुमति नहीं मिली। दोबारा लॉगिन करके अनुमति दें।' };
    await DB.setMeta('gtoken', { t: h.get('access_token'), exp: Date.now() + Number(h.get('expires_in') || 0) * 1000 });
    return { ok: true, silent: o.silent };
  };
  /* ऐप खुलते समय कुछ भेजना बाकी हो और लॉगिन पुराना हो, तो बिना कुछ पूछे नया करने की कोशिश।
     पहले देखते हैं कि इंटरनेट सच में चल रहा है, ताकि ऑफलाइन में ऐप की जगह एरर पेज न आए। */
  S.trySilent = async stillIdle => {
    if (!S.cfg || !S.ready() || !S.pending || navigator.onLine === false || await token()) return;
    if (Date.now() - Number(localStorage.getItem('pacs_silent') || 0) < 30 * 60000) return;
    try { await fetch('https://accounts.google.com/generate_204', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(2500) }); } catch (e) { return; }
    if (!stillIdle()) return;
    localStorage.setItem('pacs_silent', Date.now());
    S.login(true);
  };

  /* ---------- Google API ---------- */
  async function api(method, url, body) {
    const t = await token();
    if (!t) throw new SyncError('Google लॉगिन फिर से करना है।', 'LOGIN');
    let r;
    try {
      r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + t, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout ? AbortSignal.timeout(60000) : undefined });
    } catch (e) { throw new SyncError('Google तक नहीं पहुँच पाए। इंटरनेट देखें, एंट्री फोन में सुरक्षित हैं।', 'NET'); }
    if (r.ok) return r.json();
    let e = {}; try { e = (await r.json()).error || {}; } catch (x) {}
    if (r.status === 401) { await DB.setMeta('gtoken', null); throw new SyncError('Google लॉगिन फिर से करना है।', 'LOGIN'); }
    if (r.status === 404) throw new SyncError('Drive में यह शीट नहीं मिली।', 'NOSHEET');
    if (r.status === 429 || /rate|quota/i.test(e.message || '')) throw new SyncError('Google ने थोड़ी देर रुकने को कहा है। कुछ मिनट बाद अपने आप भेजेंगे।', 'RATE');
    if (/has not been used|disabled/i.test(e.message || '')) throw new SyncError('Google Cloud में Sheets API और Drive API चालू (Enable) नहीं हैं।', 'SETUP');
    throw new SyncError('Google से गड़बड़ी आई: ' + (e.message || r.status));
  }
  const qs = o => { const p = new URLSearchParams(); Object.entries(o).forEach(([k, v]) => [].concat(v).forEach(x => p.append(k, x))); return p.toString(); };

  // पहले से बनी शीट ढूँढो (नया फोन), न मिले तो बनाओ
  async function findOrCreate(org, forceNew) {
    if (!forceNew) {
      const r = await api('GET', DRIVE + 'files?' + qs({ q: "appProperties has { key='app' and value='pacs-fertilizer' } and trashed=false", orderBy: 'createdTime', fields: 'files(id)', pageSize: 10 }));
      if (r.files && r.files[0]) return r.files[0].id;
    }
    return (await api('POST', DRIVE + 'files?fields=id', { name: 'PACS खाद स्टॉक' + (org ? ' - ' + org : ''), mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { app: 'pacs-fertilizer' } })).id;
  }
  // टैब न हों तो बनाओ। लौटाता है: {टैब का नाम: sheetId}
  async function ensureTabs(cfg) {
    const f = await api('GET', DRIVE + 'files/' + cfg.id + '?fields=trashed');
    if (f.trashed) throw new SyncError('शीट Drive के Trash में है। वहाँ से वापस लाएँ, या नई शीट बनाएँ।', 'NOSHEET');
    const m = await api('GET', SHEETS + cfg.id + '?fields=spreadsheetUrl,properties.title,sheets.properties(sheetId,title)');
    cfg.sheet = m.spreadsheetUrl; cfg.title = m.properties.title;
    const ids = {}; m.sheets.forEach(s => { ids[s.properties.title] = s.properties.sheetId; });
    const want = [[STOCK, null], ...Object.values(TABS).map(t => [t.name, t])], miss = want.filter(([n]) => ids[n] === undefined);
    if (!miss.length) return ids;
    const fresh = miss.length === want.length && m.sheets.length === 1, reqs = [];
    for (const [name, t] of miss) {
      let id;
      if (!t && fresh) { id = m.sheets[0].properties.sheetId; reqs.push({ updateSheetProperties: { properties: { sheetId: id, title: name, gridProperties: { frozenRowCount: 1 } }, fields: 'title,gridProperties.frozenRowCount' } }); }
      else { do id = 1 + Math.floor(Math.random() * 2e9); while (Object.values(ids).includes(id)); reqs.push({ addSheet: { properties: { sheetId: id, title: name, gridProperties: { rowCount: 1000, columnCount: 26, frozenRowCount: 1 } } } }); }
      ids[name] = id;
      reqs.push({ repeatCell: { range: { sheetId: id, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: t ? t.cols.length : 11 }, cell: { userEnteredFormat: { backgroundColor: { red: .043, green: .365, blue: .204 }, textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } }, wrapStrategy: 'WRAP' } }, fields: 'userEnteredFormat(backgroundColor,textFormat,wrapStrategy)' } });
      if (t) {
        reqs.push({ updateCells: { start: { sheetId: id, rowIndex: 0, columnIndex: 0 }, rows: [{ values: t.cols.map(c => cell(c[0])) }], fields: 'userEnteredValue' } });
        t.cols.forEach((c, i) => {
          if (c[2] === 's') reqs.push({ repeatCell: { range: { sheetId: id, startRowIndex: 1, startColumnIndex: i, endColumnIndex: i + 1 }, cell: { userEnteredFormat: { numberFormat: { type: 'TEXT' } } }, fields: 'userEnteredFormat.numberFormat' } });
          if (c[3]) reqs.push({ updateDimensionProperties: { range: { sheetId: id, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } });
        });
      }
    }
    await api('POST', SHEETS + cfg.id + ':batchUpdate', { requests: reqs });
    if (miss.some(([, t]) => t)) await DB.markAllDirty(); // टैब नया है, इसलिए पूरा डेटा भेजो
    return ids;
  }

  const rowP = p => ({ ...p, status: p.deleted ? DEL : LIVE });
  const rowE = pm => e => { const g = Calc.entryG(e), p = pm.get(e.productId) || {}; return { ...e, name: p.name, company: p.company, totalKg: g / 1000, totalMt: g / 1e6, status: e.deleted ? DEL : LIVE }; };
  const rowA = a => ({ ...a, when: stampOf(a.at), before: a.before ? JSON.stringify(a.before) : '', after: a.after ? JSON.stringify(a.after) : '' });
  const J = s => { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } };

  async function pull(cfg) {
    const ks = Object.keys(TABS);
    const r = await api('GET', SHEETS + cfg.id + '/values:batchGet?' + qs({ ranges: ks.map(k => `'${TABS[k].name}'!A2:${L(TABS[k].cols.length - 1)}`), valueRenderOption: 'UNFORMATTED_VALUE' }));
    const d = {};
    ks.forEach((k, i) => {
      d[k] = (r.valueRanges[i].values || []).map(row => {
        const o = {};
        TABS[k].cols.forEach(([, key, ty], j) => {
          const v = row[j];
          o[key] = ty === 'n' ? Number(v) || 0 : key === 'date' && typeof v === 'number' ? new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10) : v == null ? '' : String(v);
        });
        o.deleted = o.status === DEL ? 1 : 0;
        return o;
      }).filter(o => o.id);
    });
    return DB.importData({
      products: d.products, entries: [...d.in.map(e => ({ ...e, type: 'in' })), ...d.out.map(e => ({ ...e, type: 'out' }))],
      audit: d.audit.map(a => ({ ...a, before: J(a.before), after: J(a.after) }))
    }, 'merge', false);
  }

  const MAX = 800;
  async function push(cfg, ids) {
    for (let guard = 0; guard < 500; guard++) {
      const all = await DB.all(), E = rowE(new Map(all.products.map(p => [p.id, p])));
      let room = MAX; const sent = {};
      for (const k of ['products', 'entries', 'audit']) { sent[k] = all[k].filter(r => r.dirty).slice(0, room); room -= sent[k].length; }
      if (room === MAX && cfg.stockDay === App.today()) return;
      const recs = { products: sent.products.map(rowP), in: sent.entries.filter(e => e.type === 'in').map(E), out: sent.entries.filter(e => e.type === 'out').map(E), audit: sent.audit.map(rowA) };
      const ks = Object.keys(TABS).filter(k => recs[k].length), reqs = [];
      if (ks.length) {
        // शीट में कौन-सी ID किस लाइन पर है (यूज़र ने sort किया हो तब भी सही)
        const ranges = ks.flatMap(k => { const c = TABS[k].cols, a = L(c.length - 1), u = L(Math.max(0, c.findIndex(x => x[1] === 'updatedAt'))); return [`'${TABS[k].name}'!${a}2:${a}`, `'${TABS[k].name}'!${u}2:${u}`]; });
        const r = await api('GET', SHEETS + cfg.id + '/values:batchGet?' + qs({ ranges, majorDimension: 'COLUMNS', valueRenderOption: 'UNFORMATTED_VALUE' }));
        ks.forEach((k, i) => {
          const t = TABS[k], col = j => (r.valueRanges[j].values || [[]])[0] || [], id = col(i * 2), upd = col(i * 2 + 1), at = new Map(id.map((v, n) => [String(v), n])), add = [];
          recs[k].forEach(o => {
            const n = at.get(o.id);
            if (n === undefined) return add.push(rowOf(t, o));
            if (k !== 'audit' && Number(upd[n]) > o.updatedAt) return;
            reqs.push({ updateCells: { start: { sheetId: ids[t.name], rowIndex: n + 1, columnIndex: 0 }, rows: [rowOf(t, o)], fields: 'userEnteredValue' } });
          });
          if (add.length) reqs.push({ appendCells: { sheetId: ids[t.name], rows: add, fields: 'userEnteredValue' } });
        });
      }
      const st = App.stockSheet(all);
      reqs.push({ updateCells: { range: { sheetId: ids[STOCK], startRowIndex: 0, startColumnIndex: 0, endColumnIndex: st[0].length }, rows: st.map(r => ({ values: r.map(cell) })), fields: 'userEnteredValue' } });
      await api('POST', SHEETS + cfg.id + ':batchUpdate', { requests: reqs }); // एक साथ: या सब, या कुछ नहीं
      cfg.stockDay = App.today();
      await DB.markClean(sent);
      if (room > 0) return;
    }
  }
  const count = async () => { const a = await DB.all(); return ['products', 'entries', 'audit'].reduce((s, k) => s + a[k].filter(r => r.dirty).length, 0); };

  S.init = async () => {
    const c = await DB.getMeta('sync'); S.cfg = c && c.id ? c : null;
    S.pending = await count(); S.needLogin = !!S.cfg && !await token(); S.onchange();
  };
  // लॉगिन के बाद: खाते की शीट जोड़ो
  S.connect = async (org, forceNew) => {
    S.busy = true; S.error = ''; S.noSheet = false; S.onchange();
    try {
      const email = (await api('GET', DRIVE + 'about?fields=user(emailAddress)')).user.emailAddress;
      if (S.cfg && S.cfg.email && S.cfg.email !== email) {
        await DB.setMeta('gtoken', null); S.needLogin = true;
        throw new SyncError(`यह शीट ${S.cfg.email} खाते में है। उसी खाते से लॉगिन करें।`);
      }
      if (!S.cfg || forceNew) {
        const id = await findOrCreate(org, forceNew);
        await DB.markAllDirty();
        S.cfg = { id, email }; await DB.setMeta('sync', S.cfg);
      }
      S.needLogin = false;
    } catch (e) { S.error = e.message; S.busy = false; S.onchange(); return false; }
    S.busy = false;
    await S.run(true);
    return !S.error;
  };
  S.disconnect = async () => { S.cfg = null; S.error = ''; S.needLogin = S.noSheet = false; await DB.setMeta('sync', null); await DB.setMeta('gtoken', null); S.onchange(); };
  // full: पहले शीट से नया डेटा लो, फिर भेजो
  S.run = async full => {
    S.pending = await count();
    if (!S.cfg || navigator.onLine === false) { S.onchange(); return; }
    if (S.busy) { S.again = true; return; }
    if (!await token()) { S.needLogin = true; S.error = ''; S.onchange(); return; }
    S.busy = true; S.onchange();
    const cfg = S.cfg;
    try {
      // टैब की जाँच ऐप खुलने पर या "अभी सिंक करें" पर; हर एंट्री पर नहीं, ताकि सेव जल्दी हो
      let n = 0;
      const all = async () => { cfg.ids = await ensureTabs(cfg); n = await pull(cfg); await push(cfg, cfg.ids); };
      if (full || !cfg.ids) await all();
      else try { await push(cfg, cfg.ids); } catch (e) { if (e.code) throw e; cfg.ids = null; await all(); }
      cfg.last = Date.now(); S.error = ''; S.needLogin = S.noSheet = false;
      if (S.cfg === cfg) await DB.setMeta('sync', cfg);
      if (n) await S.ondata();
    } catch (e) {
      if (e.code === 'LOGIN') { S.needLogin = true; S.error = ''; }
      else { S.error = e.message; S.noSheet = e.code === 'NOSHEET'; }
    }
    S.busy = false; S.pending = await count(); S.onchange();
    if (S.again) { S.again = false; if (!S.error && !S.needLogin) await S.run(); }
  };
  S.stampOf = stampOf;
  window.Sync = S;
})();

/* Google Sheet सिंक — फोन का डेटा असली, शीट उसकी अपने आप बनती कॉपी। इंटरनेट न हो तो बदलाव कतार में रहते हैं। */
(function () {
  const S = { cfg: null, busy: false, again: false, error: '', pending: 0, onchange() {}, ondata() {} };
  const pad = n => String(n).padStart(2, '0');
  const stampOf = t => { const d = new Date(t); return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const LIVE = 'चालू', DEL = 'हटाई गई';
  const localTest = ['localhost', '127.0.0.1'].includes(location.hostname);

  S.key = async () => {
    let k = await DB.getMeta('syncKey');
    if (!k) { k = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(36).padStart(2, '0')).join(''); await DB.setMeta('syncKey', k); }
    return k;
  };
  S.code = async () => GAS_CODE.replace('__KEY__', await S.key());

  async function call(cfg, body) {
    let r, txt;
    try {
      // text/plain: Apps Script में CORS preflight से बचने के लिए ज़रूरी
      r = await fetch(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, key: cfg.key, url: cfg.url }), signal: AbortSignal.timeout ? AbortSignal.timeout(90000) : undefined });
      txt = await r.text();
    } catch (e) {
      throw new Error(navigator.onLine === false ? 'इंटरनेट नहीं है' : 'Google Sheet तक नहीं पहुँच पाए। इंटरनेट देखें, और Deploy में “Who has access: Anyone” चुना हो।');
    }
    let j; try { j = JSON.parse(txt); } catch (e) { throw new Error('लिंक से सही जवाब नहीं मिला। Deploy में “Execute as: Me” और “Who has access: Anyone” चुनकर मिला /exec लिंक डालें।'); }
    if (!j.ok) throw new Error(j.code === 'KEY' ? 'गुप्त कुंजी मेल नहीं खाती। ऐप से कोड दोबारा कॉपी करके Apps Script में डालें और Deploy > Manage deployments > Edit > New version करें।' : 'Google Sheet: ' + j.error);
    return j;
  }

  const rowP = p => ({ ...p, status: p.deleted ? DEL : LIVE });
  const rowE = pm => e => { const g = Calc.entryG(e), p = pm.get(e.productId) || {}; return { ...e, name: p.name, company: p.company, totalKg: g / 1000, totalMt: g / 1e6, status: e.deleted ? DEL : LIVE }; };
  const rowA = a => ({ ...a, when: stampOf(a.at), before: a.before ? JSON.stringify(a.before) : '', after: a.after ? JSON.stringify(a.after) : '' });
  const J = s => { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } };

  async function pull(cfg) {
    const { data: d } = await call(cfg, { action: 'pull' });
    const del = r => ({ ...r, deleted: r.status === DEL ? 1 : 0 });
    return DB.importData({
      products: d.products.map(del),
      entries: [...d.in.map(r => ({ ...del(r), type: 'in' })), ...d.out.map(r => ({ ...del(r), type: 'out' }))],
      audit: d.audit.map(a => ({ ...a, before: J(a.before), after: J(a.after) }))
    }, 'merge', false);
  }
  async function push(cfg) {
    let info;
    for (let guard = 0; guard < 500; guard++) {
      const all = await DB.all(), pm = new Map(all.products.map(p => [p.id, p]));
      const d = { products: all.products.filter(r => r.dirty), entries: all.entries.filter(r => r.dirty), audit: all.audit.filter(r => r.dirty) };
      let room = 200; const sent = {};
      for (const k of ['products', 'entries', 'audit']) { sent[k] = d[k].slice(0, room); room -= sent[k].length; }
      const n = 200 - room;
      if (!n && info) break;
      if (!n && cfg.stockDay === App.today()) break;
      const E = rowE(pm);
      info = await call(cfg, { action: 'push', data: {
        products: sent.products.map(rowP), in: sent.entries.filter(e => e.type === 'in').map(E), out: sent.entries.filter(e => e.type === 'out').map(E), audit: sent.audit.map(rowA)
      }, stock: App.stockSheet(all) });
      cfg.stockDay = App.today();
      await DB.markClean(sent);
      if (n < 200) { const left = await count(); if (!left) break; }
    }
    return info;
  }
  const count = async () => { const a = await DB.all(); return ['products', 'entries', 'audit'].reduce((s, k) => s + a[k].filter(r => r.dirty).length, 0); };

  S.init = async () => { S.cfg = await DB.getMeta('sync') || null; S.pending = await count(); S.onchange(); };
  S.connect = async link => {
    link = link.trim();
    const [url, hash] = link.split('#');
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url) && !(localTest && /^http:\/\/(localhost|127)/.test(url))) throw new Error('लिंक https://script.google.com/ से शुरू और /exec पर खत्म होना चाहिए।');
    if (S.busy) throw new Error('सिंक चल रहा है, थोड़ी देर बाद कोशिश करें।');
    const cfg = { url, key: hash || await S.key() };
    S.busy = true; S.onchange();
    try {
      const n = await pull(cfg);
      if (hash) await DB.setMeta('syncKey', hash);
      if (S.cfg && S.cfg.url !== url || !S.cfg) await DB.markAllDirty();
      const info = await push(cfg);
      if (info) { cfg.sheet = info.sheet; cfg.title = info.title; }
      cfg.last = Date.now(); S.cfg = cfg; S.error = '';
      await DB.setMeta('sync', cfg);
      return n;
    } finally { S.busy = false; S.pending = await count(); S.onchange(); }
  };
  S.disconnect = async () => { S.cfg = null; S.error = ''; await DB.setMeta('sync', null); S.onchange(); };
  // full: पहले शीट से नया डेटा लो, फिर भेजो
  S.run = async full => {
    S.pending = await count();
    if (!S.cfg || navigator.onLine === false) { S.onchange(); return; }
    if (S.busy) { S.again = true; return; }
    S.busy = true; S.onchange();
    const cfg = S.cfg;
    try {
      const n = full ? await pull(cfg) : 0;
      const info = await push(cfg);
      if (info) { cfg.sheet = info.sheet; cfg.title = info.title; }
      cfg.last = Date.now(); S.error = '';
      if (S.cfg === cfg) await DB.setMeta('sync', cfg);
      if (n) S.ondata();
    } catch (e) { S.error = e.message; }
    S.busy = false; S.pending = await count(); S.onchange();
    if (S.again) { S.again = false; S.run(); }
  };
  S.stampOf = stampOf;
  window.Sync = S;
})();

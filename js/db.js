/* IndexedDB — हर बदलाव एक ही ट्रांजैक्शन में: जाँच + सेव + इतिहास */
(function () {
  const NAME = 'pacs-fertilizer', STORES = ['products', 'entries', 'audit'];
  let dbp;
  const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const uid = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'x' + Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''));
  class UserError extends Error {}

  function open() {
    return dbp || (dbp = new Promise((ok, no) => {
      const r = indexedDB.open(NAME, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('products', { keyPath: 'id' });
        d.createObjectStore('entries', { keyPath: 'id' }).createIndex('productId', 'productId');
        d.createObjectStore('audit', { keyPath: 'id' });
        d.createObjectStore('meta', { keyPath: 'key' });
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { dbp = null; no(r.error); };
    }));
  }
  // fn के अंदर केवल IndexedDB के await हों; कोई भी गलती हो तो पूरा बदलाव रद्द
  async function tx(stores, fn, mode = 'readwrite') {
    const d = await open();
    const t = d.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    const done = new Promise((ok, no) => {
      t.oncomplete = ok; t.onerror = () => no(t.error); t.onabort = () => no(t.error || new Error('रद्द'));
    });
    done.catch(() => {});
    let out;
    try { out = await fn(n => t.objectStore(n)); }
    catch (e) { try { t.abort(); } catch (_) {} throw e; }
    await done;
    return out;
  }
  const bump = (rec, old) => { rec.updatedAt = Math.max(Date.now(), ((old && old.updatedAt) || 0) + 1); rec.dirty = 1; return rec; };
  const strip = r => { if (!r) return null; const c = { ...r }; delete c.dirty; return c; };
  const log = (s, action, kind, before, after) => s('audit').put({
    id: uid(), at: Date.now(), action, kind, recordId: (after || before).id, before: strip(before), after: strip(after), dirty: 1
  });
  const fmt = gm => (gm / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 }) + ' KG';
  const dmy = d => d.split('-').reverse().join('-');

  async function guard(s, p) {
    const all = await req(s('entries').index('productId').getAll(p.id));
    const bad = Calc.firstShort(p, all);
    if (bad) throw new UserError(`यह बदलाव सेव नहीं हुआ: ${dmy(bad.date)} को “${p.name}” का स्टॉक ${fmt(-bad.bal)} कम पड़ जाएगा। उपलब्ध स्टॉक से अधिक बिक्री नहीं हो सकती।`);
  }

  function checkEntry(e) {
    if (!/^\d{4}-\d\d-\d\d$/.test(e.date)) throw new UserError('सही तारीख चुनें।');
    if (!Number.isInteger(e.bags) || e.bags < 0) throw new UserError('बोरियों की संख्या पूरी संख्या में लिखें।');
    if (!(e.looseKg >= 0) || !isFinite(e.looseKg)) throw new UserError('खुली मात्रा सही लिखें।');
    if (!(e.bagKg > 0)) throw new UserError('प्रति बोरी वजन सही नहीं है।');
    if (Calc.entryG(e) <= 0) throw new UserError('बोरी या खुली मात्रा में से कम से कम एक भरें।');
  }

  function saveEntry(data) {
    return tx(STORES, async s => {
      const old = data.id ? await req(s('entries').get(data.id)) : null;
      if (data.id && (!old || old.deleted)) throw new UserError('यह एंट्री अब मौजूद नहीं है।');
      const e = bump({ createdAt: Date.now(), ...old, ...data, id: data.id || uid(), deleted: 0 }, old);
      const p = await req(s('products').get(e.productId));
      if (!p || p.deleted) throw new UserError('पहले खाद चुनें।');
      checkEntry(e);
      await req(s('entries').put(e));
      await guard(s, p);
      if (old && old.productId !== e.productId) await guard(s, await req(s('products').get(old.productId)));
      log(s, old ? 'बदली' : 'जोड़ी', e.type, old, e);
      return e;
    });
  }
  function setEntryDeleted(id, del) {
    return tx(STORES, async s => {
      const old = await req(s('entries').get(id));
      if (!old || !!old.deleted === del) throw new UserError(del ? 'यह एंट्री पहले ही हट चुकी है।' : 'यह एंट्री पहले से मौजूद है।');
      const p = await req(s('products').get(old.productId));
      if (!del && (!p || p.deleted)) throw new UserError('इस एंट्री की खाद मास्टर में नहीं है। पहले खाद वापस लाएँ।');
      const e = bump({ ...old, deleted: del ? 1 : 0 }, old);
      await req(s('entries').put(e));
      await guard(s, p);
      log(s, del ? 'हटाई' : 'वापस लाई', e.type, old, e);
    });
  }
  // applyWeight: पुरानी एंट्री में भी नया बोरी-वजन लगाना है या नहीं
  function saveProduct(data, applyWeight) {
    return tx(STORES, async s => {
      const all = await req(s('products').getAll());
      const old = data.id ? all.find(x => x.id === data.id) : null;
      const p = bump({ createdAt: Date.now(), ...old, ...data, id: data.id || uid(), deleted: 0 }, old);
      if (!p.name) throw new UserError('खाद का नाम लिखें।');
      if (!p.company) throw new UserError('कंपनी का नाम लिखें।');
      if (!(p.bagKg > 0)) throw new UserError('एक बोरी का वजन लिखें।');
      if (!Number.isInteger(p.openBags) || p.openBags < 0 || !(p.openLooseKg >= 0)) throw new UserError('शुरुआती स्टॉक सही लिखें।');
      if (!Number.isInteger(p.lowBags) || p.lowBags < 0) throw new UserError('कम स्टॉक सीमा पूरी संख्या में लिखें।');
      const k = x => [x.name, x.company, Calc.g(x.bagKg)].join('|').toLowerCase();
      if (all.some(x => !x.deleted && x.id !== p.id && k(x) === k(p))) throw new UserError('यही खाद, कंपनी और वजन पहले से मास्टर में है।');
      p.openBagKg = !old || applyWeight ? p.bagKg : (old.openBagKg || old.bagKg);
      await req(s('products').put(p));
      if (old) {
        const es = await req(s('entries').index('productId').getAll(p.id));
        const rename = old.name !== p.name || old.company !== p.company;
        for (const e of es) if (applyWeight || rename) {
          const n = bump({ ...e, bagKg: applyWeight ? p.bagKg : e.bagKg }, e);
          if (applyWeight && !e.deleted && e.bagKg !== n.bagKg) log(s, 'वजन बदला', e.type, e, n);
          s('entries').put(n);
        }
      }
      await guard(s, p);
      log(s, old ? 'बदली' : 'जोड़ी', 'product', old, p);
      return p;
    });
  }
  function setProductDeleted(id, del) {
    return tx(STORES, async s => {
      const old = await req(s('products').get(id));
      if (!old || !!old.deleted === del) throw new UserError(del ? 'यह खाद पहले ही हट चुकी है।' : 'यह खाद पहले से मौजूद है।');
      const n = Calc.live(await req(s('entries').index('productId').getAll(id))).length;
      if (del && n) throw new UserError(`इस खाद की ${n} आवक/बिक्री एंट्री हैं, इसलिए यह नहीं हट सकती। पहले वे एंट्री हटाएँ।`);
      const p = bump({ ...old, deleted: del ? 1 : 0 }, old);
      s('products').put(p);
      log(s, del ? 'हटाई' : 'वापस लाई', 'product', old, p);
    });
  }

  // बाहर से आया डेटा (बैकअप / Google Sheet) — जाँचकर साफ करो
  function clean(d) {
    const bad = m => { throw new UserError('फाइल/शीट का डेटा सही नहीं है: ' + m); };
    if (!d || !Array.isArray(d.products) || !Array.isArray(d.entries)) bad('यह PACS Fertilizer का डेटा नहीं है।');
    const S = v => v == null ? '' : String(v).trim();
    const N = (v, what) => { const n = Number(v === '' || v == null ? 0 : v); if (!isFinite(n) || n < 0) bad(what); return n; };
    const I = (v, what) => { const n = N(v, what); if (!Number.isInteger(n)) bad(what); return n; };
    const products = d.products.map(p => {
      const w = `खाद “${S(p.name)}”`;
      const o = { id: S(p.id), name: S(p.name), company: S(p.company), kind: S(p.kind), bagKg: N(p.bagKg, w + ' का वजन'),
        openBags: I(p.openBags, w + ' की शुरुआती बोरी'), openLooseKg: N(p.openLooseKg, w + ' का खुला स्टॉक'), lowBags: I(p.lowBags, w + ' की सीमा'),
        deleted: Number(p.deleted) ? 1 : 0, createdAt: N(p.createdAt, w), updatedAt: N(p.updatedAt, w) };
      o.openBagKg = N(p.openBagKg, w) || o.bagKg;
      if (!o.id || !o.name || !(o.bagKg > 0)) bad(w);
      return o;
    });
    const entries = d.entries.map(e => {
      const w = `${e.type === 'in' ? 'आवक' : 'बिक्री'} एंट्री ${S(e.date)}`;
      const o = { id: S(e.id), type: e.type, date: S(e.date), productId: S(e.productId), bags: I(e.bags, w), bagKg: N(e.bagKg, w), looseKg: N(e.looseKg, w),
        ref: S(e.ref), farmer: S(e.farmer), mobile: S(e.mobile), receipt: S(e.receipt),
        deleted: Number(e.deleted) ? 1 : 0, createdAt: N(e.createdAt, w), updatedAt: N(e.updatedAt, w) };
      if (!o.id || !o.productId || !['in', 'out'].includes(o.type)) bad(w);
      try { checkEntry(o); } catch (x) { bad(w + ' — ' + x.message); }
      return o;
    });
    const audit = (Array.isArray(d.audit) ? d.audit : []).filter(a => a && a.id && a.recordId).map(a => ({
      id: S(a.id), at: Number(a.at) || 0, action: S(a.action), kind: S(a.kind), recordId: S(a.recordId), before: a.before || null, after: a.after || null }));
    return { products, entries, audit };
  }

  /* mode 'merge': जो रिकॉर्ड नया (updatedAt) हो वही रहे।
     mode 'replace': फोन का डेटा बैकअप जैसा हो जाए; जो बैकअप में नहीं, वह "हटाई गई" बनता है (मिटता नहीं)। */
  function importData(raw, mode, dirty) {
    const d = clean(raw);
    return tx(STORES, async s => {
      let changed = 0;
      for (const st of ['products', 'entries']) {
        const cur = new Map((await req(s(st).getAll())).map(x => [x.id, x]));
        const seen = new Set();
        for (const r of d[st]) {
          const o = cur.get(r.id); seen.add(r.id);
          if (mode === 'replace') { s(st).put(bump(r, o)); changed++; }
          else if (!o || r.updatedAt > o.updatedAt) { r.dirty = dirty ? 1 : 0; s(st).put(r); changed++; }
        }
        if (mode === 'replace') for (const o of cur.values()) if (!seen.has(o.id) && !o.deleted) {
          const n = bump({ ...o, deleted: 1 }, o);
          s(st).put(n); log(s, 'हटाई', st === 'products' ? 'product' : o.type, o, n); changed++;
        }
      }
      const have = new Set(await req(s('audit').getAllKeys()));
      d.audit.forEach(a => { if (!have.has(a.id)) s('audit').put({ ...a, dirty: dirty ? 1 : 0 }); });
      const ps = await req(s('products').getAll()), es = await req(s('entries').getAll());
      const pm = new Map(ps.map(p => [p.id, p]));
      for (const e of Calc.live(es)) { const p = pm.get(e.productId); if (!p || p.deleted) throw new UserError(`${dmy(e.date)} की एक एंट्री की खाद मास्टर में नहीं मिली। डेटा नहीं बदला गया।`); }
      for (const p of Calc.live(ps)) { const b = Calc.firstShort(p, es); if (b) throw new UserError(`इस डेटा से ${dmy(b.date)} को “${p.name}” का स्टॉक शून्य से नीचे जाता है। डेटा नहीं बदला गया।`); }
      return changed;
    });
  }

  const all = () => tx(STORES, async s => {
    const [products, entries, audit] = await Promise.all(STORES.map(n => req(s(n).getAll())));
    return { products, entries, audit };
  }, 'readonly');
  const getMeta = k => tx(['meta'], async s => { const r = await req(s('meta').get(k)); return r && r.value; }, 'readonly');
  const setMeta = (key, value) => tx(['meta'], async s => { s('meta').put({ key, value }); });
  // भेजने के बाद बदला न हो तभी "सिंक हो गया" मानो
  const markClean = sent => tx(STORES, async s => {
    for (const st of STORES) for (const r of sent[st]) {
      const c = await req(s(st).get(r.id));
      if (c && c.dirty && c.updatedAt === r.updatedAt) { c.dirty = 0; s(st).put(c); }
    }
  });
  const markAllDirty = () => tx(STORES, async s => {
    for (const st of STORES) for (const r of await req(s(st).getAll())) { r.dirty = 1; s(st).put(r); }
  });

  window.DB = { open, all, getMeta, setMeta, saveEntry, setEntryDeleted, saveProduct, setProductDeleted, importData, markClean, markAllDirty, strip, uid, UserError };
})();

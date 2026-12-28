(function () {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const main = $('#main'), dlg = $('#dlg'), ask = $('#ask');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const dmy = d => d ? d.split('-').reverse().join('-') : '';
  const nf = (n, d = 3) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: d });
  const kg = g => nf(g / 1000) + ' KG', mt = g => nf(g / 1e6, 6) + ' MT';
  const T = { in: 'आवक', out: 'बिक्री', product: 'खाद मास्टर' };
  const MONTHS = ['जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
  const IN = '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14"/></svg>', OUT = '<svg viewBox="0 0 24 24"><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 20h14"/></svg>';
  let D = { products: [], entries: [], audit: [] }, org = '', lastBackup = 0, installEvt = null, route = '';
  const ui = { stockView: 'card', rep: 'today', from: '', to: '', month: '', company: '', product: '', q: '', qt: '', limit: 50 };

  const load = async () => { D = await DB.all(); };
  const P = () => Calc.live(D.products).sort((a, b) => a.name.localeCompare(b.name, 'hi') || a.company.localeCompare(b.company));
  const E = () => Calc.live(D.entries);
  const prod = id => D.products.find(p => p.id === id) || { name: '(खाद नहीं मिली)', company: '' };
  const byNew = (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt;
  const byOld = (a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? a.createdAt - b.createdAt : a.type === 'in' ? -1 : 1);
  const plabel = p => `${p.name} — ${p.company} (${nf(p.bagKg)} KG)`;
  const bagText = (b, l) => [b ? `${nf(b)} बोरी` : '', l ? `${nf(l)} KG खुला` : ''].filter(Boolean).join(' + ') || '0 बोरी';
  const balText = r => `${nf(r.bags)} पूरी बोरी + ${nf(r.loose)} KG खुला`;

  let tt;
  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3800); }
  function confirmBox(title, text, yes, red) {
    ask.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="stack"><button class="btn ${red ? 'red' : ''}" value="1">${esc(yes)}</button><button class="btn ghost" value="0">रहने दें</button></div>`;
    return new Promise(ok => {
      ask.onclick = e => { const b = e.target.closest('button'); if (b) ask.close(b.value); };
      ask.onclose = () => ok(ask.returnValue === '1');
      ask.returnValue = '0'; ask.showModal();
    });
  }
  const fail = e => { if (!(e instanceof DB.UserError)) console.error(e); return e instanceof DB.UserError ? e.message : 'सेव नहीं हो पाया: ' + (e && e.message || e); };
  // बदलाव के बाद: डेटा दोबारा पढ़ो, स्क्रीन ताज़ा करो, शीट में भेजो
  async function changed(msg) { await load(); bc && bc.postMessage(1); render(true); if (msg) toast(msg); Sync.run(); }
  const bc = window.BroadcastChannel ? new BroadcastChannel('pacs') : null;
  if (bc) bc.onmessage = async () => { await load(); softRefresh(); };
  function softRefresh() { // खुला फॉर्म न बिगड़े
    if (dlg.open) return;
    if (route === 'in' || route === 'sale') { const l = $('#recent'); if (l) l.innerHTML = recent(route === 'in' ? 'in' : 'out'); const f = $('form', main); if (f && f.recalc) f.recalc(); }
    else if (route !== 'settings' && document.activeElement?.tagName !== 'INPUT') render(true);
  }

  /* ---------- साझा टुकड़े ---------- */
  function entCard(e) {
    const p = prod(e.productId), g = Calc.entryG(e);
    const info = e.type === 'in' ? [e.ref] : [e.farmer, e.mobile, e.receipt && 'रसीद ' + e.receipt];
    return `<button class="ent ${e.type}" data-edit="${esc(e.id)}"><span class="ic">${e.type === 'in' ? IN : OUT}</span><span class="m"><b>${esc(p.name)}</b><span>${esc(p.company)}, ${dmy(e.date)}</span>${info.filter(Boolean).length ? `<span>${esc(info.filter(Boolean).join(', '))}</span>` : ''}</span><span class="q">${e.type === 'in' ? '+' : '−'}${kg(g)}<span>${esc(bagText(e.bags, e.looseKg))}</span></span></button>`;
  }
  const recent = type => { const l = E().filter(e => e.type === type).sort(byNew).slice(0, 10); return l.length ? l.map(entCard).join('') : `<p class="hint">अभी कोई ${T[type]} एंट्री नहीं है।</p>`; };
  const noProduct = () => `<div class="card empty"><p>अभी कोई खाद दर्ज नहीं है।<br>पहले खाद का नाम, कंपनी और बोरी का वजन जोड़ें।</p><button class="btn" data-act="newProduct">पहली खाद जोड़ें</button></div>`;
  const field = (label, inner, opt) => `<label class="f"><span>${label}${opt ? ' <i>(वैकल्पिक)</i>' : ''}</span>${inner}</label>`;
  const num = (name, v, step, extra = '') => `<input name="${name}" type="number" min="0" step="${step}" inputmode="${step === '1' ? 'numeric' : 'decimal'}" value="${v || v === 0 ? v : ''}" ${extra}>`;
  const read = el => el.validity.badInput ? NaN : el.value === '' ? 0 : Number(el.value);

  /* ---------- आवक / बिक्री फॉर्म ---------- */
  function entryForm(type, e) {
    const ps = P(), sel = e ? e.productId : ui.lastP && ps.some(p => p.id === ui.lastP) ? ui.lastP : ps.length === 1 ? ps[0].id : '';
    return `<form class="ef" novalidate>
      ${field(type === 'in' ? 'आवक की तारीख' : 'बिक्री की तारीख', `<input name="date" type="date" max="${today()}" value="${e ? e.date : today()}" required>`)}
      ${field('खाद का नाम', `<select name="productId"><option value="">खाद चुनें</option>${ps.map(p => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(plabel(p))}</option>`).join('')}</select>`)}
      <div class="two">${field('कंपनी', '<input name="co" readonly tabindex="-1">')}${field('प्रति बोरी वजन', '<input name="bw" readonly tabindex="-1">')}</div>
      ${type === 'out' ? '<div class="av" aria-live="polite"></div>' : ''}
      <div class="two">${field(type === 'in' ? 'प्राप्त बोरियाँ' : 'बेची गई बोरियाँ', num('bags', e && e.bags, '1', 'placeholder="0"'))}${field('खुली खाद (KG)', num('looseKg', e && e.looseKg || '', 'any', 'placeholder="0"'))}</div>
      <div class="tot" aria-live="polite"></div>
      ${type === 'in' ? field('सप्लायर या चालान नंबर', `<input name="ref" maxlength="120" value="${esc(e && e.ref)}">`, 1)
        : field('किसान का नाम', `<input name="farmer" maxlength="80" autocomplete="off" value="${esc(e && e.farmer)}">`, 1)
        + `<div class="two">${field('मोबाइल नंबर', `<input name="mobile" type="tel" inputmode="numeric" maxlength="10" autocomplete="off" value="${esc(e && e.mobile)}">`, 1)}${field('रसीद नंबर', `<input name="receipt" maxlength="40" autocomplete="off" value="${esc(e && e.receipt)}">`, 1)}</div>`}
      <p class="msg" role="alert" hidden></p>
      <button class="btn ${type === 'out' ? 'sale' : ''}" type="submit">${e ? 'बदलाव सेव करें' : type === 'in' ? 'आवक सेव करें' : 'बिक्री सेव करें'}</button>
      ${e ? '<button class="btn redg" type="button" data-x="del">यह एंट्री हटाएँ</button><button class="btn ghost" type="button" data-x="close">बंद करें</button>' : ''}
    </form>`;
  }
  function bindEntry(f, type, e, done) {
    picks(f);
    const el = f.elements, msg = $('.msg', f);
    const others = () => D.entries.filter(x => !e || x.id !== e.id);
    const calc = () => {
      const p = D.products.find(x => x.id === el.productId.value);
      const w = p ? (e && e.productId === p.id ? e.bagKg : p.bagKg) : 0;
      const bags = read(el.bags), loose = read(el.looseKg), g = p ? bags * Calc.g(w) + Calc.g(loose) : 0;
      return { p, w, bags, loose, g, max: p && type === 'out' && el.date.value ? Calc.maxSell(p, others(), el.date.value) : null };
    };
    f.recalc = () => {
      const c = calc(), tot = $('.tot', f), av = $('.av', f);
      el.co.value = c.p ? c.p.company : ''; el.bw.value = c.p ? nf(c.w) + ' KG' : '';
      msg.hidden = true;
      if (av) {
        av.hidden = !c.p || c.max == null;
        if (!av.hidden) {
          const s = Calc.split(c.max, c.p.bagKg), now = Calc.stock(c.p, others()).bal;
          av.innerHTML = `<p>उपलब्ध स्टॉक: <b>${kg(c.max)}</b></p><p>${balText(s)} = ${mt(c.max)}</p>${now !== c.max ? `<p>यह ${dmy(el.date.value)} के हिसाब से है। अभी का कुल स्टॉक ${kg(now)} है।</p>` : ''}`;
        }
      }
      const over = c.max != null && c.g > c.max;
      tot.classList.toggle('err', over);
      tot.innerHTML = `<p>${type === 'in' ? 'कुल आवक' : 'कुल बिक्री'}</p><b>${isFinite(c.g) ? `${kg(c.g)} = ${mt(c.g)}` : 'संख्या सही लिखें'}</b>`
        + (over ? `<p>उपलब्ध स्टॉक से ${kg(c.g - c.max)} ज़्यादा है। यह बिक्री सेव नहीं होगी।</p>` : c.max != null && c.g > 0 ? `<p>बिक्री के बाद बचेगा: ${kg(c.max - c.g)}</p>` : '');
    };
    f.oninput = f.onchange = f.recalc; f.recalc();
    const err = m => { $('#toast').classList.remove('on'); msg.textContent = m; msg.hidden = false; msg.scrollIntoView({ block: 'center' }); };
    f.onsubmit = async ev => {
      ev.preventDefault();
      if (f.busy) return;
      const c = calc();
      if (!el.date.value) return err('सही तारीख चुनें।');
      if (el.date.value > today()) return err('आगे की तारीख की एंट्री नहीं हो सकती।');
      if (!c.p) return err('पहले खाद चुनें।');
      if (!Number.isInteger(c.bags) || c.bags < 0) return err('बोरियों की संख्या पूरी संख्या में लिखें। आधी बोरी को “खुली खाद” में KG में लिखें।');
      if (!(c.loose >= 0)) return err('खुली मात्रा सही लिखें।');
      if (!(c.g > 0)) return err('बोरी या खुली मात्रा में से कम से कम एक भरें।');
      if (c.max != null && c.g > c.max) return err(`उपलब्ध स्टॉक केवल ${kg(c.max)} है। इससे ज़्यादा बिक्री सेव नहीं हो सकती।`);
      const d = { type, date: el.date.value, productId: c.p.id, bags: c.bags, bagKg: c.w, looseKg: Calc.g(c.loose) / 1000 };
      if (type === 'in') d.ref = el.ref.value.trim();
      else {
        d.farmer = el.farmer.value.trim(); d.mobile = el.mobile.value.trim(); d.receipt = el.receipt.value.trim();
        if (d.mobile && !/^[6-9]\d{9}$/.test(d.mobile)) return err('मोबाइल नंबर 10 अंकों का सही नंबर हो, या खाली छोड़ दें।');
      }
      if (e) d.id = e.id;
      f.busy = true;
      try { await DB.saveEntry(d); ui.lastP = d.productId; ui.lastD = d.date; await done(d, c.g); }
      catch (x) { err(fail(x)); }
      f.busy = false;
    };
  }
  function editEntry(id) {
    const e = D.entries.find(x => x.id === id); if (!e || e.deleted) return;
    dlg.innerHTML = `<h2>${T[e.type]} एंट्री बदलें</h2>` + entryForm(e.type, e);
    const f = $('form', dlg);
    bindEntry(f, e.type, e, async () => { dlg.close(); await changed('बदलाव सेव हुआ। स्टॉक दोबारा जोड़ लिया गया।'); });
    $('[data-x=close]', f).onclick = () => dlg.close();
    $('[data-x=del]', f).onclick = async () => {
      if (!await confirmBox('एंट्री हटाएँ?', `${T[e.type]}: ${prod(e.productId).name}, ${dmy(e.date)}, ${kg(Calc.entryG(e))}\nस्टॉक अपने आप ठीक हो जाएगा। हटाई गई एंट्री सेटिंग्स के “बदलाव का इतिहास” से वापस लाई जा सकती है।`, 'हाँ, हटाएँ', 1)) return;
      try { await DB.setEntryDeleted(e.id, true); dlg.close(); await changed('एंट्री हटा दी गई।'); }
      catch (x) { const m = $('.msg', f); m.textContent = fail(x); m.hidden = false; }
    };
    dlg.showModal();
  }

  /* ---------- सिलेक्ट बॉक्स (पूरे ऐप में एक जैसा) ---------- */
  // face: दबाने वाला बॉक्स, opts(): [[value, text]], cur(): चुना हुआ value, extra: नीचे का अलग बटन
  function dropdown(face, id, opts, cur, onPick, extra) {
    const box = document.createElement('div');
    box.className = 'opts'; box.hidden = true; box.id = 'opts-' + id; box.setAttribute('role', 'listbox');
    face.closest('label').after(box);
    face.classList.add('sel');
    face.setAttribute('role', 'combobox'); face.setAttribute('aria-haspopup', 'listbox'); face.setAttribute('aria-controls', box.id); face.setAttribute('aria-expanded', 'false');
    const usable = () => face.tagName !== 'INPUT' || face.readOnly;
    box.shut = () => { box.hidden = true; face.setAttribute('aria-expanded', 'false'); };
    const open = () => {
      $$('.opts').forEach(b => { if (b !== box && b.shut) b.shut(); });
      box.innerHTML = opts().map(([v, t]) => `<button type="button" role="option" data-v="${esc(v)}" aria-selected="${v === cur()}">${esc(t)}</button>`).join('') + (extra ? `<button type="button" class="new">${extra}</button>` : '');
      box.hidden = false; face.setAttribute('aria-expanded', 'true');
      const c = $('[aria-selected=true]', box); if (c) box.scrollTop = c.offsetTop - box.offsetTop - 60;
      const r = box.getBoundingClientRect(), lim = innerHeight - (dlg.open ? 20 : 84);
      if (r.bottom > lim) (dlg.open ? dlg : window).scrollBy(0, r.bottom - lim);
    };
    face.onclick = e => { if (!usable()) return; e.preventDefault(); box.hidden ? open() : box.shut(); };
    face.onkeydown = e => {
      if (usable() && ['Enter', ' ', 'ArrowDown'].includes(e.key)) { e.preventDefault(); if (box.hidden) open(); ($('[aria-selected=true]', box) || $('button', box)).focus(); }
    };
    box.onkeydown = e => {
      const b = $$('button', box), i = b.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (b[i + (e.key === 'ArrowDown' ? 1 : -1)] || b[i]).focus(); }
      if (e.key === 'Escape') { e.preventDefault(); box.shut(); face.focus(); }
    };
    box.onclick = e => { const b = e.target.closest('button'); if (!b) return; box.shut(); face.focus({ preventScroll: true }); onPick(b.classList.contains('new') ? null : b.dataset.v); };
  }
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.opts,.sel')) $$('.opts').forEach(b => b.shut && b.shut()); });
  const fire = el => el.dispatchEvent(new Event('input', { bubbles: true }));
  // लिस्ट से चुनें, या "दूसरा नाम लिखें" से अपना नाम लिखें
  function combo(inp, ph, list) {
    const opts = [...new Set(list.filter(Boolean))];
    inp.readOnly = true; inp.placeholder = ph;
    dropdown(inp, inp.name, () => opts.map(o => [o, o]), () => inp.value, v => {
      if (v == null) { inp.readOnly = false; inp.classList.remove('sel'); if (opts.includes(inp.value)) inp.value = ''; inp.placeholder = 'यहाँ नाम लिखें'; inp.focus(); }
      else inp.value = v;
      fire(inp);
    }, 'दूसरा नाम लिखें');
    inp.onblur = () => { if (inp.readOnly) return; const v = inp.value.trim(); inp.value = v; if (v && !opts.includes(v)) opts.push(v); inp.readOnly = true; inp.classList.add('sel'); inp.placeholder = ph; };
  }
  // साधारण <select> को भी वही रूप दो; मान <select> में ही रहता है
  function picks(root) {
    $$('select', root).forEach(sel => {
      const face = document.createElement('button'), name = sel.closest('label').querySelector('span').textContent;
      face.type = 'button'; face.className = 'face';
      const show = () => { const o = sel.options[sel.selectedIndex]; face.textContent = o ? o.text : ''; face.classList.toggle('none', !sel.value); face.setAttribute('aria-label', name + ': ' + face.textContent); };
      sel.hidden = true; sel.after(face); show();
      dropdown(face, sel.name || sel.dataset.u, () => [...sel.options].filter(o => o.value || sel.dataset.u).map(o => [o.value, o.text]), () => sel.value, v => { sel.value = v; show(); fire(sel); });
    });
  }

  /* ---------- खाद मास्टर ---------- */
  function editProduct(id) {
    const p = id && D.products.find(x => x.id === id);
    dlg.innerHTML = `<h2>${p ? 'खाद की जानकारी बदलें' : 'नई खाद जोड़ें'}</h2><form novalidate>
      ${field('खाद का नाम', `<input name="name" maxlength="60" autocomplete="off" value="${esc(p && p.name)}">`)}
      ${field('कंपनी का नाम', `<input name="company" maxlength="60" autocomplete="off" value="${esc(p && p.company)}">`)}
      ${field('खाद का प्रकार', `<input name="kind" maxlength="40" autocomplete="off" value="${esc(p && p.kind)}">`)}
      ${field('एक बोरी का वजन (KG)', num('bagKg', p && p.bagKg, 'any', 'placeholder="45 या 50"'))}
      <div class="two">${field('शुरुआती बोरियाँ', num('openBags', p && p.openBags, '1', 'placeholder="0"'))}${field('शुरुआती खुला (KG)', num('openLooseKg', p && p.openLooseKg, 'any', 'placeholder="0"'))}</div>
      ${field('कम स्टॉक की चेतावनी कब दें (बोरी)', num('lowBags', p ? p.lowBags : 20, '1'))}
      <div class="tot"></div><p class="msg" role="alert" hidden></p>
      <button class="btn" type="submit">${p ? 'बदलाव सेव करें' : 'खाद सेव करें'}</button>
      ${p ? '<button class="btn redg" type="button" data-x="del">यह खाद हटाएँ</button>' : ''}<button class="btn ghost" type="button" data-x="close">बंद करें</button>
    </form>`;
    const f = $('form', dlg), el = f.elements, msg = $('.msg', f);
    const err = m => { $('#toast').classList.remove('on'); msg.textContent = m; msg.hidden = false; msg.scrollIntoView({ block: 'center' }); };
    const re = () => { msg.hidden = true; const g = read(el.openBags) * Calc.g(read(el.bagKg)) + Calc.g(read(el.openLooseKg)); $('.tot', f).innerHTML = `<p>शुरुआती स्टॉक</p><b>${isFinite(g) ? `${kg(g)} = ${mt(g)}` : 'संख्या सही लिखें'}</b>`; };
    f.oninput = re; re();
    combo(el.name, 'खाद चुनें', ['यूरिया', 'DAP', 'MOP (पोटाश)', 'SSP', 'NPK 12:32:16', 'NPK 10:26:26', 'NPS 20:20:0:13', 'अमोनियम सल्फेट', ...D.products.map(x => x.name)]);
    combo(el.company, 'कंपनी चुनें', ['IFFCO', 'KRIBHCO', 'IPL', 'NFL', 'CIL', 'HURL', 'RCF', ...D.products.map(x => x.company)]);
    combo(el.kind, 'प्रकार चुनें', ['नाइट्रोजन (N)', 'फॉस्फेट (P)', 'पोटाश (K)', 'NPK मिश्रित', 'सूक्ष्म पोषक', 'जैविक', ...D.products.map(x => x.kind)]);
    $('[data-x=close]', f).onclick = () => dlg.close();
    if (p) $('[data-x=del]', f).onclick = async () => {
      if (!await confirmBox('खाद हटाएँ?', `${plabel(p)} मास्टर से हट जाएगी।`, 'हाँ, हटाएँ', 1)) return;
      try { await DB.setProductDeleted(p.id, true); dlg.close(); await changed('खाद हटा दी गई।'); } catch (x) { err(fail(x)); }
    };
    f.onsubmit = async ev => {
      ev.preventDefault(); if (f.busy) return;
      const d = { name: el.name.value.trim(), company: el.company.value.trim(), kind: el.kind.value.trim(), bagKg: Calc.g(read(el.bagKg)) / 1000, openBags: read(el.openBags), openLooseKg: Calc.g(read(el.openLooseKg)) / 1000, lowBags: read(el.lowBags) };
      if (p) d.id = p.id;
      let apply = true;
      f.busy = true;
      try {
        if (p && p.bagKg !== d.bagKg && d.bagKg > 0) {
          apply = await confirmBox('बोरी का वजन बदल रहा है', `${nf(p.bagKg)} KG से ${nf(d.bagKg)} KG।\n\nअगर पहले वजन गलत लिखा था, तो पुरानी एंट्री में भी नया वजन लगाएँ।\nअगर अब कंपनी की बोरी का वजन ही बदल गया है, तो “रहने दें” दबाएँ और नए वजन वाली खाद अलग से जोड़ें।`, 'गलती थी, सब जगह बदलें');
          if (!apply) { el.bagKg.value = p.bagKg; re(); f.busy = false; return; }
        }
        await DB.saveProduct(d, apply); dlg.close(); await changed(p ? 'खाद की जानकारी बदल दी गई।' : 'खाद जोड़ दी गई।');
      } catch (x) { err(fail(x)); }
      f.busy = false;
    };
    dlg.showModal();
  }

  /* ---------- स्क्रीन ---------- */
  const pages = {
    dash: ['PACS खाद स्टॉक', () => {
      const ps = P(); if (!ps.length) return noProduct() + `<div id="nudge" class="nudge">${sheetNudge()}</div>`;
      const rs = ps.map(p => Calc.stock(p, D.entries)), sum = k => rs.reduce((a, r) => a + r[k], 0);
      const t = E().filter(e => e.type === 'out' && e.date === today()), tg = t.reduce((a, e) => a + Calc.entryG(e), 0);
      const low = rs.filter(r => r.low);
      const last = E().sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);
      return `<section class="hero"><p>वर्तमान उपलब्ध स्टॉक</p><p class="big">${nf(sum('bal') / 1e6, 3)}<small>MT</small></p><p class="kg">${kg(sum('bal'))}</p>
        <div class="eq"><div>कुल शुरुआती स्टॉक<b>${kg(sum('open'))}</b></div><div>+ कुल आवक<b>${kg(sum('in'))}</b></div><div>− कुल बिक्री<b>${kg(sum('out'))}</b></div><div class="sum">= उपलब्ध स्टॉक<b>${kg(sum('bal'))}</b></div></div></section>
        <div class="two"><a class="btn" href="#in">${IN}आवक जोड़ें</a><a class="btn sale" href="#sale">${OUT}बिक्री करें</a></div>
        <div class="two"><div class="card stat"><span>आज की बिक्री</span><b>${kg(tg)}</b><span>${mt(tg)}, ${t.length} एंट्री</span></div>
        <button class="card stat" style="text-align:left" data-go="master"><span>कुल खाद के प्रकार</span><b>${ps.length}</b><span class="ok">खाद मास्टर देखें</span></button></div>
        ${low.length ? `<section class="card low"><h2>कम स्टॉक की चेतावनी</h2><ul>${low.map(r => `<li><span>${esc(r.p.name)}, ${esc(r.p.company)}</span><b>${r.bal > 0 ? bagText(r.bags, r.loose) : 'स्टॉक खत्म'}</b></li>`).join('')}</ul></section>` : '<p class="card ok">सभी खाद का स्टॉक तय सीमा से ऊपर है।</p>'}
        <div id="nudge" class="nudge">${sheetNudge()}</div><h2 class="sec">हाल की एंट्री</h2><div class="list">${last.length ? last.map(entCard).join('') : '<p class="hint">आवक या बिक्री सेव करते ही यहाँ दिखेगी।</p>'}</div>`;
    }],
    in: ['खाद आवक', () => P().length ? `<section class="card">${entryForm('in')}</section><h2 class="sec">पिछली आवक</h2><div class="list" id="recent">${recent('in')}</div>` : noProduct(), () => bindMain('in')],
    sale: ['खाद बिक्री', () => P().length ? `<section class="card">${entryForm('out')}</section><h2 class="sec">पिछली बिक्री</h2><div class="list" id="recent">${recent('out')}</div>` : noProduct(), () => bindMain('out')],
    stock: ['स्टॉक रिपोर्ट', () => {
      const ps = P(); if (!ps.length) return noProduct();
      const rep = stockReport();
      return `<div class="seg"><button data-view="card" class="${ui.stockView === 'card' ? 'on' : ''}">कार्ड</button><button data-view="table" class="${ui.stockView === 'table' ? 'on' : ''}">टेबल</button></div>
      ${ui.stockView === 'table' ? table(rep.tables[0]) : ps.map(p => { const r = Calc.stock(p, D.entries); return `<section class="card sk ${r.low ? 'islow' : ''}"><h3>${esc(p.name)} ${r.low ? '<span class="tag">कम स्टॉक</span>' : ''}</h3><p class="co">${esc([p.company, p.kind].filter(Boolean).join(', '))}</p>
        <div class="bal"><b>${balText(r)}</b>= ${kg(r.bal)} = ${mt(r.bal)}</div>
        <dl><dt>प्रति बोरी वजन</dt><dd>${nf(p.bagKg)} KG</dd><dt>शुरुआती स्टॉक</dt><dd>${kg(r.open)}</dd><dt>कुल आवक</dt><dd>${kg(r.in)}</dd><dt>कुल बिक्री</dt><dd>${kg(r.out)}</dd><dt>बचा हुआ KG</dt><dd>${kg(r.bal)}</dd><dt>बचा हुआ MT</dt><dd>${mt(r.bal)}</dd><dt>पूरी बची बोरियाँ</dt><dd>${nf(r.bags)}</dd><dt>खुला बचा हुआ</dt><dd>${nf(r.loose)} KG</dd></dl></section>`; }).join('')}
      ${dlButtons('stock')}<button class="btn ghost" data-go="master">खाद मास्टर (जोड़ें / बदलें)</button>`;
    }],
    master: ['खाद मास्टर', () => { const ps = P(); return ps.length ? `<button class="btn" data-act="newProduct">+ नई खाद जोड़ें</button><div class="list">${ps.map(p => `<button class="ent" data-product="${esc(p.id)}"><span class="m"><b>${esc(p.name)}</b><span>${esc([p.company, p.kind].filter(Boolean).join(', '))}</span><span>शुरुआती: ${bagText(p.openBags, p.openLooseKg)}</span></span><span class="q">${nf(p.bagKg)} KG<span>प्रति बोरी</span></span></button>`).join('')}</div>` : noProduct(); }],
    report: ['रिपोर्ट', () => {
      const kinds = [['today', 'आज की रिपोर्ट'], ['date', 'तारीख अनुसार'], ['month', 'महीने अनुसार'], ['company', 'कंपनी अनुसार'], ['product', 'खाद अनुसार'], ['inout', 'कुल आवक-बिक्री'], ['search', 'पुरानी एंट्री खोजें']];
      return `<div class="pick">${kinds.map(([k, l]) => `<button data-rep="${k}" class="${ui.rep === k ? 'on' : ''}" ${k === 'search' ? 'style="grid-column:1/-1"' : ''}>${l}</button>`).join('')}</div><div id="rf" class="stack"></div><div id="rb" class="stack"></div>`;
    }, bindReport],
    settings: ['सेटिंग्स', settingsHtml, bindSettings],
    history: ['बदलाव का इतिहास', () => {
      const a = [...D.audit].sort((x, y) => y.at - x.at), act = { 'जोड़ी': 'जोड़ी गई', 'बदली': 'बदली गई', 'हटाई': 'हटाई गई', 'वापस लाई': 'वापस लाई गई' };
      const isDel = r => { const x = (r.kind === 'product' ? D.products : D.entries).find(y => y.id === r.recordId); return x && x.deleted; };
      const line = (k, r) => !r ? '' : k === 'product' ? `${r.name}, ${r.company}, ${nf(r.bagKg)} KG, शुरुआती ${bagText(r.openBags, r.openLooseKg)}` : `${dmy(r.date)}, ${prod(r.productId).name}, ${bagText(r.bags, r.looseKg)} = ${kg(Calc.entryG(r))}`;
      const seen = new Set();
      return a.length ? `<p class="hint">हर जोड़ी, बदली और हटाई गई एंट्री का रिकॉर्ड।</p>` + a.slice(0, ui.limit).map(r => {
        const first = !seen.has(r.recordId); seen.add(r.recordId);
        return `<div class="card"><p class="hint">${Sync.stampOf(r.at)}</p><b>${T[r.kind] || ''}: ${esc(act[r.action] || r.action)}</b>${r.action === 'बदली' || r.action === 'वजन बदला' ? `<p>पहले: ${esc(line(r.kind, r.before))}</p><p>अब: ${esc(line(r.kind, r.after))}</p>` : `<p>${esc(line(r.kind, r.after || r.before))}</p>`}${r.action === 'हटाई' && first && isDel(r) ? `<button class="btn ghost sm" style="margin-top:10px" data-restore="${esc(r.recordId)}" data-kind="${r.kind}">वापस लाएँ</button>` : ''}</div>`;
      }).join('') + (a.length > ui.limit ? '<button class="btn ghost" data-act="more">और दिखाएँ</button>' : '') : '<p class="card empty">अभी कोई बदलाव दर्ज नहीं है।</p>';
    }]
  };
  function bindMain(type) {
    const f = $('form', main); if (!f) return;
    if (ui.lastD && ui.keepD) f.elements.date.value = ui.lastD;
    bindEntry(f, type, null, async (d, g) => {
      ui.keepD = true;
      await changed(); ui.keepD = false;
      const p = prod(d.productId);
      toast(`${T[type]} सेव हुई: ${kg(g)}। ${p.name} का स्टॉक अब ${kg(Calc.stock(p, D.entries).bal)}।`);
      scrollTo(0, 0);
    });
  }
  const sheetNudge = () => !Sync.ready() ? '' : !Sync.cfg ? `<section class="card"><h2>Google Sheet में भी सेव करें</h2><p class="hint" style="margin-bottom:10px">एक बार Google से लॉगिन करें। शीट आपके Drive में अपने आप बन जाएगी।</p><button class="btn ghost" data-act="login">Google से लॉगिन करें</button></section>`
    : Sync.needLogin && Sync.pending ? `<section class="card warn"><h2>${Sync.pending} बदलाव शीट में भेजने बाकी हैं</h2><p class="hint" style="margin-bottom:10px">एंट्री फोन में सुरक्षित हैं।</p><button class="btn" data-act="login">अभी शीट में भेजें</button></section>` : '';

  /* ---------- रिपोर्ट ---------- */
  const stockHead = ['खाद का नाम', 'कंपनी', 'प्रति बोरी KG', 'शुरुआती KG', 'कुल आवक KG', 'कुल बिक्री KG', 'बचा स्टॉक KG', 'बचा स्टॉक MT', 'पूरी बोरियाँ', 'खुला KG'];
  function sumTable(ps, from, to, name, es = D.entries) {
    const rs = ps.map(p => Calc.stock(p, es, from, to)), s = k => rs.reduce((a, r) => a + r[k], 0);
    const head = [...stockHead]; if (from) head[3] = 'पिछला शेष KG';
    const rows = rs.map(r => [r.p.name, r.p.company, r.p.bagKg, r.open / 1000, r.in / 1000, r.out / 1000, r.bal / 1000, r.bal / 1e6, r.bags, r.loose]);
    const tot = ['कुल', '', '', s('open') / 1000, s('in') / 1000, s('out') / 1000, s('bal') / 1000, s('bal') / 1e6, s('bags'), Math.round(s('loose') * 1000) / 1000];
    const join = r => [r[1] ? `${r[0]} (${r[1]})` : r[0], ...r.slice(2)];
    return { name, head, num: [2, 3, 4, 5, 6, 7, 8, 9], widths: [17, 11, 8, 11, 11, 11, 11, 10, 9, 8], rows, total: tot,
      pdf: { head: ['खाद (कंपनी)', ...head.slice(2)], num: [1, 2, 3, 4, 5, 6, 7, 8], widths: [19, 8, 11, 11, 11, 11, 9, 9, 8], rows: rows.map(join), total: join(tot) } };
  }
  const base = (title, sub, tables) => ({ title, sub, tables, org, stamp: Sync.stampOf(Date.now()) });
  const stockReport = () => base('खाद स्टॉक रिपोर्ट', dmy(today()) + ' की स्थिति', [sumTable(P(), '', '', 'स्टॉक')]);
  function entryTable(es, run) {
    let bal = run;
    const t = k => es.filter(e => e.type === k).reduce((a, e) => a + Calc.entryG(e), 0);
    const r = { name: 'एंट्री', head: ['तारीख', 'प्रकार', 'खाद का नाम', 'कंपनी', 'बोरी', 'प्रति बोरी KG', 'खुला KG', 'आवक KG', 'बिक्री KG', 'कुल MT', ...(run != null ? ['चालू शेष KG'] : []), 'विवरण'],
      num: [4, 5, 6, 7, 8, 9, ...(run != null ? [10] : [])], widths: [10, 7, 15, 10, 6, 8, 7, 10, 10, 9, ...(run != null ? [11] : []), 20],
      rows: es.map(e => { const g = Calc.entryG(e), p = prod(e.productId), i = e.type === 'in'; if (run != null) bal += i ? g : -g;
        return [dmy(e.date), T[e.type], p.name, p.company, e.bags, e.bagKg, e.looseKg, i ? g / 1000 : '', i ? '' : g / 1000, g / 1e6, ...(run != null ? [bal / 1000] : []), (i ? [e.ref] : [e.farmer, e.mobile, e.receipt && 'रसीद ' + e.receipt]).filter(Boolean).join(', ')]; }),
      total: es.length ? ['कुल', '', '', '', '', '', '', t('in') / 1000, t('out') / 1000, '', ...(run != null ? [bal / 1000] : []), ''] : null };
    const L = run != null, H = r.head, bags = v => [v[4] ? `${nf(v[4])} बोरी × ${nf(v[5])}` : '', v[6] ? `${nf(v[6])} KG` : ''].filter(Boolean).join(' + ');
    const slim = v => [v[0], v[1], v[3] ? `${v[2]} (${v[3]})` : v[2], v[4] === '' ? '' : bags(v), ...v.slice(7)];
    r.pdf = { head: [H[0], H[1], 'खाद (कंपनी)', 'बोरी और खुला', ...H.slice(7)], num: L ? [4, 5, 6, 7] : [4, 5, 6], widths: [12, 8, 17, 16, 11, 11, 9, ...(L ? [12] : []), 18], rows: r.rows.map(slim), total: r.total && slim(r.total) };
    return r;
  }
  const lastDay = m => iso(new Date(+m.slice(0, 4), +m.slice(5), 0));
  const search = () => {
    const w = ui.q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return E().filter(e => !ui.qt || e.type === ui.qt).filter(e => { const p = prod(e.productId); const h = [p.name, p.company, p.kind, dmy(e.date), dmy(e.date).replace(/-/g, '/'), e.ref, e.farmer, e.mobile, e.receipt, T[e.type]].join(' ').toLowerCase(); return w.every(x => h.includes(x)); }).sort(byNew);
  };
  function buildReport() {
    const k = ui.rep; let from = ui.from, to = ui.to, ps = P(), title, sub;
    if (k === 'today') { from = to = today(); title = 'आज की रिपोर्ट'; }
    if (k === 'date') title = 'तारीख अनुसार रिपोर्ट';
    if (k === 'month') { from = ui.month + '-01'; to = lastDay(ui.month); title = 'मासिक रिपोर्ट'; }
    if (k === 'company') { title = 'कंपनी अनुसार रिपोर्ट'; if (ui.company) ps = ps.filter(p => p.company === ui.company); }
    if (k === 'product') { title = 'खाद अनुसार रिपोर्ट'; if (ui.product) ps = ps.filter(p => p.id === ui.product); }
    if (k === 'inout') title = 'कुल आवक और बिक्री रिपोर्ट';
    sub = k === 'month' ? `${MONTHS[+ui.month.slice(5) - 1]} ${ui.month.slice(0, 4)}` : from && from === to ? dmy(from) : from || to ? `${from ? dmy(from) : 'शुरू'} से ${to ? dmy(to) : 'आज'} तक` : 'शुरू से आज तक';
    if (k === 'company') sub += `, ${ui.company || 'सभी कंपनियाँ'}`;
    if (k === 'product') sub += `, ${ui.product && ps[0] ? plabel(ps[0]) : 'सभी खाद'}`;
    const ids = new Set(ps.map(p => p.id));
    const es = E().filter(e => ids.has(e.productId) && (!from || e.date >= from) && (!to || e.date <= to)).sort(byOld);
    const tables = [sumTable(ps, from, to, 'खाद के अनुसार हिसाब')];
    const group = (name, first, key) => { const m = new Map(); es.forEach(e => { const g = key(e), r = m.get(g) || [0, 0]; r[e.type === 'in' ? 0 : 1] += Calc.entryG(e); m.set(g, r); });
      const v = [...m.values()], s = i => v.reduce((a, r) => a + r[i], 0);
      return { name, head: [first, 'आवक KG', 'आवक MT', 'बिक्री KG', 'बिक्री MT'], num: [1, 2, 3, 4], widths: [20, 14, 14, 14, 14], rows: [...m].map(([g, r]) => [g, r[0] / 1000, r[0] / 1e6, r[1] / 1000, r[1] / 1e6]), total: v.length ? ['कुल', s(0) / 1000, s(0) / 1e6, s(1) / 1000, s(1) / 1e6] : null }; };
    if (k === 'company') tables.unshift(group('कंपनी के अनुसार आवक-बिक्री', 'कंपनी', e => prod(e.productId).company));
    if (k === 'inout' || k === 'month') tables.push(group('दिन के अनुसार आवक-बिक्री', 'तारीख', e => dmy(e.date)));
    const one = k === 'product' && ui.product && ps[0];
    tables.push(entryTable(es, one ? Calc.stock(one, D.entries, from, to).open : null));
    return { ...base(title, sub, tables), es };
  }
  const table = t => `<div class="tw"><table><thead><tr>${t.head.map((h, i) => `<th class="${t.num.includes(i) ? 'n' : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map((v, i) => `<td class="${t.num.includes(i) ? 'n' : ''}">${typeof v === 'number' ? nf(v, 6) : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody>${t.total ? `<tfoot><tr>${t.total.map((v, i) => `<td class="${t.num.includes(i) ? 'n' : ''}">${typeof v === 'number' ? nf(v, 6) : esc(v)}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;
  const dlButtons = w => `<div class="two"><button class="btn sm" data-dl="pdf" data-what="${w}">PDF डाउनलोड</button><button class="btn sm" data-dl="xlsx" data-what="${w}">Excel डाउनलोड</button></div>`;
  function bindReport() {
    if (!ui.month) ui.month = today().slice(0, 7);
    if (ui.rep === 'date' && !ui.from && !ui.to) ui.from = ui.to = today();
    const rf = $('#rf'), k = ui.rep, ps = P();
    const range = `<div class="two">${field('कब से', `<input type="date" data-u="from" max="${today()}" value="${ui.from}">`)}${field('कब तक', `<input type="date" data-u="to" max="${today()}" value="${ui.to}">`)}</div>`;
    const months = () => { const s = new Set([today().slice(0, 7), ui.month, ...E().map(e => e.date.slice(0, 7))]); return [...s].sort().reverse().map(m => `<option value="${m}" ${m === ui.month ? 'selected' : ''}>${MONTHS[+m.slice(5) - 1]} ${m.slice(0, 4)}</option>`).join(''); };
    rf.innerHTML = { today: '', date: range, inout: range,
      month: field('महीना', `<select data-u="month">${months()}</select>`),
      company: field('कंपनी', `<select data-u="company"><option value="">सभी कंपनियाँ</option>${[...new Set(ps.map(p => p.company))].map(c => `<option ${c === ui.company ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`) + range,
      product: field('खाद', `<select data-u="product"><option value="">सभी खाद</option>${ps.map(p => `<option value="${esc(p.id)}" ${p.id === ui.product ? 'selected' : ''}>${esc(plabel(p))}</option>`).join('')}</select>`) + range,
      search: field('नाम, किसान, मोबाइल, रसीद, चालान या तारीख लिखें', `<input type="search" data-u="q" value="${esc(ui.q)}" placeholder="जैसे: रामलाल या 25-12-2026">`) + `<div class="seg">${[['', 'सभी'], ['in', 'आवक'], ['out', 'बिक्री']].map(([v, l]) => `<button data-qt="${v}" class="${ui.qt === v ? 'on' : ''}">${l}</button>`).join('')}</div>` }[k];
    picks(rf);
    rf.oninput = e => { const u = e.target.dataset.u; if (!u) return; ui[u] = e.target.value; ui.limit = 50; repBody(); };
    repBody();
  }
  function repBody() {
    const rb = $('#rb'); if (!rb) return;
    if (ui.rep === 'search') {
      const r = search();
      rb.innerHTML = `<p class="hint">${r.length} एंट्री मिली। बदलने या हटाने के लिए एंट्री दबाएँ।</p><div class="list">${r.slice(0, ui.limit).map(entCard).join('')}</div>${r.length > ui.limit ? '<button class="btn ghost" data-act="moreR">और दिखाएँ</button>' : ''}`;
      return;
    }
    if (ui.rep !== 'today' && ui.rep !== 'month' && ui.from && ui.to && ui.from > ui.to) { rb.innerHTML = '<p class="msg">“कब से” की तारीख “कब तक” से पहले की होनी चाहिए।</p>'; return; }
    if (!P().length) { rb.innerHTML = noProduct(); return; }
    const r = buildReport(), t = k => r.es.filter(e => e.type === k).reduce((a, e) => a + Calc.entryG(e), 0);
    rb.innerHTML = `<div><h2 style="font-size:20px">${esc(r.title)}</h2><p class="hint">${esc(r.sub)}</p></div>
      <div class="two"><div class="card stat"><span>कुल आवक</span><b style="font-size:21px">${kg(t('in'))}</b><span>${mt(t('in'))}</span></div><div class="card stat"><span>कुल बिक्री</span><b style="font-size:21px">${kg(t('out'))}</b><span>${mt(t('out'))}</span></div></div>
      ${dlButtons('report')}
      ${r.tables.slice(0, -1).filter(x => x.rows.length).map(x => `<h3 class="sec">${x.name}</h3>${table(x)}`).join('')}
      <h3 class="sec">एंट्री (${r.es.length})</h3><div class="list">${r.es.length ? [...r.es].reverse().slice(0, ui.limit).map(entCard).join('') : '<p class="hint">इस अवधि में कोई एंट्री नहीं।</p>'}</div>${r.es.length > ui.limit ? '<button class="btn ghost" data-act="moreR">और दिखाएँ</button>' : ''}`;
  }
  async function doDownload(b) {
    const old = b.textContent; b.disabled = true; b.textContent = 'बन रहा है…';
    try {
      const rep = b.dataset.what === 'stock' ? stockReport() : buildReport();
      const name = `PACS_${b.dataset.what === 'stock' ? 'stock' : ui.rep}_${today()}`;
      if (b.dataset.dl === 'pdf') Export.download(await Export.pdf(rep), name + '.pdf'); else Export.download(Export.xlsx(rep), name + '.xlsx');
      toast('फाइल फोन के Downloads में सेव हुई।');
    } catch (e) { console.error(e); toast('फाइल नहीं बन पाई: ' + e.message); }
    b.disabled = false; b.textContent = old;
  }

  /* ---------- सेटिंग्स ---------- */
  function settingsHtml() {
    const c = Sync.cfg;
    return `${installEvt ? '<button class="btn" data-act="install">ऐप को Home Screen पर इंस्टॉल करें</button>' : ''}
    <section class="card"><h2>Google Sheet (Google Drive)</h2>${c ? `<div class="stack"><p class="ok">${c.title ? esc(c.title) : 'शीट जुड़ी हुई है'}</p>${c.email ? `<p class="hint">खाता: ${esc(c.email)}</p>` : ''}<p class="hint" id="ss"></p>
      <button class="btn" data-act="login" id="relog" hidden>Google से लॉगिन करके भेजें</button><button class="btn" data-act="newSheet" id="nosheet" hidden>नई शीट बनाएँ और पूरा डेटा भेजें</button>
      ${c.sheet ? `<a class="btn" target="_blank" rel="noopener" href="${esc(c.sheet)}">Google Sheet खोलें</a>` : ''}<button class="btn ghost" data-act="syncNow">अभी सिंक करें</button><button class="btn ghost sm" data-act="resend">पूरा डेटा दोबारा भेजें</button><button class="btn redg sm" data-act="unlink">Google से लॉगआउट (डेटा रहेगा)</button>
      <p class="hint">एंट्री ऐप में ही बदलें, शीट अपने आप बदलेगी। शीट में हाथ से किया बदलाव ऐप में नहीं आता।</p></div>`
      : Sync.ready() ? `<div class="stack"><p class="hint">एक बार लॉगिन करें। ऐप आपके Google Drive में शीट खुद बनाएगा और हर एंट्री उसमें सेव करेगा। फोन बदलने पर इसी खाते से लॉगिन करते ही सारा डेटा वापस आ जाएगा।</p><p class="hint">ऐप केवल अपनी बनाई शीट देख सकता है, आपके Drive की दूसरी फाइलें नहीं।</p><p class="hint" id="ss"></p><button class="btn" data-act="login">Google से लॉगिन करें</button></div>`
      : '<p class="hint">Google लॉगिन अभी चालू नहीं हुआ है। तब तक नीचे से बैकअप फाइल लेते रहें।</p>'}</section>
    <section class="card"><h2>बैकअप और Restore</h2><div class="stack"><p class="hint">${lastBackup ? 'पिछला बैकअप: ' + Sync.stampOf(lastBackup) : 'अभी तक कोई बैकअप फाइल नहीं बनी।'}</p><button class="btn" data-act="backup">बैकअप फाइल (JSON) डाउनलोड करें</button><button class="btn ghost" data-act="exportAll">पूरा डेटा Excel में निकालें</button>
      ${field('बैकअप फाइल से डेटा वापस लाएँ', '<input type="file" id="rfile" accept=".json,application/json">')}</div></section>
    <section class="card"><h2>संस्था का नाम</h2><form id="of">${field('रिपोर्ट के ऊपर यही नाम छपेगा', `<input name="org" maxlength="100" value="${esc(org)}" placeholder="प्राथमिक कृषि साख सहकारी संस्था, …">`)}<button class="btn sm" type="submit">नाम सेव करें</button></form></section>
    <section class="card"><h2>रिकॉर्ड</h2><div class="stack"><button class="btn ghost" data-go="history">बदलाव का इतिहास (${D.audit.length})</button><button class="btn ghost" data-go="master">खाद मास्टर</button></div><p class="hint" id="sto" style="margin-top:12px"></p><p class="hint"><a href="privacy.html">गोपनीयता नीति</a></p></section>`;
  }
  function syncLine() {
    const s = $('#ss'), c = Sync.cfg; if (!s) return;
    s.className = Sync.error ? 'msg' : 'hint'; const rl = $('#relog'), ns = $('#nosheet'); if (rl) rl.hidden = !Sync.needLogin; if (ns) ns.hidden = !Sync.noSheet;
    if (!c) { s.hidden = !Sync.busy && !Sync.error; s.textContent = Sync.busy ? 'शीट बन रही है…' : Sync.error; return; }
    s.textContent = Sync.busy ? 'सिंक हो रहा है…' : Sync.error ? Sync.error : Sync.needLogin ? (Sync.pending ? `${Sync.pending} बदलाव भेजने बाकी हैं। भेजने के लिए लॉगिन करें।` : 'सब कुछ शीट में पहुँच चुका है।') : `पिछला सिंक: ${c.last ? Sync.stampOf(c.last) : '—'}. ${Sync.pending ? Sync.pending + ' बदलाव भेजने बाकी हैं।' : 'सब कुछ शीट में पहुँच चुका है।'}`;
  }
  function bindSettings() {
    syncLine();
    if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(v => { const s = $('#sto'); if (s) s.textContent = v ? 'फोन स्टोरेज: सुरक्षित। ब्राउज़र अपने आप यह डेटा नहीं मिटाएगा।' : 'ऐप को Home Screen पर इंस्टॉल करें, इससे डेटा ज़्यादा सुरक्षित रहता है। Chrome का “Site data” साफ न करें।'; });
    $('#of').onsubmit = async e => { e.preventDefault(); org = e.target.elements.org.value.trim(); await DB.setMeta('org', org); head(); toast('नाम सेव हुआ।'); };
    $('#rfile').onchange = async e => {
      const file = e.target.files[0]; if (!file) return; e.target.value = '';
      let d; try { d = JSON.parse(await file.text()); if (d.app !== 'pacs-fertilizer' || !Array.isArray(d.products) || !Array.isArray(d.entries)) throw 0; } catch (x) { return toast('यह PACS Fertilizer की बैकअप फाइल नहीं है।'); }
      const n = a => a.filter(x => !x.deleted).length;
      dlg.innerHTML = `<h2>बैकअप वापस लाएँ</h2><dl><dt>बैकअप की तारीख</dt><dd>${d.exportedAt ? Sync.stampOf(d.exportedAt) : '—'}</dd><dt>खाद</dt><dd>${n(d.products)}</dd><dt>आवक और बिक्री एंट्री</dt><dd>${n(d.entries)}</dd><dt>फोन में अभी एंट्री</dt><dd>${E().length}</dd></dl><div class="stack" style="margin-top:16px"><button class="btn" data-m="merge">फोन के डेटा में मिलाएँ</button><button class="btn redg" data-m="replace">फोन का डेटा बैकअप जैसा करें</button><button class="btn ghost" data-m="">रहने दें</button><p class="msg" role="alert" hidden></p></div>`;
      dlg.onclick = async ev => {
        const b = ev.target.closest('[data-m]'); if (!b) return;
        if (!b.dataset.m) return dlg.close();
        if (b.dataset.m === 'replace' && !await confirmBox('पक्का करें', 'बैकअप के बाद की सभी एंट्री हट जाएँगी (इतिहास से वापस लाई जा सकेंगी)।\nपहले अभी के डेटा की बैकअप फाइल भी अपने आप डाउनलोड होगी।', 'हाँ, बैकअप जैसा करें', 1)) return;
        try {
          if (b.dataset.m === 'replace') await backup(true);
          await DB.importData(d, b.dataset.m, true);
          if (d.org && !org) { org = String(d.org); await DB.setMeta('org', org); }
          dlg.close(); await changed('बैकअप का डेटा वापस आ गया।');
        } catch (x) { const m = $('.msg', dlg); m.textContent = fail(x); m.hidden = false; }
      };
      dlg.showModal();
    };
  }
  async function backup(auto) {
    const a = await DB.all(), s = l => l.map(DB.strip);
    Export.download(new Blob([JSON.stringify({ app: 'pacs-fertilizer', version: 1, exportedAt: Date.now(), org, products: s(a.products), entries: s(a.entries), audit: s(a.audit) }, null, 1)], { type: 'application/json' }), `PACS_backup_${today()}${auto ? '_restore_se_pehle' : ''}.json`);
    lastBackup = Date.now(); await DB.setMeta('lastBackup', lastBackup);
  }

  const acts = {
    newProduct: () => editProduct(),
    more: () => { ui.limit += 50; render(true); }, moreR: () => { ui.limit += 50; repBody(); },
    backup: async () => { await backup(); render(true); toast('बैकअप फाइल Downloads में सेव हुई।'); },
    exportAll: () => { const p = P(); Export.download(Export.xlsx(base('पूरा डेटा', 'शुरू से ' + dmy(today()) + ' तक', [sumTable(p, '', '', 'स्टॉक'), entryTable(E().sort(byOld))])), `PACS_poora_data_${today()}.xlsx`); toast('Excel फाइल Downloads में सेव हुई।'); },
    install: async () => { const e = installEvt; installEvt = null; await e.prompt(); render(true); },
    syncNow: () => { if (navigator.onLine && Sync.needLogin) return acts.login(); if (!navigator.onLine) toast('इंटरनेट नहीं है। आते ही अपने आप सिंक होगा।'); Sync.run(true); },
    resend: async () => { await DB.markAllDirty(); if (Sync.needLogin) return acts.login(); Sync.run(); },
    unlink: async () => { if (await confirmBox('लॉगआउट करें?', 'फोन और Google Sheet दोनों का डेटा रहेगा। नई एंट्री शीट में जाना बंद हो जाएगी।', 'हाँ, लॉगआउट करें', 1)) { await Sync.disconnect(); render(true); } },
    login: () => {
      if (navigator.onLine === false) return toast('लॉगिन के लिए इंटरनेट चाहिए। एंट्री फोन में सुरक्षित हैं।');
      const f = $('form.ef', main); if (f && (f.elements.bags.value || f.elements.looseKg.value)) return toast('पहले यह एंट्री सेव करें, फिर भेजें।');
      Sync.login();
    },
    newSheet: async () => { if (await confirmBox('नई शीट बनाएँ?', 'आपके Drive में नई शीट बनेगी और फोन का पूरा डेटा उसमें जाएगा।', 'हाँ, नई शीट बनाएँ')) { if (await Sync.connect(org, true)) toast('नई शीट बन गई।'); render(true); } }
  };

  /* ---------- ढाँचा ---------- */
  function head() {
    const sub = ['master', 'settings', 'history'].includes(route);
    $('#title').textContent = pages[route][0]; $('#org').textContent = org || 'PACS Fertilizer Stock Manager';
    $('#back').hidden = !sub; $('#gear').hidden = route === 'settings';
    $$('.tabs a').forEach(a => { const on = a.hash === '#' + route; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
    chip();
  }
  function chip() {
    const c = $('#sync'), off = navigator.onLine === false;
    c.hidden = !Sync.cfg && !off;
    const wait = !!Sync.cfg && Sync.needLogin && Sync.pending > 0 && !off;
    c.classList.toggle('bad', !!Sync.cfg && !!Sync.error || wait);
    if (wait) { c.dataset.act = 'login'; delete c.dataset.go; } else { c.dataset.go = 'settings'; delete c.dataset.act; }
    c.textContent = !Sync.cfg ? 'ऑफलाइन' : Sync.busy ? 'शीट में जा रहा है…' : off ? (Sync.pending ? `ऑफलाइन, ${Sync.pending} बाकी` : 'ऑफलाइन') : Sync.error ? 'सिंक रुका है' : wait ? `${Sync.pending} बाकी, भेजें` : Sync.pending ? `${Sync.pending} बाकी` : '✓ शीट में पहुँचा';
    const nd = $('#nudge'); if (nd) nd.innerHTML = sheetNudge();
    syncLine();
  }
  function render(keep) {
    const r = location.hash.slice(1); route = pages[r] ? r : 'dash';
    const y = scrollY; head();
    main.innerHTML = pages[route][1](); if (pages[route][2]) pages[route][2]();
    scrollTo(0, keep ? y : 0);
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-go],[data-act],[data-edit],[data-product],[data-view],[data-rep],[data-qt],[data-dl],[data-restore]'); if (!b) return;
    const d = b.dataset;
    if (d.go) location.hash = d.go;
    else if (d.act) acts[d.act]();
    else if (d.edit) editEntry(d.edit);
    else if (d.product) editProduct(d.product);
    else if (d.view) { ui.stockView = d.view; render(true); }
    else if (d.rep) { ui.rep = d.rep; ui.limit = 50; if (d.rep !== 'date') ui.from = ui.to = ''; render(true); }
    else if (d.qt != null) { ui.qt = d.qt; bindReport(); }
    else if (d.dl) doDownload(b);
    else if (d.restore) { try { await (d.kind === 'product' ? DB.setProductDeleted : DB.setEntryDeleted)(d.restore, false); await changed('वापस आ गई। स्टॉक दोबारा जोड़ लिया गया।'); } catch (x) { confirmBox('वापस नहीं आ सकी', fail(x), 'ठीक है'); } }
  });
  $('#back').onclick = () => history.length > 1 ? history.back() : (location.hash = 'dash');
  dlg.addEventListener('close', () => { dlg.innerHTML = ''; dlg.onclick = null; });
  addEventListener('hashchange', () => { if (dlg.open) dlg.close(); if (ask.open) ask.close('0'); ui.limit = 50; render(); });
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (route === 'settings') render(true); });
  addEventListener('online', () => { chip(); Sync.run(); }); addEventListener('offline', chip);
  let day = today();
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (day !== today()) { day = today(); if (!dlg.open) render(true); } Sync.run(); });

  window.App = { today, stockSheet: all => {
    const ps = Calc.live(all.products).sort((a, b) => a.name.localeCompare(b.name, 'hi'));
    const t = sumTable(ps, '', '', '', all.entries);
    return [[...t.head, 'अपडेट'], ...[...t.rows, t.total].map((r, i) => [...r, i ? '' : Sync.stampOf(Date.now())])];
  } };
  (async () => {
    try {
      const back = await Sync.takeReturn();
      await load(); org = await DB.getMeta('org') || ''; lastBackup = await DB.getMeta('lastBackup') || 0;
      Sync.onchange = chip; Sync.ondata = async () => { await load(); softRefresh(); };
      render(); await Sync.init(); render(true);
      let idle = true; addEventListener('pointerdown', () => { idle = false; }, { once: true });
      if (back && back.ok) {
        const first = !Sync.cfg; if (first && !back.silent) { location.hash = 'settings'; render(); }
        Sync.connect(org).then(async ok => { await load(); if (!dlg.open && !$('form.ef', main)) render(true); if (!back.silent) toast(ok ? (first ? 'लॉगिन हो गया। डेटा अब Google Sheet में सेव होगा।' : 'सारा डेटा शीट में पहुँच गया।') : Sync.error || 'शीट में सेव नहीं हो पाया।'); });
      } else {
        if (back && !back.silent) toast(back.error);
        await Sync.run(true); Sync.trySilent(() => idle && !dlg.open && route === 'dash');
      }
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    } catch (e) { console.error(e); main.innerHTML = `<p class="msg">फोन का डेटाबेस नहीं खुला: ${esc(e && e.message)}. Chrome में Incognito बंद करके दोबारा खोलें।</p>`; }
  })();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
})();

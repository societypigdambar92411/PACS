/* स्टॉक कैलकुलेशन — सब गणना ग्राम (पूर्णांक) में, ताकि दशमलव की गलती न हो */
(function (root) {
  const g = kg => Math.round(Number(kg || 0) * 1000);
  const entryG = e => e.bags * g(e.bagKg) + g(e.looseKg);
  const openG = p => p.openBags * g(p.openBagKg || p.bagKg) + g(p.openLooseKg);
  const live = a => a.filter(x => !x.deleted);

  // दिन के अंत का शेष: [{date, bal}] — एक ही दिन में आवक पहले, बिक्री बाद में मानी जाती है
  function days(p, entries) {
    const m = {};
    live(entries).forEach(e => {
      if (e.productId !== p.id) return;
      m[e.date] = (m[e.date] || 0) + (e.type === 'in' ? 1 : -1) * entryG(e);
    });
    let bal = openG(p);
    return Object.keys(m).sort().map(date => ({ date, bal: bal += m[date] }));
  }
  // स्टॉक कभी भी शून्य से नीचे गया? तो पहली ऐसी तारीख लौटाओ
  function firstShort(p, entries) {
    return days(p, entries).find(d => d.bal < 0) || null;
  }
  // किसी तारीख पर अधिकतम कितना बेचा जा सकता है (आगे की तारीखों का स्टॉक भी सुरक्षित रहे)
  function maxSell(p, entries, date) {
    const ds = days(p, entries);
    let at = openG(p);
    ds.forEach(d => { if (d.date <= date) at = d.bal; });
    return Math.max(0, Math.min(at, ...ds.filter(d => d.date >= date).map(d => d.bal)));
  }
  function split(gm, bagKg) {
    const b = g(bagKg), bags = b > 0 ? Math.floor(gm / b) : 0;
    return { bags, loose: (gm - bags * b) / 1000 };
  }
  // from..to अवधि का हिसाब; from से पहले का सब "पिछला शेष" में
  function stock(p, entries, from, to) {
    const r = { p, open: openG(p), in: 0, out: 0 };
    live(entries).forEach(e => {
      if (e.productId !== p.id || (to && e.date > to)) return;
      const q = entryG(e);
      if (from && e.date < from) r.open += e.type === 'in' ? q : -q;
      else r[e.type] += q;
    });
    r.bal = r.open + r.in - r.out;
    const s = split(r.bal, p.bagKg);
    r.bags = s.bags; r.loose = s.loose;
    r.low = r.bal <= (p.lowBags || 0) * g(p.bagKg);
    return r;
  }
  root.Calc = { g, entryG, openG, live, days, firstShort, maxSell, split, stock };
  if (typeof module !== 'undefined') module.exports = root.Calc;
})(typeof window !== 'undefined' ? window : globalThis);

/* PDF और Excel — बिना किसी बाहरी लाइब्रेरी, पूरी तरह ऑफलाइन
   रिपोर्ट = {title, org, sub, tables:[{name, head[], rows[][], total?[], align?[], widths[]}]} */
(function () {
  const enc = new TextEncoder();
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  /* ---------- ZIP (store) ---------- */
  const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) {
    const parts = [], cen = []; let off = 0;
    for (const [name, txt] of files) {
      const n = enc.encode(name), d = enc.encode(txt), c = crc(d);
      const h = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x800, 2], [12, 0x5821, 2], [14, c, 4], [18, d.length, 4], [22, d.length, 4], [26, n.length, 2]]
        .forEach(([o, v, s]) => s === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
      const e = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x800, 2], [14, 0x5821, 2], [16, c, 4], [20, d.length, 4], [24, d.length, 4], [28, n.length, 2], [42, off, 4]]
        .forEach(([o, v, s]) => s === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true));
      parts.push(h.buffer, n, d); cen.push(e.buffer, n); off += 30 + n.length + d.length;
    }
    const cl = cen.reduce((a, x) => a + x.byteLength, 0), z = new DataView(new ArrayBuffer(22));
    z.setUint32(0, 0x06054b50, true); z.setUint16(8, files.length, true); z.setUint16(10, files.length, true); z.setUint32(12, cl, true); z.setUint32(16, off, true);
    return new Blob([...parts, ...cen, z.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  /* ---------- XLSX ---------- */
  const x = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const col = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26);
  function sheetXml(t, rep) {
    const rows = []; let r = 0;
    const add = (cells, st) => { r++; rows.push(`<row r="${r}">` + cells.map((v, i) => v === '' || v == null ? (st === 2 || st === 3 ? `<c r="${col(i)}${r}" s="${st}"/>` : '')
      : typeof v === 'number' ? `<c r="${col(i)}${r}" s="${st === 3 ? 3 : 4}"><v>${v}</v></c>`
      : `<c r="${col(i)}${r}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`).join('') + '</row>'); };
    if (rep.org) add([rep.org], 1);
    add([rep.title + (rep.tables.length > 1 ? ' — ' + t.name : '')], 1); add([rep.sub], 0); add([], 0);
    add(t.head, 2); const hr = r;
    t.rows.forEach(c => add(c, 0));
    if (t.total) add(t.total, 3);
    const last = col(t.head.length - 1);
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${hr}" topLeftCell="A${hr + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${t.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(11, w * 1.5)}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData>${t.rows.length ? `<autoFilter ref="A${hr}:${last}${hr + t.rows.length}"/>` : ''}<pageSetup paperSize="9" orientation="landscape"/></worksheet>`;
  }
  function xlsx(rep) {
    const n = rep.tables.length, names = rep.tables.map(t => t.name.replace(/[\\/?*[\]:]/g, '-').slice(0, 31));
    const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006/';
    const M = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    return zip([
      ['[Content_Types].xml', `${H}<Types xmlns="${P}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${M}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${M}styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${M}worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `${H}<Relationships xmlns="${P}relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${H}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${names.map((s, i) => `<sheet name="${x(s)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${H}<Relationships xmlns="${P}relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `${H}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF0B5D34"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B5D34"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3F1E7"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf fontId="2" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf fontId="3" fillId="3" applyFont="1" applyFill="1"/><xf/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ...rep.tables.map((t, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(t, rep)])
    ]);
  }
  /* ---------- PDF: हिंदी के अक्षर सही जुड़ें, इसलिए पेज canvas पर बनते हैं ---------- */
  const W = 1240, Hh = 1754, PAD = 44; // A4 खड़ा पेज, 150 DPI
  async function pdf(rep) {
    await Promise.all(['400', '600', '700'].map(w => document.fonts.load(`${w} 20px Mukta`, 'खाद A1')));
    const pages = []; let cv, c, y;
    const font = (s, w = 400) => { c.font = `${w} ${s}px Mukta, "Noto Sans Devanagari", sans-serif`; };
    const fin = async () => { if (cv) pages.push(new Uint8Array(await (await new Promise(ok => cv.toBlob(ok, 'image/jpeg', .8))).arrayBuffer())); };
    const page = async () => {
      await fin();
      cv = document.createElement('canvas'); cv.width = W; cv.height = Hh; c = cv.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, W, Hh); c.textBaseline = 'middle'; y = PAD;
      c.fillStyle = '#5b6b60'; font(17); c.textAlign = 'right';
      c.fillText('पेज ' + (pages.length + 1), W - PAD, Hh - 34); c.textAlign = 'left';
      c.fillText('PACS Fertilizer Stock Manager  •  ' + rep.stamp, PAD, Hh - 34);
    };
    const wrap = (s, w) => {
      const out = []; let line = '';
      const push = word => { // बहुत लंबा शब्द हो तो अक्षर-समूह से तोड़ो
        if (c.measureText(word).width <= w) { line = word; return; }
        line = '';
        const seg = Intl.Segmenter ? [...new Intl.Segmenter('hi').segment(word)].map(q => q.segment) : [...word];
        for (const ch of seg) { if (line && c.measureText(line + ch).width > w) { out.push(line); line = ''; } line += ch; }
      };
      for (const word of String(s).split(/\s+/)) {
        if (!line) push(word);
        else if (c.measureText(line + ' ' + word).width <= w) line += ' ' + word;
        else { out.push(line); push(word); }
      }
      out.push(line); return out;
    };
    const num = v => typeof v === 'number' ? v.toLocaleString('en-IN', { maximumFractionDigits: 3 }) : v == null ? '' : v;
    await page();
    if (rep.org) { font(24, 600); c.fillStyle = '#33443a'; c.fillText(rep.org, PAD, y + 12); y += 40; }
    font(36, 700); c.fillStyle = '#0b5d34'; c.fillText(rep.title, PAD, y + 18); y += 48;
    font(21); c.fillStyle = '#33443a'; c.fillText(rep.sub, PAD, y + 12); y += 44;
    for (const full of rep.tables) {
      const t = { ...full, ...full.pdf }; // खड़े पेज के लिए कम कॉलम
      const tw = t.widths.reduce((a, b) => a + b, 0), ws = t.widths.map(w => w / tw * (W - 2 * PAD));
      const row = async (cells, kind, head) => {
        font(19, kind ? 600 : 400);
        const ls = cells.map((v, i) => wrap(num(v), ws[i] - 18)), h = Math.max(...ls.map(l => l.length)) * 25 + 14;
        if (y + h > Hh - 62) { await page(); if (kind !== 1) { await row(head, 1); } font(19, kind ? 600 : 400); }
        if (kind) { c.fillStyle = kind === 1 ? '#0b5d34' : '#e3f1e7'; c.fillRect(PAD, y, W - 2 * PAD, h); }
        let X = PAD;
        ls.forEach((l, i) => {
          c.fillStyle = kind === 1 ? '#fff' : '#16241b';
          const right = t.num.includes(i); c.textAlign = right ? 'right' : 'left';
          l.forEach((s, j) => c.fillText(s, right ? X + ws[i] - 9 : X + 9, y + 21 + j * 25));
          X += ws[i];
        });
        c.textAlign = 'left'; c.strokeStyle = '#c9d8cd'; c.beginPath(); c.moveTo(PAD, y + h + .5); c.lineTo(W - PAD, y + h + .5); c.stroke();
        y += h;
      };
      if (y > Hh - 220) await page();
      font(25, 700); c.fillStyle = '#16241b'; c.fillText(t.name, PAD, y + 16); y += 40;
      await row(t.head, 1);
      for (const r of t.rows) await row(r, 0, t.head);
      if (!t.rows.length) { font(19); c.fillStyle = '#5b6b60'; c.fillText('इस अवधि में कोई एंट्री नहीं।', PAD + 9, y + 24); y += 46; }
      if (t.total) await row(t.total, 2, t.head);
      y += 34;
    }
    await fin();
    // PDF फाइल
    const out = [], xref = []; let len = 0;
    const w = d => { const b = typeof d === 'string' ? enc.encode(d) : d; out.push(b); len += b.length; };
    const obj = (n, ...d) => { xref[n] = len; w(n + ' 0 obj\n'); d.forEach(w); w('\nendobj\n'); };
    w('%PDF-1.4\n');
    obj(1, '<</Type/Catalog/Pages 2 0 R>>');
    obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => 3 + i * 3 + ' 0 R').join(' ')}]>>`);
    pages.forEach((j, i) => {
      const n = 3 + i * 3, s = 'q 595.28 0 0 841.89 0 0 cm /I Do Q';
      obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Contents ${n + 1} 0 R/Resources<</XObject<</I ${n + 2} 0 R>>>>>>`);
      obj(n + 1, `<</Length ${s.length}>>stream\n${s}\nendstream`);
      obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${W}/Height ${Hh}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>stream\n`, j, '\nendstream');
    });
    const at = len;
    w(`xref\n0 ${xref.length}\n0000000000 65535 f \n` + xref.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer<</Size ${xref.length}/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`);
    return new Blob(out, { type: 'application/pdf' });
  }
  window.Export = { xlsx, pdf, download };
})();

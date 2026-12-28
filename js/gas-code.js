/* यह कोड ऐप की सेटिंग्स से कॉपी होकर Google Sheet के Apps Script में जाता है (__KEY__ की जगह फोन की गुप्त कुंजी) */
window.GAS_CODE = String.raw`/**
 * PACS Fertilizer Stock Manager — Google Sheet कनेक्शन
 * इस पूरे कोड को Apps Script में पेस्ट करके Deploy > New deployment > Web app करें।
 * Execute as: Me    Who has access: Anyone
 * नीचे की KEY किसी को न दें। इसी से केवल आपका फोन इस शीट में लिख पाता है।
 */
var KEY = '__KEY__';

var BASE = [['स्थिति', 'status', 's'], ['बनी', 'createdAt', 'n'], ['बदली', 'updatedAt', 'n']];
var ENTRY = [['तारीख', 'date', 's'], ['खाद का नाम', 'name', 's'], ['कंपनी', 'company', 's'], ['बोरियाँ', 'bags', 'n'],
  ['प्रति बोरी KG', 'bagKg', 'n'], ['खुला KG', 'looseKg', 'n'], ['कुल KG', 'totalKg', 'n'], ['कुल MT', 'totalMt', 'n']];
var TABS = {
  products: { name: 'खाद मास्टर', cols: [['खाद का नाम', 'name', 's'], ['कंपनी', 'company', 's'], ['प्रकार', 'kind', 's'], ['प्रति बोरी KG', 'bagKg', 'n'],
    ['शुरुआती बोरियाँ', 'openBags', 'n'], ['शुरुआती बोरी वजन KG', 'openBagKg', 'n'], ['शुरुआती खुला KG', 'openLooseKg', 'n'], ['कम स्टॉक सीमा (बोरी)', 'lowBags', 'n']]
    .concat(BASE, [['ID', 'id', 's']]) },
  in: { name: 'आवक', cols: ENTRY.concat([['सप्लायर / चालान', 'ref', 's']], BASE, [['खाद ID', 'productId', 's'], ['ID', 'id', 's']]) },
  out: { name: 'बिक्री', cols: ENTRY.concat([['किसान', 'farmer', 's'], ['मोबाइल', 'mobile', 's'], ['रसीद नंबर', 'receipt', 's']], BASE, [['खाद ID', 'productId', 's'], ['ID', 'id', 's']]) },
  audit: { name: 'इतिहास', cols: [['समय', 'when', 's'], ['काम', 'action', 's'], ['किसमें', 'kind', 's'], ['पहले', 'before', 's'], ['बाद में', 'after', 's'],
    ['at', 'at', 'n'], ['रिकॉर्ड ID', 'recordId', 's'], ['ID', 'id', 's']] }
};
var STOCK = 'स्टॉक रिपोर्ट';

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doGet() { return out_({ ok: true, app: 'pacs-fertilizer', msg: 'कनेक्शन चालू है। यह लिंक ऐप की सेटिंग्स में पेस्ट करें।' }); }

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var q = JSON.parse(e.postData.contents);
    if (q.key !== KEY) return out_({ ok: false, code: 'KEY', error: 'गुप्त कुंजी मेल नहीं खाती' });
    lock.waitLock(25000);
    if (q.url) PropertiesService.getScriptProperties().setProperty('URL', q.url);
    var r = { ok: true, sheet: SpreadsheetApp.getActive().getUrl(), title: SpreadsheetApp.getActive().getName() };
    if (q.action === 'pull') { r.data = {}; for (var k in TABS) r.data[k] = read_(TABS[k]); }
    else if (q.action === 'push') {
      for (var t in TABS) if (q.data[t] && q.data[t].length) upsert_(TABS[t], q.data[t]);
      if (q.stock) stock_(q.stock);
      SpreadsheetApp.flush();
    } else return out_({ ok: false, error: 'अज्ञात काम' });
    return out_(r);
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  } finally { try { lock.releaseLock(); } catch (x) {} }
}

function tab_(t) {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(t.name);
  if (!sh) {
    sh = ss.insertSheet(t.name);
    var heads = t.cols.map(function (c) { return c[0]; });
    sh.getRange(1, 1, 1, heads.length).setValues([heads]).setFontWeight('bold').setBackground('#0b5d34').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    t.cols.forEach(function (c, i) { if (c[2] === 's') sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@'); });
  }
  return sh;
}

function read_(t) {
  var sh = tab_(t), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  return sh.getRange(2, 1, n, t.cols.length).getValues().map(function (row) {
    var o = {};
    t.cols.forEach(function (c, i) {
      var v = row[i];
      o[c[1]] = v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : c[2] === 'n' ? Number(v) || 0 : String(v).replace(/^'(?=[=+\-@'])/, '');
    });
    return o;
  }).filter(function (o) { return o.id; });
}

// = + - @ से शुरू होने वाला टेक्स्ट फॉर्मूला न बन जाए
function cell_(v, type) {
  if (type === 'n') return Number(v) || 0;
  v = v == null ? '' : String(v);
  return /^[=+\-@']/.test(v) ? "'" + v : v;
}

// ID से पुरानी लाइन बदलो, नई हो तो नीचे जोड़ो। कोई लाइन मिटाई नहीं जाती।
function upsert_(t, recs) {
  var sh = tab_(t), w = t.cols.length, n = sh.getLastRow() - 1, at = {}, upd = -1;
  t.cols.forEach(function (c, i) { if (c[1] === 'updatedAt') upd = i; });
  var old = n > 0 ? sh.getRange(2, 1, n, w).getValues() : [];
  old.forEach(function (r, i) { if (r[w - 1]) at[r[w - 1]] = i; });
  var add = [], pos = {};
  recs.forEach(function (o) {
    var row = t.cols.map(function (c) { return cell_(o[c[1]], c[2]); });
    if (at[o.id] !== undefined) {
      var i = at[o.id];
      if (upd >= 0 && Number(old[i][upd]) > Number(o.updatedAt)) return;
      sh.getRange(i + 2, 1, 1, w).setValues([row]);
    } else if (pos[o.id] !== undefined) add[pos[o.id]] = row;
    else { pos[o.id] = add.length; add.push(row); }
  });
  if (!add.length) return;
  var first = Math.max(n, 0) + 2, need = first + add.length - 1 - sh.getMaxRows();
  if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
  t.cols.forEach(function (c, i) { if (c[2] === 's') sh.getRange(first, i + 1, add.length, 1).setNumberFormat('@'); });
  sh.getRange(first, 1, add.length, w).setValues(add);
}

// यह टैब ऐप के हिसाब से हर बार नया बनता है
function stock_(rows) {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(STOCK) || ss.insertSheet(STOCK, 0), w = rows[0].length;
  sh.getRange(1, 1, sh.getMaxRows(), w).clearContent();
  if (rows.length > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), rows.length - sh.getMaxRows());
  sh.getRange(1, 1, rows.length, w).setValues(rows.map(function (r) { return r.map(function (v) { return typeof v === 'number' ? v : cell_(v, 's'); }); }));
  sh.getRange(1, 1, 1, w).setFontWeight('bold').setBackground('#0b5d34').setFontColor('#ffffff');
  sh.setFrozenRows(1);
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('PACS ऐप').addItem('नए फोन के लिए कनेक्शन लिंक', 'link_').addToUi();
}
function link_() {
  var u = PropertiesService.getScriptProperties().getProperty('URL');
  SpreadsheetApp.getUi().alert(u ? 'नए फोन में ऐप > सेटिंग्स > Google Sheet में यह लिंक पेस्ट करें:\n\n' + u + '#' + KEY : 'पहले एक बार फोन से कनेक्ट करें।');
}
`;

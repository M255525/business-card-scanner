/* 名片掃描整理器：瀏覽器端寫 .xlsx（沒開本機伺服器時下載用；不用 SheetJS）
   zip 與工作表 XML 改寫自 課程平台/attendance-qr/io.js 的 xlsxBlob，這裡支援多張工作表。 */
(function(root){
'use strict';
var CRC_T = (function(){ var t = new Uint32Array(256); for(var n = 0; n < 256; n++){ var c = n; for(var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b){ var c = 0xFFFFFFFF; for(var i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipStore(files, type){
  var enc = new TextEncoder(), parts = [], central = [], off = 0;
  files.forEach(function(f){
    var nm = enc.encode(f.name), d = enc.encode(f.data), crc = crc32(d);
    var h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, nm.length, true);
    parts.push(new Uint8Array(h.buffer), nm, d);
    var c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + d.length;
  });
  var cs = central.reduce(function(a, b){ return a + b.length; }, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), {type:type});
}
function xe(s){ return String(s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]; }).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''); }
function colName(i){ var s = ''; i++; while(i){ var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - 1 - m) / 26; } return s; }
function sheetXml(rows, widths){
  var data = rows.map(function(r, ri){ return '<row r="' + (ri + 1) + '">' + r.map(function(v, ci){
    if(v === '' || v == null) return '';
    if(typeof v === 'number') return '<c r="' + colName(ci) + (ri + 1) + '"' + (ri === 0 ? ' s="1"' : '') + '><v>' + v + '</v></c>';
    return '<c r="' + colName(ci) + (ri + 1) + '" t="inlineStr"' + (ri === 0 ? ' s="1"' : '') + '><is><t xml:space="preserve">' + xe(v) + '</t></is></c>';
  }).join('') + '</row>'; }).join('');
  var cols = (widths || []).map(function(w, i){ return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' + (cols ? '<cols>' + cols + '</cols>' : '') + '<sheetData>' + data + '</sheetData></worksheet>';
}
// sheets: [{name, rows, widths}]
function workbook(sheets){
  var X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', used = {};
  sheets.forEach(function(s, i){ var n = String(s.name || 'Sheet' + (i + 1)).replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31) || 'Sheet' + (i + 1); while(used[n]) n = n.slice(0, 28) + '_' + i; used[n] = 1; s._n = n; });
  var files = [
    {name:'[Content_Types].xml', data:X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      sheets.map(function(s, i){ return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'},
    {name:'_rels/.rels', data:X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
    {name:'xl/workbook.xml', data:X + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map(function(s, i){ return '<sheet name="' + xe(s._n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>'},
    {name:'xl/_rels/workbook.xml.rels', data:X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map(function(s, i){ return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'},
    {name:'xl/styles.xml', data:X + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="12"/><name val="Microsoft JhengHei"/></font><font><b/><sz val="12"/><name val="Microsoft JhengHei"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'}
  ];
  sheets.forEach(function(s, i){ files.push({name:'xl/worksheets/sheet' + (i + 1) + '.xml', data:sheetXml(s.rows, s.widths)}); });
  return zipStore(files, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
function csvText(rows){
  var q = function(v){ v = v == null ? '' : String(v); if(/^0\d+$/.test(v) || /^0\d[\d-]+$/.test(v)) return '="' + v + '"'; return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return '﻿' + rows.map(function(r){ return r.map(q).join(','); }).join('\r\n');
}
/* ---------- 讀 .xlsx（查詢名片用；手機與線上版沒有伺服器時在瀏覽器裡讀） ----------
   自己解 zip 的中央目錄，壓縮過的檔用瀏覽器內建 DecompressionStream('deflate-raw')（Chrome 80+、Safari 16.4+、Firefox 113+）。
   只取儲存格的值（共用字串、inline 字串、數字、布林），不算公式、不處理日期格式。 */
function u16(b, o){ return b[o] | (b[o + 1] << 8); }
function u32(b, o){ return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
function inflateRaw(data){
  if(typeof DecompressionStream === 'undefined') return Promise.reject(new Error('這個瀏覽器不支援讀 Excel，請更新瀏覽器或改用 CSV'));
  var ds = new DecompressionStream('deflate-raw');
  var out = new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
  return out.then(function(b){ return new Uint8Array(b); });
}
function unzip(buf){
  var b = new Uint8Array(buf), eocd = -1;
  for(var i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if(u32(b, i) === 0x06054b50){ eocd = i; break; }
  if(eocd < 0) return Promise.reject(new Error('不是 .xlsx 檔（可能是舊版 .xls，請在 Excel 另存成 .xlsx）'));
  var n = u16(b, eocd + 10), p = u32(b, eocd + 16), dec = new TextDecoder(), entries = {};
  for(var k = 0; k < n; k++){
    if(u32(b, p) !== 0x02014b50) break;
    var method = u16(b, p + 10), csize = u32(b, p + 20), nl = u16(b, p + 28), el = u16(b, p + 30), cl = u16(b, p + 32), lo = u32(b, p + 42);
    var name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    entries[name] = {method:method, csize:csize, lo:lo};
    p += 46 + nl + el + cl;
  }
  return {
    has:function(name){ return name in entries; },
    text:function(name){
      var e = entries[name]; if(!e) return Promise.resolve('');
      var start = e.lo + 30 + u16(b, e.lo + 26) + u16(b, e.lo + 28), raw = b.subarray(start, start + e.csize);
      var pr = e.method === 0 ? Promise.resolve(raw) : e.method === 8 ? inflateRaw(raw) : Promise.reject(new Error('不支援的壓縮方式'));
      return pr.then(function(u){ return dec.decode(u); });
    }
  };
}
function xmlUnesc(s){ return s.replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, function(m, c){ return c[0] === '#' ? String.fromCodePoint(c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : +c.slice(1)) : {lt:'<', gt:'>', quot:'"', apos:"'", amp:'&'}[c.toLowerCase()]; }); }
function attr(tag, name){ var m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag); return m ? xmlUnesc(m[1]) : ''; }
function textOf(x){ var o = '', re = /<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g, m; x = x.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, ''); while((m = re.exec(x))) o += m[1]; return xmlUnesc(o); }
function colIdx(ref){ var m = /^[A-Z]+/.exec(ref || ''), n = 0; if(!m) return -1; for(var i = 0; i < m[0].length; i++) n = n * 26 + m[0].charCodeAt(i) - 64; return n - 1; }
function sheetRows(xml, sst){
  var rows = [], re = /<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g, m, rr = 0;
  while((m = re.exec(xml))){
    var rn = +attr(m[0].slice(0, m[0].indexOf('>') + 1), 'r') || rr + 1; rr = rn;
    var row = [], cre = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g, c, ci = -1;
    while((c = cre.exec(m[1] || ''))){
      var at = ' ' + c[1], ref = attr(at, 'r'), t = attr(at, 't'), body = c[2] || '', v = '';
      ci = ref ? colIdx(ref) : ci + 1;
      var vm = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body);
      if(t === 's') v = vm ? (sst[+vm[1]] || '') : '';
      else if(t === 'inlineStr') v = textOf(body);
      else if(t === 'b') v = vm ? (vm[1] === '1' ? 'TRUE' : 'FALSE') : '';
      else v = vm ? xmlUnesc(vm[1]) : '';
      if(ci >= 0) row[ci] = v;
    }
    for(var j = 0; j < row.length; j++) if(row[j] == null) row[j] = '';
    rows[rn - 1] = row;
  }
  for(var i = 0; i < rows.length; i++) if(!rows[i]) rows[i] = [];
  return rows;
}
// 讀活頁簿 → Promise<[{name, rows}]>；only(names) 回傳要讀的工作表名稱（不給就全讀）
function readWorkbook(buf, only){
  var z; try{ z = unzip(buf); }catch(e){ return Promise.reject(e); }
  if(z instanceof Promise) return z;
  return Promise.all([z.text('xl/workbook.xml'), z.text('xl/_rels/workbook.xml.rels'), z.text('xl/sharedStrings.xml')]).then(function(a){
    if(!a[0]) throw new Error('不是 Excel 活頁簿');
    var rel = {}, m, re = /<(?:\w+:)?Relationship\b[^>]*>/g;
    while((m = re.exec(a[1]))) rel[attr(m[0], 'Id')] = attr(m[0], 'Target');
    var sst = [], sre = /<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g;
    while((m = sre.exec(a[2]))) sst.push(textOf(m[1]));
    var sheets = [], shre = /<(?:\w+:)?sheet\b[^>]*>/g;
    while((m = shre.exec(a[0]))){
      var tgt = rel[attr(m[0], 'r:id')] || ''; tgt = tgt.replace(/^\//, '').replace(/^(?!xl\/)/, 'xl/');
      sheets.push({name:attr(m[0], 'name'), path:tgt});
    }
    var want = only ? only(sheets.map(function(s){ return s.name; })) : sheets.map(function(s){ return s.name; });
    sheets = sheets.filter(function(s){ return want.indexOf(s.name) >= 0; });
    return Promise.all(sheets.map(function(s){ return z.text(s.path).then(function(x){ return {name:s.name, rows:sheetRows(x, sst)}; }); }));
  });
}
// CSV → 二維陣列（雙引號、跳脫、="0912…" 的 Excel 文字寫法）
function parseCsv(text){
  text = String(text || '').replace(/^﻿/, '');
  var rows = [], row = [], f = '', q = false, i = 0, ch;
  for(; i < text.length; i++){
    ch = text[i];
    if(q){ if(ch === '"'){ if(text[i + 1] === '"'){ f += '"'; i++; } else q = false; } else f += ch; continue; }
    if(ch === '"'){ if(f === '=') f = ''; q = true; continue; }   // ="0912…" 是 Excel 保留開頭 0 的文字寫法
    if(ch === ','){ row.push(f); f = ''; continue; }
    if(ch === '\n' || ch === '\r'){ if(ch === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; continue; }
    f += ch;
  }
  if(f !== '' || row.length){ row.push(f); rows.push(row); }
  return rows;
}
// 讀 CSV 檔的位元組：先試 UTF-8，看到亂碼替代字元就改用 Big5（Excel 中文版另存的 CSV）
function decodeCsv(buf){
  var u = new TextDecoder('utf-8').decode(buf);
  if(u.indexOf('�') < 0) return u;
  try{ return new TextDecoder('big5').decode(buf); }catch(e){ return u; }
}

root.BCSX = {workbook:workbook, csvText:csvText, crc32:crc32, readWorkbook:readWorkbook, parseCsv:parseCsv, decodeCsv:decodeCsv};
})(this);

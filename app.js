/* 名片掃描整理器：畫面
   流程：選名片照片（可一次很多張）→ 逐張辨識（瀏覽器內 Tesseract OCR，或自己的 AI 金鑰看圖）→ data.js 規則拆欄位＋分類
   → 逐張校對 → 本機伺服器 server.py 寫進指定路徑的 Excel（沒開伺服器時改下載 xlsx／CSV）。
   名片圖片與辨識結果只在記憶體，不存瀏覽器；只記住設定（路徑、辨識方式、預設關係）。 */
(function(){
'use strict';
var D = window.BCS, PFX = 'bcs.';
function lsGet(k){ try{ return localStorage.getItem(PFX + k); }catch(e){ return null; } }
function lsSet(k, v){ try{ localStorage.setItem(PFX + k, v); }catch(e){} }
function lsDel(k){ try{ localStorage.removeItem(PFX + k); }catch(e){} }
function lsJson(k, d){ try{ var v = JSON.parse(lsGet(k)); return v == null ? d : v; }catch(e){ return d; } }
function $(id){ return document.getElementById(id); }
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
function today(){ var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

var COUNTER = 'https://visitor-badge.laobi.icu/badge?page_id=m255525.businesscardscanner';
var TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
var standalone = window.matchMedia && matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
var TABS = [['main', '📇 掃描名片'], ['query', '🔎 查詢名片'], ['about', '說明']];
var V = {tab:lsGet('tab') || 'main', busy:false, stop:false, server:null, prog:''};
if(!TABS.some(function(t){ return t[0] === V.tab; })) V.tab = 'main';

/* ---------- 資料 ---------- */
// S＝設定（存瀏覽器）；CARDS＝這一批名片（只在記憶體）
function defaults(){ return {path:'', method:'ocr', relation:'', tags:'', mode:'skip', byCat:true, saveImg:true, open:-1, qDir:'', qSub:false, qMerge:true}; }
function load(){ var s = lsJson('state', null); var d = defaults(); if(s && typeof s === 'object') Object.keys(d).forEach(function(k){ if(s[k] !== undefined) d[k] = s[k]; }); return d; }
var S = load();
function save(){ lsSet('state', JSON.stringify(S)); }
var CARDS = [], seq = 0;
function newCard(name, img){ return {id:++seq, name:name, img:img, rot:0, st:'wait', raw:'', f:blank(), err:'', saved:''}; }
function blank(){ var o = {}; D.KEYS.forEach(function(k){ o[k] = ''; }); o.relation = S.relation; o.tags = S.tags; o.category = '其他'; return o; }

/* ---------- 畫面 ---------- */
function render(){
  var h = '<div class="print-head"><h1>名片掃描整理器</h1><div class="small">列印日期 ' + today() + '</div></div>' +
    '<div class="bar"><h1><span class="seal">片</span>名片掃描整理器<small>批次上傳名片照片，自動辨識並分類欄位，寫入指定路徑的 Excel</small></h1>' +
    '<button class="ibtn lictop" id="licTop" data-act="settings" hidden></button><span class="chip noprint" id="srvChip"></span><a class="ibtn noprint" href="manual.html">📖 操作手冊</a><button class="ibtn" data-act="print">🖨 列印</button><button class="ibtn" data-act="settings" aria-label="常用設定">⚙</button></div>' +
    '<p class="warn-line">名片含他人個人資料，請依個資法妥善保管；辨識結果可能有誤，寫入前請逐張校對。<button data-act="warn">⚠ 使用警語</button></p>' +
    '<nav class="tabs" role="tablist">' + TABS.map(function(t){ return '<button role="tab" data-tab="' + t[0] + '" aria-selected="' + (V.tab === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</nav>' +
    TABS.map(function(t){ return '<section class="panel" data-p="' + t[0] + '" id="panel-' + t[0] + '"' + (V.tab === t[0] ? '' : ' hidden') + '></section>'; }).join('') +
    '<footer class="foot">👤 創作者 Mark Tsai（蔡豐全）・<a href="manual.html">📖 操作手冊</a>・<a href="#" data-act="warn">⚠ 使用警語</a>' + (standalone ? '' : '・<a href="#" data-act="install">📲 加入主畫面</a>') +
    '<br><img src="' + COUNTER + '" alt="訪客次數" height="20" loading="lazy" style="vertical-align:middle;margin-top:.4rem"></footer>';
  $('app').innerHTML = h;
  $('panel-main').innerHTML = mainHTML();
  $('panel-query').innerHTML = queryHTML(); qAll();
  $('panel-about').innerHTML = aboutHTML();
  srvChip(); refresh(); bindDrop(); if(typeof showLicTop === 'function') showLicTop();
}
function opt(list, cur){ return list.map(function(x){ var v = Array.isArray(x) ? x[0] : x, l = Array.isArray(x) ? x[1] : x; return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join(''); }
function mainHTML(){
  var aiOk = window.TOOL_AI && TOOL_AI.ready();
  return '<div class="step"><span class="no">1</span><h3>放名片進來</h3></div>' +
    '<div class="card"><label class="drop" id="drop"><input type="file" id="pick" accept="image/*" multiple hidden>' +
      '<span class="big">📥 拖曳名片照片到這裡，或點一下選檔</span><span class="small">一次可以選很多張（JPG、PNG、WebP）；手機可以直接拍照。iPhone 的 HEIC 請先轉成 JPG。</span></label>' +
      '<div class="btns"><button class="btn alt" data-act="pickDir">📂 選整個資料夾</button><button class="btn alt" data-act="camera">📷 拍照</button><input type="file" id="pickDir" webkitdirectory multiple hidden><input type="file" id="cam" accept="image/*" capture="environment" hidden></div>' +
      '<div class="row" style="margin-top:.6rem">' +
        '<label class="fld">辨識方式<select data-s="method">' + opt([['ocr', '本機文字辨識（免金鑰，在瀏覽器裡做）'], ['ai', 'AI 看圖（較準，用你自己的 AI 金鑰）']], S.method) + '</select><small id="methodHint">' + (S.method === 'ai' ? (aiOk ? '使用 ' + esc(TOOL_AI.status()) + '；名片圖片會傳給你選的 AI 服務' : '⚠ 還沒設定 AI 金鑰：到 ⚙ →「🤖 AI 設定」') : '第一次使用要下載辨識資料（約 20 MB），之後就快了；圖片不會上傳') + '</small></label>' +
        '<label class="fld">這批名片的關係<select data-s="relation">' + opt([['', '（不填）']].concat(D.RELATIONS), S.relation) + '</select><small>例如展覽拿到的都是「潛在客戶」</small></label>' +
        '<label class="fld">這批名片的標籤<input type="text" data-s="tags" value="' + esc(S.tags) + '" placeholder="例如 2026 台北國際食品展"><small>寫進 Excel 的「標籤」欄，可以之後篩選</small></label>' +
      '</div></div>' +
    '<div class="step"><span class="no">2</span><h3>辨識並校對</h3><span class="sp"></span><span id="sum" class="small"></span></div>' +
    '<div class="card" id="runBox"></div>' +
    '<div id="list" class="deck"></div>' +
    '<div class="step"><span class="no">3</span><h3>寫進 Excel</h3></div>' +
    '<div class="card" id="outBox"></div>';
}
function srvChip(){
  var c = $('srvChip'); if(!c) return;
  c.className = 'chip noprint ' + (V.server ? 'on' : 'off');
  c.textContent = V.server ? '🟢 本機伺服器已連線' : '⚪ 未連本機伺服器（只能下載）';
}
function stats(){
  var o = {all:CARDS.length, wait:0, done:0, err:0, saved:0, dup:0};
  var dups = D.findDupes(CARDS.map(function(c){ return c.f; }));
  CARDS.forEach(function(c, i){ if(c.st === 'wait' || c.st === 'run') o.wait++; if(c.st === 'done') o.done++; if(c.st === 'err') o.err++; if(c.saved) o.saved++; c.dupOf = c.st === 'done' && dups[i] >= 0 ? dups[i] : -1; if(c.dupOf >= 0) o.dup++; });
  return o;
}
function refresh(){
  if(!$('list')) return;
  var o = stats();
  $('sum').textContent = o.all ? '共 ' + o.all + ' 張・辨識好 ' + o.done + '・待辨識 ' + o.wait + (o.err ? '・失敗 ' + o.err : '') + (o.dup ? '・重複 ' + o.dup : '') : '';
  $('runBox').innerHTML = !o.all ? '<p class="small">還沒有名片。先在上面選照片。</p>' :
    '<div class="btns" style="margin-top:0">' + (V.busy ? '<button class="btn red" data-act="stop">⏹ 停止</button>' : '<button class="btn" data-act="run"' + (o.wait ? '' : ' disabled') + '>▶ 開始辨識 ' + o.wait + ' 張</button>') +
      '<button class="btn alt" data-act="rerunAll"' + (V.busy || !o.done ? ' disabled' : '') + '>🔁 全部重新辨識</button><button class="btn alt" data-act="expand">' + (S.open === -2 ? '全部收合' : '全部展開') + '</button><button class="btn alt" data-act="aiCopy">📋 複製 AI 提示詞</button><button class="btn alt" data-act="clearAll"' + (V.busy ? ' disabled' : '') + '>🗑 清空這一批</button></div>' +
    '<div class="prog' + (V.busy ? ' on' : '') + '"><i style="width:' + (o.all ? Math.round((o.done + o.err) / o.all * 100) : 0) + '%"></i></div><p class="small" id="progMsg">' + esc(V.prog) + '</p>';
  $('list').innerHTML = CARDS.map(cardHTML).join('');
  outRefresh(o);
}
function stLabel(c){ return {wait:'⏳ 待辨識', run:'🔍 辨識中…', done:'✅ 辨識好', err:'❌ 失敗'}[c.st]; }
function cardHTML(c, i){
  var open = S.open === -2 || S.open === c.id, warn = c.st === 'done' ? D.check(c.f) : [];
  var head = '<div class="ctop"><span class="cno">' + (i + 1) + '</span><b>' + esc(c.f.name || c.f.nameEn || c.name) + '</b><span class="small">' + esc(c.f.company || '') + '</span><span class="sp"></span>' +
    (c.st === 'done' ? '<span class="tab-cat">' + esc(c.f.category) + '</span>' : '') + '<span class="st st-' + c.st + '">' + stLabel(c) + '</span>' + (c.saved ? '<span class="st st-saved">' + esc(c.saved) + '</span>' : '') + '</div>';
  var chips = (c.dupOf >= 0 ? '<span class="wchip">與第 ' + (c.dupOf + 1) + ' 張重複</span>' : '') + warn.map(function(w){ return '<span class="wchip">' + esc(w) + '</span>'; }).join('') + (c.err ? '<span class="wchip bad">' + esc(c.err) + '</span>' : '');
  var body = '';
  if(open){
    body = '<div class="cbody"><div class="pic"><img src="' + c.img + '" alt="名片 ' + (i + 1) + '" style="transform:rotate(' + c.rot + 'deg)"><div class="btns"><button class="btn alt sm" data-rot="' + c.id + '">↻ 轉 90°</button><button class="btn alt sm" data-redo="' + c.id + '"' + (V.busy ? ' disabled' : '') + '>🔁 重新辨識</button><button class="btn alt sm" data-paste="' + c.id + '">📥 貼上 AI 回覆</button><button class="btn alt sm" data-del="' + c.id + '">🗑 刪除</button></div></div>' +
      '<div class="fields">' + D.FIELDS.map(function(f){
        var k = f[0], v = c.f[k];
        if(k === 'category') return '<label class="fld">' + f[1] + '<select data-c="' + c.id + '" data-k="' + k + '">' + opt(D.CAT_NAMES, v) + '</select></label>';
        if(k === 'relation') return '<label class="fld">' + f[1] + '<select data-c="' + c.id + '" data-k="' + k + '">' + opt([['', '（不填）']].concat(D.RELATIONS), v) + '</select></label>';
        return '<label class="fld' + (k === 'address' || k === 'note' ? ' wide' : '') + '">' + f[1] + '<input type="text" data-c="' + c.id + '" data-k="' + k + '" value="' + esc(v) + '"' + (/mobile|tel|fax|taxId|ext/.test(k) ? ' inputmode="tel"' : '') + '></label>';
      }).join('') + '</div>' +
      (c.raw ? '<details class="raw"><summary>看辨識出來的原始文字</summary><pre>' + esc(c.raw) + '</pre></details>' : '') + '</div>';
  }
  return '<article class="bcard' + (open ? ' open' : '') + (c.st === 'err' ? ' bad' : '') + '" data-card="' + c.id + '"><button class="cfold" data-open="' + c.id + '" aria-expanded="' + open + '">' + head + '</button>' + (chips ? '<div class="chips">' + chips + '</div>' : '') + body + '</article>';
}
function outRefresh(o){
  var b = $('outBox'); if(!b) return;
  var ready = CARDS.filter(function(c){ return c.st === 'done'; }).length;
  var h = '';
  if(V.server){
    h += pathsHTML() + '<label class="fld">Excel 檔案路徑（可以直接修改）<div class="inrow"><input type="text" id="xPath" data-s="path" value="' + esc(S.path) + '" placeholder="C:\\Users\\你\\Documents\\名片資料\\名片總表.xlsx" spellcheck="false"><button class="btn alt" data-act="pickPath">📁 選位置</button></div><small id="pathInfo">已存在的檔案會附加到最後，不會覆蓋；檔案或資料夾不存在會自動建立。</small></label>' +
      '<div class="row"><label class="fld">遇到 Excel 裡已有的人<select data-s="mode">' + opt([['skip', '略過（保留 Excel 原本的）'], ['update', '更新（用這次的資料補上、覆寫）']], S.mode) + '</select><small>依 Email → 手機 → 姓名＋公司判斷是不是同一個人</small></label>' +
      '<label class="ck"><input type="checkbox" data-s="byCat"' + (S.byCat ? ' checked' : '') + '> 依產業類別另外分工作表</label>' +
      '<label class="ck"><input type="checkbox" data-s="saveImg"' + (S.saveImg ? ' checked' : '') + '> 名片照片一起存到 Excel 旁的「名片圖檔」資料夾，並在表格放連結</label></div>' +
      '<div class="btns"><button class="btn" data-act="write"' + (ready && !V.busy ? '' : ' disabled') + '>💾 寫入 Excel（' + ready + ' 張）</button><button class="btn alt" data-act="openDir">📂 打開資料夾</button><button class="btn alt" data-act="dlx"' + (ready ? '' : ' disabled') + '>⬇ 另外下載 xlsx</button><button class="btn alt" data-act="dlc"' + (ready ? '' : ' disabled') + '>⬇ 下載 CSV</button></div><p class="small" id="writeMsg"></p>';
  } else {
    h += '<p>現在<b>沒有連上本機伺服器</b>，網頁不能直接寫進電腦裡的指定路徑，可以先下載：</p>' +
      '<div class="btns"><button class="btn" data-act="dlx"' + (ready ? '' : ' disabled') + '>⬇ 下載 xlsx（' + ready + ' 張）</button><button class="btn alt" data-act="dlc"' + (ready ? '' : ' disabled') + '>⬇ 下載 CSV</button><button class="btn alt" data-act="ping">🔄 重新偵測伺服器</button></div>' +
      '<details class="raw"><summary>想直接寫進指定路徑的 Excel（可附加、去重）？</summary><ol class="small"><li>電腦要有 Python 3，並安裝 openpyxl：<code>pip install openpyxl</code></li><li>下載這個工具的程式（GitHub 上的 business-card-scanner），在資料夾裡執行 <code>python server.py</code>（或雙擊「啟動名片掃描.bat」）</li><li>瀏覽器會自動打開 <code>http://127.0.0.1:8913/</code>，就會出現「寫入 Excel」</li></ol></details>';
  }
  b.innerHTML = h;
}
// 常用儲存路徑：清單存在本機伺服器的 server_config.json；選了會填進下面的路徑欄，欄位仍可自己改
function samePath(a, b){ return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
function pathsHTML(){
  var list = (V.server && V.server.paths) || [], cur = S.path, inList = list.some(function(p){ return samePath(p, cur); });
  return '<div class="fld" id="pathsBox"><span>常用儲存路徑</span><div class="inrow">' +
    '<select id="pathSel" aria-label="常用儲存路徑">' + (list.length ? '' : '<option value="">（還沒有常用路徑）</option>') + (list.length && !inList ? '<option value="" selected>（目前用的不在常用清單）</option>' : '') +
      list.map(function(p, i){ return '<option value="' + i + '"' + (samePath(p, cur) ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select>' +
    '<button class="btn alt" data-act="pathAdd"' + (inList || !String(cur).trim() ? ' disabled' : '') + '>＋ 加入常用</button><button class="btn alt" data-act="pathDel"' + (inList ? '' : ' disabled') + '>🗑 移除</button></div>' +
    '<small>選一個常用路徑會填進下面；改了下面的路徑再按「＋ 加入常用」就多一筆。寫入成功的新路徑也會自動加進來。</small></div>';
}
function pathsRefresh(){ var b = $('pathsBox'); if(b) b.outerHTML = pathsHTML(); }
function savePaths(list, msg){
  return api('/api/paths', {paths:list}).then(function(j){ V.server.paths = j.paths; pathsRefresh(); checkPath(); if(msg) toast(msg); }, function(e){ toast('❌ ' + e.message); });
}
function aboutHTML(){
  return '<div class="card"><h3>這是什麼</h3><p>把一疊名片拍照或掃描後一次丟進來，工具會逐張讀出文字，自動拆成姓名、公司、職稱、電話、手機、Email、地址、統一編號等欄位，並依公司名稱判斷產業類別，校對後寫進你指定路徑的 Excel（總表＋各類別工作表＋統計）。之後可以在「🔎 查詢名片」讀進一個資料夾裡的名片 Excel，用姓名、公司、電話等關鍵字找人、撥號、存進通訊錄。</p>' +
    '<h3>兩種辨識方式</h3><ul><li><b>本機文字辨識</b>：在瀏覽器裡用開源的 Tesseract 讀字，免金鑰、圖片不上傳；名片花俏、字小或拍歪時錯字較多。</li><li><b>AI 看圖</b>：用你自己的 AI 金鑰（Gemini、OpenAI、Claude…），通常準很多；圖片會傳給你選的 AI 服務。</li></ul>' +
    '<h3>分類規則</h3><p class="small">產業類別是依公司名稱、職稱與名片文字裡的關鍵字計分（自訂的經驗法則，不是官方行業分類），每張都可以自己改。欄位拆解也是規則判斷，<b>寫入前請逐張校對</b>。</p>' +
    '<p class="small">詳細步驟請看 <a href="manual.html">📖 操作手冊</a>。</p></div>';
}

/* ---------- 讀圖 ---------- */
function readImage(file){
  return new Promise(function(ok, no){
    if(!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|bmp|gif)$/i.test(file.name)) return no(new Error('不是圖片'));
    var url = URL.createObjectURL(file), im = new Image();
    im.onload = function(){
      var max = 1800, w = im.naturalWidth, h = im.naturalHeight, k = Math.min(1, max / Math.max(w, h));
      var cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url); ok(cv.toDataURL('image/jpeg', .88));
    };
    im.onerror = function(){ URL.revokeObjectURL(url); no(new Error('讀不到這張圖（HEIC 請先轉 JPG）')); };
    im.src = url;
  });
}
function addFiles(list){
  var files = Array.prototype.filter.call(list || [], function(f){ return /^image\//.test(f.type) || /\.(jpe?g|png|webp|bmp)$/i.test(f.name); });
  if(!files.length){ toast('沒有可用的圖片檔'); return; }
  var n = 0, bad = 0;
  files.reduce(function(p, f){ return p.then(function(){ return readImage(f).then(function(img){ CARDS.push(newCard(f.name, img)); n++; }, function(){ bad++; }); }); }, Promise.resolve()).then(function(){
    refresh(); toast('加入 ' + n + ' 張' + (bad ? '，' + bad + ' 張讀不到' : '') + '，按「▶ 開始辨識」');
  });
}
// 給 OCR 的圖：轉正、放大、灰階＋拉對比
function ocrCanvas(c){
  return new Promise(function(ok){
    var im = new Image();
    im.onload = function(){
      var r = ((c.rot % 360) + 360) % 360, sw = r % 180 ? im.height : im.width, sh = r % 180 ? im.width : im.height;
      var k = Math.max(1, 1600 / Math.max(sw, sh)), cv = document.createElement('canvas'); cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
      var g = cv.getContext('2d'); g.translate(cv.width / 2, cv.height / 2); g.rotate(r * Math.PI / 180); g.drawImage(im, -im.width * k / 2, -im.height * k / 2, im.width * k, im.height * k);
      var d = g.getImageData(0, 0, cv.width, cv.height), p = d.data, lo = 255, hi = 0, i, y;
      for(i = 0; i < p.length; i += 4){ y = p[i] * .299 + p[i + 1] * .587 + p[i + 2] * .114; p[i] = y; if(y < lo) lo = y; if(y > hi) hi = y; }
      var sc = hi > lo ? 255 / (hi - lo) : 1;
      for(i = 0; i < p.length; i += 4){ y = (p[i] - lo) * sc; p[i] = p[i + 1] = p[i + 2] = y; }
      g.putImageData(d, 0, 0); ok(cv);
    };
    im.src = c.img;
  });
}
function rotatedJpeg(c){
  if(!(c.rot % 360)) return Promise.resolve(c.img);
  return ocrCanvas(c).then(function(){ // 給 AI／存檔的圖保留彩色，只轉正
    return new Promise(function(ok){ var im = new Image(); im.onload = function(){ var r = ((c.rot % 360) + 360) % 360, cv = document.createElement('canvas'); cv.width = r % 180 ? im.height : im.width; cv.height = r % 180 ? im.width : im.height; var g = cv.getContext('2d'); g.translate(cv.width / 2, cv.height / 2); g.rotate(r * Math.PI / 180); g.drawImage(im, -im.width / 2, -im.height / 2); ok(cv.toDataURL('image/jpeg', .88)); }; im.src = c.img; });
  });
}

/* ---------- 辨識 ---------- */
var tessP = null, worker = null;
function loadTess(){
  if(window.Tesseract) return Promise.resolve();
  if(tessP) return tessP;
  tessP = new Promise(function(ok, no){ var s = document.createElement('script'); s.src = TESS; s.onload = ok; s.onerror = function(){ tessP = null; no(new Error('下載文字辨識程式失敗，請檢查網路')); }; document.head.appendChild(s); });
  return tessP;
}
function getWorker(){
  if(worker) return Promise.resolve(worker);
  return loadTess().then(function(){
    return Tesseract.createWorker(['chi_tra', 'eng'], 1, {logger:function(m){
      if(/load|download|initializ/.test(m.status) && m.progress < 1) setProg('第一次使用，下載辨識資料中… ' + Math.round((m.progress || 0) * 100) + '%');
    }});
  }).then(function(w){ worker = w; return w; });
}
function setProg(t){ V.prog = t; var e = $('progMsg'); if(e) e.textContent = t; }
function recognize(c){
  c.st = 'run'; c.err = ''; refresh();
  var keep = {relation:c.f.relation || S.relation, tags:c.f.tags || S.tags};
  var p;
  if(S.method === 'ai'){
    if(!window.TOOL_AI || !TOOL_AI.ready()) return Promise.reject(new Error('還沒設定 AI 金鑰（⚙ →「🤖 AI 設定」），或改用本機文字辨識'));
    p = rotatedJpeg(c).then(function(url){
      return TOOL_AI.callLLM(D.aiPrompt(), [{mime:'image/jpeg', b64:url.split(',')[1], dataUrl:url}], true, setProg);
    }).then(function(t){ var j = TOOL_AI.parseJson(t); c.raw = t; return fromAi(j); });
  } else {
    p = Promise.all([getWorker(), ocrCanvas(c)]).then(function(a){ return a[0].recognize(a[1]); }).then(function(res){ c.raw = D.normText(res.data.text); if(c.raw.replace(/\s/g, '').length < 4) throw new Error('讀不到字，試試轉正、換清楚的照片或改用 AI 看圖'); return D.parse(res.data.text); });
  }
  return p.then(function(f){ f.relation = keep.relation; f.tags = keep.tags; c.f = f; c.st = 'done'; c.saved = ''; }, function(e){ c.st = 'err'; c.err = e.message || String(e); });
}
function fromAi(j){
  var f = D.clean(j);
  f.category = D.classify(f, [f.company, f.title, f.dept, f.note, f.email, f.web].join('\n'));
  return f;
}
function runQueue(list){
  if(V.busy) return;
  V.busy = true; V.stop = false; refresh();
  var i = 0;
  (function next(){
    var c = list[i++];
    if(!c || V.stop){ V.busy = false; setProg(V.stop ? '已停止' : '辨識完成，請逐張校對後寫進 Excel'); refresh(); if(S.open === -1 && !V.stop){ var f = CARDS.filter(function(x){ return x.st === 'done'; })[0]; } return; }
    setProg('辨識第 ' + (CARDS.indexOf(c) + 1) + ' 張（' + i + '／' + list.length + '）…');
    recognize(c).then(function(){ refresh(); next(); }, function(e){ c.st = 'err'; c.err = e.message; refresh(); next(); });
  })();
}

/* ---------- 輸出 ---------- */
function readyCards(){ return CARDS.filter(function(c){ return c.st === 'done'; }); }
function rowsFor(list){ return [['編號'].concat(D.FIELDS.map(function(f){ return f[1]; }), ['掃描日期'])].concat(list.map(function(c, i){ return [i + 1].concat(D.toRow(c.f), [today()]); })); }
var WID = [6, 11, 16, 28, 13, 13, 15, 15, 7, 15, 28, 24, 36, 11, 14, 11, 9, 14, 30, 12];
function dlName(ext){ return '名片資料-' + today() + '.' + ext; }
function download(name, data, type){ var a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], {type:type})); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function dlXlsx(){
  var list = readyCards(); if(!list.length) return;
  var sheets = [{name:'名片總表', rows:rowsFor(list), widths:WID}];
  if(S.byCat) D.CAT_NAMES.forEach(function(c){ var l = list.filter(function(x){ return x.f.category === c; }); if(l.length) sheets.push({name:'類別-' + c, rows:rowsFor(l), widths:WID}); });
  var st = [['產業類別', '張數']]; D.CAT_NAMES.forEach(function(c){ var n = list.filter(function(x){ return x.f.category === c; }).length; if(n) st.push([c, n]); }); st.push(['合計', list.length]);
  sheets.splice(1, 0, {name:'分類統計', rows:st, widths:[14, 8]});
  download(dlName('xlsx'), BCSX.workbook(sheets)); toast('已下載 xlsx（' + list.length + ' 張）');
}
function dlCsv(){ var list = readyCards(); if(!list.length) return; download(dlName('csv'), BCSX.csvText(rowsFor(list)), 'text/csv;charset=utf-8'); toast('已下載 CSV'); }
function api(path, body){
  return fetch(path, {method:body ? 'POST' : 'GET', headers:{'Content-Type':'application/json'}, body:body ? JSON.stringify(body) : undefined}).then(function(r){ return r.json().then(function(j){ if(!j.ok) throw new Error(j.error || '伺服器錯誤'); return j; }); });
}
function ping(quiet){
  if(location.protocol === 'file:' || !/^(127\.0\.0\.1|localhost)$/.test(location.hostname)){ V.server = null; srvChip(); outRefresh(); return; }
  api('/api/ping').then(function(j){ V.server = j; if(!S.path || samePath(S.path, j.def)){ S.path = j.path; save(); } srvChip(); outRefresh(); checkPath(); qSrcRefresh(); if(!quiet) toast('已連上本機伺服器'); }, function(){ V.server = null; srvChip(); outRefresh(); qSrcRefresh(); if(!quiet) toast('找不到本機伺服器，請執行 python server.py'); });
}
var chkT;
function checkPath(){
  clearTimeout(chkT);
  chkT = setTimeout(function(){
    var el = $('pathInfo'); if(!el || !V.server) return;
    if(!S.path.trim()){ el.textContent = '請輸入 Excel 檔案路徑，或按「📁 選位置」'; return; }
    api('/api/check', {path:S.path}).then(function(j){ el.textContent = j.exists ? '✅ 找到檔案：' + j.path + '（目前 ' + j.count + ' 筆），會附加在後面' + (j.warn ? '。⚠ ' + j.warn : '') : '🆕 會新建：' + j.path + (j.folderExists ? '' : '（資料夾也會自動建立）'); }, function(e){ el.textContent = '⚠ ' + e.message; });
  }, 350);
}
function writeExcel(){
  var list = readyCards(); if(!list.length || V.busy) return;
  var m = $('writeMsg'); V.busy = true; m.textContent = '寫入中…（Excel 檔如果開著請先關閉）';
  Promise.all(list.map(function(c){ return S.saveImg ? rotatedJpeg(c) : Promise.resolve(''); })).then(function(imgs){
    return api('/api/save', {path:S.path, mode:S.mode, byCategory:S.byCat, saveImages:S.saveImg, cards:list.map(function(c, i){ return {fields:c.f, image:imgs[i]}; })});
  }).then(function(j){
    V.busy = false;
    var L = {added:'✔ 已寫入', updated:'✔ 已更新', dup:'略過（Excel 已有）', empty:'略過（空白）'};
    list.forEach(function(c, i){ c.saved = L[j.result[i]] || ''; });
    S.path = j.path; save(); if(j.paths) V.server.paths = j.paths; refresh();
    $('writeMsg').innerHTML = '✅ 完成：新增 <b>' + j.added + '</b> 筆' + (j.updated ? '、更新 ' + j.updated + ' 筆' : '') + (j.skipped ? '、略過 ' + j.skipped + ' 筆' : '') + '；Excel 現在共 ' + j.total + ' 筆、' + j.categories + ' 個類別。<br><span class="num">' + esc(j.path) + '</span>';
    toast('已寫入 Excel');
  }, function(e){ V.busy = false; refresh(); $('writeMsg').textContent = '❌ ' + e.message; });
}
/* ---------- 🔎 查詢名片：讀一個資料夾裡的 Excel／CSV 來查（只讀不改；讀進來的資料只在記憶體） ----------
   有本機伺服器：輸入資料夾路徑，server.py 讀（可含子資料夾、看名片照片、在檔案總管打開）。
   沒有伺服器（線上版、手機）：從這台裝置選檔案或整個資料夾，在瀏覽器裡讀（xlsx.js 的 readWorkbook）。 */
var Q = {recs:[], all:[], files:[], folder:'', from:'', busy:false, q:'', flt:{}, sort:'', shown:50, open:-1};
var Q_EXT = /\.(xlsx|xlsm|csv)$/i;
function qList(){ return S.qMerge ? Q.all : Q.recs; }
function dirOf(p){ return String(p || '').replace(/[\\/][^\\/]*$/, ''); }
function qFolders(){
  var o = [], add = function(d){ if(d && !o.some(function(x){ return samePath(x, d); })) o.push(d); };
  add(S.qDir); add(dirOf(S.path)); ((V.server && V.server.paths) || []).forEach(function(p){ add(dirOf(p)); });
  return o.slice(0, 8);
}
function queryHTML(){
  return '<div class="step"><span class="no">1</span><h3>選要查的資料</h3></div>' +
    '<div class="card" id="qSrcBox"></div>' +
    '<div class="step"><span class="no">2</span><h3>查詢</h3><span class="sp"></span><span id="qSum" class="small"></span></div>' +
    '<div class="card" id="qBar"></div>' +
    '<div id="qList" class="deck"></div>';
}
function qSrcHTML(){
  var h = '';
  if(V.server){
    var fl = qFolders();
    h += '<label class="fld">放名片 Excel 的資料夾（會讀裡面所有 .xlsx／.csv，只讀不改）<div class="inrow"><input type="text" id="qDir" data-q="qDir" value="' + esc(S.qDir || dirOf(S.path)) + '" placeholder="C:\\Users\\你\\Documents\\名片資料" spellcheck="false"><button class="btn alt" data-act="qPickDir">📁 選資料夾</button></div></label>' +
      (fl.length ? '<div class="qdirs small">常用：' + fl.map(function(d){ return '<button class="qdir" data-qdir="' + esc(d) + '" title="' + esc(d) + '">' + esc(d.split(/[\\/]/).slice(-2).join('\\')) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="btns"><label class="ck"><input type="checkbox" data-q="qSub"' + (S.qSub ? ' checked' : '') + '> 子資料夾也一起讀</label><button class="btn" data-act="qLoad"' + (Q.busy ? ' disabled' : '') + '>🔄 讀取這個資料夾</button></div>' +
      '<p class="small qor">或從這台裝置選檔案：</p>';
  } else {
    h += '<p class="small">選這台裝置上的名片 Excel（.xlsx）或 CSV，可以一次選很多個或整個資料夾。檔案在瀏覽器裡讀，<b>不會上傳</b>；關掉網頁就清掉。' + (/^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? '' : '<br>在電腦上開本機版（<code>python server.py</code>）可以直接輸入資料夾路徑、看名片照片。') + '</p>';
  }
  h += '<div class="btns" style="margin-top:.3rem"><button class="btn' + (V.server ? ' alt' : '') + '" data-act="qPickFiles">📄 選 Excel／CSV 檔</button><button class="btn alt" data-act="qPickFolder">📂 選整個資料夾</button>' +
    (Q.files.length ? '<button class="btn alt" data-act="qClear">🗑 清除讀進來的資料</button>' : '') + '</div>' +
    '<input type="file" id="qPick" accept=".xlsx,.xlsm,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" multiple hidden><input type="file" id="qPickDirIn" webkitdirectory multiple hidden>';
  h += '<div id="qStatus">' + qStatusHTML() + '</div>';
  return h;
}
function qStatusHTML(){
  if(Q.busy) return '<p class="small">⏳ 讀取中…</p>';
  if(!Q.files.length) return Q.from ? '<p class="small">' + esc(Q.from) + '</p>' : '';
  var okF = Q.files.filter(function(f){ return f.n > 0; }).length, ppl = Q.all.length;
  return '<p class="qok">✅ 讀了 <b>' + Q.files.length + '</b> 個檔（' + okF + ' 個有名片）、<b>' + Q.recs.length + '</b> 筆名片' + (ppl !== Q.recs.length ? '，合併同一人後 <b>' + ppl + '</b> 人' : '') + '</p>' +
    (Q.folder ? '<p class="small num">' + esc(Q.folder) + (Q.more ? '（檔案太多，只讀前 300 個）' : '') + '</p>' : '') +
    '<details class="raw"><summary>看每個檔讀到什麼</summary><ul class="small qfiles">' + Q.files.map(function(f){
      return '<li><span class="num">' + esc(f.file) + '</span>：' + (f.err ? '<span class="bad-t">❌ ' + esc(f.err) + '</span>' : f.n ? f.n + ' 筆' + (f.sheets.length ? '（' + esc(f.sheets.join('、')) + '）' : '') : '<span class="bad-t">沒有名片表（找不到「姓名」「公司」「Email」這類表頭）</span>') + '</li>';
    }).join('') + '</ul></details>';
}
function qSrcRefresh(){ var b = $('qSrcBox'); if(b) b.innerHTML = qSrcHTML(); }
function qBarHTML(){
  if(!Q.recs.length) return '<p class="small">先在上面讀取名片 Excel，就可以用姓名、公司、職稱、電話、Email、地址、標籤…查詢。</p>';
  var fc = D.facets(qList());
  function sel(k, label, list){ return list.length ? '<label class="fld">' + label + '<select data-qf="' + k + '"><option value="">全部</option>' + list.map(function(v){ return '<option' + (Q.flt[k] === v ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select></label>' : ''; }
  return '<label class="fld">關鍵字（空白隔開＝都要符合；電話可以只打數字）<input type="search" id="qInput" value="' + esc(Q.q) + '" placeholder="例如：王小明、晨光、0912345678、經理 台北" autocomplete="off" enterkeyhint="search"></label>' +
    '<div class="row qrow" style="margin-top:.5rem">' + sel('category', '產業類別', fc.category) + sel('relation', '關係', fc.relation) + sel('tag', '標籤', fc.tag) + (fc.file.length > 1 ? sel('file', '來源檔案', fc.file) : '') +
    '<label class="fld">排序<select data-qsort>' + opt([['', '照檔案順序'], ['name', '姓名'], ['company', '公司'], ['new', '最近建立的在前']], Q.sort) + '</select></label></div>' +
    '<div class="btns"><label class="ck"><input type="checkbox" data-q="qMerge"' + (S.qMerge ? ' checked' : '') + '> 同一人（Email／手機／姓名＋公司相同）合併成一筆</label><button class="btn alt sm" data-act="qReset">清除條件</button><button class="btn alt sm" data-act="qDlx">⬇ 查詢結果 xlsx</button><button class="btn alt sm" data-act="qDlc">⬇ CSV</button></div>';
}
function qBarRefresh(){ var b = $('qBar'); if(b) b.innerHTML = qBarHTML(); }
function qResult(){
  var r = D.search(qList(), Q.q, Q.flt);
  if(Q.sort === 'name') r = r.slice().sort(function(a, b){ return (a.f.name || a.f.nameEn || '\uffff').localeCompare(b.f.name || b.f.nameEn || '\uffff', 'zh-Hant'); });
  if(Q.sort === 'company') r = r.slice().sort(function(a, b){ return (a.f.company || '\uffff').localeCompare(b.f.company || '\uffff', 'zh-Hant'); });
  if(Q.sort === 'new') r = r.slice().sort(function(a, b){ return String(b.created).localeCompare(String(a.created)); });
  return r;
}
// 把關鍵字標黃（先切再跳脫，避免標到 HTML）
function hl(text, toks){
  text = String(text == null ? '' : text); if(!toks.length || !text) return esc(text);
  var re = new RegExp('(' + toks.map(function(t){ return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'ig'), out = '', last = 0, m;
  while((m = re.exec(text))){ if(!m[0]) { re.lastIndex++; continue; } out += esc(text.slice(last, m.index)) + '<mark>' + esc(m[0]) + '</mark>'; last = re.lastIndex; }
  return out + esc(text.slice(last));
}
function telHref(p){ return 'tel:' + String(p).replace(/[^\d+]/g, ''); }
function qListRefresh(){
  var box = $('qList'); if(!box) return;
  if(!Q.recs.length){ box.innerHTML = ''; $('qSum').textContent = ''; return; }
  var res = qResult(), toks = D.qTokens(Q.q);
  Q.res = res;
  $('qSum').textContent = '找到 ' + res.length + (S.qMerge ? ' 人' : ' 筆') + (res.length > Q.shown ? '（先顯示 ' + Q.shown + '）' : '');
  if(!res.length){ box.innerHTML = '<div class="card"><p>找不到符合的名片。可以少打幾個字、把篩選改回「全部」，或確認有沒有讀對資料夾。</p></div>'; return; }
  box.innerHTML = res.slice(0, Q.shown).map(function(x, i){
    var f = x.f, open = Q.open === i;
    var phones = [];
    String(f.mobile || '').split(' / ').forEach(function(p){ if(p) phones.push('<a class="qact" href="' + telHref(p) + '">📱 ' + hl(p, toks) + '</a>'); });
    String(f.tel || '').split(' / ').forEach(function(p){ if(p) phones.push('<a class="qact" href="' + telHref(p) + (f.ext ? ',' + esc(f.ext) : '') + '">☎ ' + hl(p, toks) + (f.ext ? ' #' + esc(f.ext) : '') + '</a>'); });
    var h = '<article class="bcard qcard' + (open ? ' open' : '') + '"><button class="cfold" data-qopen="' + i + '" aria-expanded="' + open + '"><div class="ctop"><b>' + hl(f.name || f.nameEn || '（沒有姓名）', toks) + '</b>' + (f.name && f.nameEn ? '<span class="small">' + hl(f.nameEn, toks) + '</span>' : '') + '<span class="sp"></span>' + (f.category ? '<span class="tab-cat">' + esc(f.category) + '</span>' : '') + '</div>' +
      '<div class="qline">' + hl([f.company, f.dept, f.title].filter(Boolean).join('・'), toks) + '</div></button>' +
      '<div class="qacts">' + phones.join('') + (f.email ? '<a class="qact" href="mailto:' + esc(f.email) + '">✉ ' + hl(f.email, toks) + '</a>' : '') +
        '<button class="qact" data-qcopy="' + i + '">📋 複製</button><button class="qact" data-qvcf="' + i + '">📇 存到通訊錄</button></div>';
    if(open){
      var rows = D.FIELDS.filter(function(fd){ return f[fd[0]]; }).map(function(fd){ return '<tr><th>' + fd[1] + '</th><td>' + hl(f[fd[0]], toks) + '</td></tr>'; }).join('') +
        Object.keys(x.extra).map(function(k){ return '<tr><th>' + esc(k) + '</th><td>' + hl(x.extra[k], toks) + '</td></tr>'; }).join('') +
        (x.created ? '<tr><th>建立時間</th><td class="num">' + esc(x.created) + '</td></tr>' : '') + (x.updated ? '<tr><th>更新時間</th><td class="num">' + esc(x.updated) + '</td></tr>' : '');
      var img = x.img && V.server && /^([a-zA-Z]:[\\/]|\\\\)/.test(x.img) ? '<img class="qimg" src="/api/img?path=' + encodeURIComponent(x.img) + '" alt="名片照片" loading="lazy" onerror="this.remove()">' : '';
      h += '<div class="qbody">' + img + '<div class="tblwrap"><table class="qtbl">' + rows + '</table></div>' +
        '<p class="small qsrc">來源：' + x.src.map(function(z){ return '<span class="num">' + esc(z.file) + (z.sheet && z.sheet !== z.file ? '›' + esc(z.sheet) : '') + ' 第 ' + z.row + ' 列</span>' + (V.server && z.path ? ' <button class="qact sm" data-qreveal="' + esc(z.path) + '">📂 打開位置</button>' : ''); }).join('；') + '</p></div>';
    }
    return h + '</article>';
  }).join('') + (res.length > Q.shown ? '<div class="btns"><button class="btn alt" data-act="qMore">再顯示 50 筆（還有 ' + (res.length - Q.shown) + '）</button></div>' : '');
}
function qAll(){ qSrcRefresh(); qBarRefresh(); qListRefresh(); }
// items: [{file, path, dir, sheets:[{name, rows}], error}]
function qBuild(items, folder, more){
  var recs = [], files = [];
  items.forEach(function(it){
    var fi = {file:it.file, n:0, sheets:[], err:it.error || ''};
    (it.sheets || []).forEach(function(sh){
      var t = D.tableToRecords(sh.rows, {file:it.file, sheet:sh.name});
      if(!t.ok) return;
      t.recs.forEach(function(r){
        r.src[0].path = it.path || '';
        if(r.img && it.dir && !/^([a-zA-Z]:[\\/]|\\\\|https?:)/.test(r.img)) r.img = it.dir + '\\' + r.img.replace(/\//g, '\\');
      });
      if(t.recs.length){ fi.n += t.recs.length; fi.sheets.push(sh.name); recs = recs.concat(t.recs); }
    });
    files.push(fi);
  });
  Q.recs = recs; Q.all = D.mergeRecords(recs); Q.files = files; Q.folder = folder || ''; Q.more = !!more; Q.busy = false; Q.open = -1; Q.shown = 50; Q.flt = {};
  Q.from = items.length ? '' : '這裡沒有 .xlsx 或 .csv 檔';
  qAll();
  toast(recs.length ? '讀到 ' + recs.length + ' 筆名片' : (items.length ? '這些檔案裡沒有名片表' : '沒有找到 Excel／CSV 檔'));
}
function qLoad(){
  var d = (S.qDir || dirOf(S.path) || '').trim(); if(!d){ toast('請先輸入資料夾路徑'); return; }
  Q.busy = true; qSrcRefresh();
  api('/api/folder', {folder:d, sub:!!S.qSub}).then(function(j){ S.qDir = j.folder; save(); qBuild(j.files, j.folder, j.more); }, function(e){ Q.busy = false; Q.from = '❌ ' + e.message; Q.files = []; qSrcRefresh(); });
}
function qReadFiles(list){
  var fs = Array.prototype.filter.call(list || [], function(f){ return Q_EXT.test(f.name) && !/^~\$/.test(f.name); }).slice(0, 300);
  var xls = Array.prototype.some.call(list || [], function(f){ return /\.xls$/i.test(f.name); });
  if(!fs.length){ toast(xls ? '舊版 .xls 讀不了，請在 Excel 另存成 .xlsx' : '沒有選到 .xlsx 或 .csv 檔'); return; }
  Q.busy = true; qSrcRefresh();
  Promise.all(fs.map(function(f){
    var item = {file:f.webkitRelativePath || f.name, sheets:[]};
    return f.arrayBuffer().then(function(buf){
      if(/\.csv$/i.test(f.name)) return [{name:f.name, rows:BCSX.parseCsv(BCSX.decodeCsv(new Uint8Array(buf)))}];
      return BCSX.readWorkbook(buf, D.pickSheets);
    }).then(function(sh){ item.sheets = sh; return item; }, function(e){ item.error = e.message || '打不開'; return item; });
  })).then(function(items){ qBuild(items, '', false); });
}
function qDownload(ext){
  var res = Q.res || []; if(!res.length){ toast('沒有查詢結果可以下載'); return; }
  var rows = [['編號'].concat(D.FIELDS.map(function(f){ return f[1]; }), ['來源'])].concat(res.map(function(x, i){ return [i + 1].concat(D.toRow(x.f), [x.src.map(function(z){ return z.file + (z.sheet && z.sheet !== z.file ? '›' + z.sheet : '') + ' 第' + z.row + '列'; }).join('；')]); }));
  var name = '名片查詢結果-' + today() + '.' + ext;
  if(ext === 'csv') download(name, BCSX.csvText(rows), 'text/csv;charset=utf-8');
  else download(name, BCSX.workbook([{name:'查詢結果', rows:rows, widths:WID.concat([30])}]));
  toast('已下載查詢結果（' + res.length + ' 筆）');
}
function qItem(i){ return Q.res && Q.res[+i]; }

function copyText(text, msg){
  function fb(){ var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try{ document.execCommand('copy'); toast(msg); }catch(e){ toast('複製失敗，請手動選取'); } ta.remove(); }
  if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function(){ toast(msg); }, fb); else fb();
}
function cardById(id){ id = +id; for(var i = 0; i < CARDS.length; i++) if(CARDS[i].id === id) return CARDS[i]; return null; }
function pasteAi(id){
  openModal('<h2>📥 貼上 AI 回覆</h2><p class="small">沒有串金鑰也可以：按「📋 複製 AI 提示詞」，把提示詞和這張名片照片一起貼給任何 AI（ChatGPT、Gemini…），再把它回的 JSON 貼在下面。</p><label class="fld">AI 回覆<textarea id="pasteBox" rows="8" placeholder="{&quot;name&quot;:&quot;…&quot;, …}"></textarea></label><div class="vstack"><button class="btn" data-pasteok="' + id + '">套用到這張名片</button><button class="btn alt" data-act="close">取消</button></div>');
}
/* ---------- 彈窗、警語、設定 ---------- */
function openModal(h){ $('modalBox').innerHTML = h; $('modal').classList.add('show'); $('modalBox').scrollTop = 0; var f = $('modalBox').querySelector('button,a,input'); if(f) f.focus(); }
function closeModal(){ $('modal').classList.remove('show'); }
var toastT;
function toast(m){ var o = document.querySelector('.toast'); if(o) o.remove(); var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = m; document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(function(){ t.remove(); }, 3000); }
// 使用警語：頁面上看得到（warn-line、頁尾、⚙），首次造訪自動跳出一次
var WARN_HTML = '<h2>⚠ 使用警語</h2><ul>' +
  '<li>名片含他人個人資料，請依個資法妥善保管；辨識結果可能有誤，寫入前請逐張校對。</li>' +
  '<li>名片照片與辨識結果只在這個分頁的記憶體裡，關掉就沒了，請記得寫進 Excel 或下載；瀏覽器只記住設定（Excel 路徑、辨識方式等）。</li>' +
  '<li>「本機文字辨識」在瀏覽器裡做、圖片不上傳；選「AI 看圖」時，名片圖片會直接傳給你自己選的 AI 服務（依該服務的隱私條款處理），請確認名片主人能接受。</li>' +
  '<li>欄位拆解與產業類別是規則判斷（自訂經驗法則，不是官方行業分類），可能拆錯，請逐張校對。</li>' +
  '<li>蒐集、利用他人名片資料請遵守個人資料保護法，用在原本取得名片的目的（例如業務聯繫），不要轉賣或外流。</li>' +
  '<li>本工具為非官方工具，與 Microsoft、Google、OpenAI、Anthropic 等公司無隸屬或合作關係；Excel 等為其所有者的商標。</li></ul>';
function showWarn(){ openModal(WARN_HTML + '<div class="vstack"><button class="btn" data-act="close">我知道了</button></div>'); }
function sec(id, title, val, body){ return '<details class="set-sec" data-sec="' + id + '"><summary><span class="sst">' + title + '</span><span class="ssv">' + esc(val) + '</span></summary><div class="set-body">' + body + '</div></details>'; }
function openSettings(){
  var xl = lsGet('fsize') === 'xl';
  openModal('<div class="bar"><h2 style="flex:1 1 0">⚙ 常用設定</h2><button class="ibtn" data-act="foldall">全部展開／收合</button></div>' +
    sec('data', '資料', '設定只存在這台裝置', '<p class="small">備份檔只含設定（Excel 路徑、辨識方式、預設關係與標籤），不含名片資料。</p><div class="vstack"><button class="btn" data-act="backup">下載設定備份檔</button><button class="btn alt" data-act="restore">從備份檔還原</button><button class="btn red" data-act="wipe">清除全部資料</button></div><input type="file" id="restoreFile" accept=".json,application/json" hidden>') +
    sec('lic', '🔑 登入序號', gateInfo.text.replace(/^✓ /, ''), '<p><span class="lic ' + gateInfo.cls + '">' + esc(gateInfo.text) + '</span></p><div class="vstack"><button class="btn alt" data-act="logout">登出（換一組序號）</button></div>') +
    sec('ai', '🤖 AI 設定', window.TOOL_AI ? TOOL_AI.status() : '', window.TOOL_AI ? TOOL_AI.settingsHTML() : '') +
    sec('view', '顯示', xl ? '大字' : '標準字', '<div class="vstack"><button class="btn' + (xl ? ' alt' : '') + '" data-fontsize="m">標準字</button><button class="btn' + (xl ? '' : ' alt') + '" data-fontsize="xl">大字</button></div>') +
    sec('about', '關於本工具', '', '<p>👤 創作者 Mark Tsai（蔡豐全）<br><a href="manual.html#creator">創作者資料與聯絡方式</a></p><div class="vstack"><a class="btn alt" href="manual.html">📖 操作手冊</a><button class="btn alt" data-act="warn">⚠ 使用警語</button>' +
      (standalone ? '' : '<button class="btn alt" data-act="install">📲 加入主畫面</button>') + '</div><p class="small" style="margin-top:.5rem">訪客數 <img src="' + COUNTER + '" alt="訪客次數" height="20" loading="lazy" style="vertical-align:middle"></p>') +
    '<div class="vstack"><button class="btn" data-act="close">關閉</button></div>');
  var open = lsJson('fold', []);
  document.querySelectorAll('.set-sec').forEach(function(d){ d.open = open.indexOf(d.dataset.sec) >= 0; d.addEventListener('toggle', saveFold); });
  $('restoreFile').addEventListener('change', restoreFile);
  if(window.TOOL_AI) TOOL_AI.bind(function(){ openSettings(); var d = document.querySelector('.set-sec[data-sec="ai"]'); if(d) d.open = true; });
}
function saveFold(){ var o = []; document.querySelectorAll('.set-sec').forEach(function(d){ if(d.open) o.push(d.dataset.sec); }); lsSet('fold', JSON.stringify(o)); }
function applyView(){ document.documentElement.dataset.fsize = lsGet('fsize') === 'xl' ? 'xl' : 'm'; }

/* ---------- 檔案 ---------- */
function restoreFile(ev){
  var f = ev.target.files[0]; if(!f) return;
  var rd = new FileReader();
  rd.onload = function(){
    try{ var j = JSON.parse(rd.result); if(j.app !== 'business-card-scanner' || !j.state || typeof j.state !== 'object') throw 0; var d = defaults(); Object.keys(d).forEach(function(k){ if(j.state[k] !== undefined) d[k] = j.state[k]; }); S = d; save(); closeModal(); render(); ping(true); toast("已還原設定"); }
    catch(e){ toast('這不是名片掃描整理器的備份檔'); }
  };
  rd.readAsText(f);
}

/* ---------- 事件 ---------- */
var ACT = {
  settings:openSettings, close:closeModal, warn:showWarn, print:function(){ window.print(); },
  foldall:function(){ var d = document.querySelectorAll('.set-sec'), any = Array.prototype.some.call(d, function(x){ return !x.open; }); d.forEach(function(x){ x.open = any; }); saveFold(); },
  pickDir:function(){ $('pickDir').click(); }, camera:function(){ $('cam').click(); },
  run:function(){ runQueue(CARDS.filter(function(c){ return c.st === 'wait'; })); },
  rerunAll:function(){ CARDS.forEach(function(c){ c.st = 'wait'; }); ACT.run(); },
  stop:function(){ V.stop = true; setProg('做完這一張就停…'); },
  expand:function(){ S.open = S.open === -2 ? -1 : -2; save(); refresh(); },
  clearAll:function(){ openModal('<h2>清空這一批名片？</h2><p>畫面上的名片和辨識結果會清掉（已寫進 Excel 的不受影響）。</p><div class="vstack"><button class="btn red" data-act="clearYes">確定清空</button><button class="btn alt" data-act="close">取消</button></div>'); },
  clearYes:function(){ CARDS = []; V.prog = ''; closeModal(); refresh(); },
  aiCopy:function(){ copyText(D.aiPrompt(), '已複製提示詞：連同名片照片貼給任何 AI，再把回覆貼回「📥 貼上 AI 回覆」'); },
  ping:function(){ ping(false); },
  pickPath:function(){ var e = $('pathInfo'); if(e) e.textContent = '請到電腦上跳出的「另存新檔」視窗選位置（可能在其他視窗後面）…'; api('/api/pick', {path:S.path}).then(function(j){ if(j.path){ S.path = j.path; save(); $('xPath').value = j.path; } checkPath(); }, function(e){ toast('❌ ' + e.message); }); },
  openDir:function(){ api('/api/open', {path:S.path}).then(function(j){ if(!j.ok) toast('資料夾還不存在，寫入一次後就會建立'); }, function(e){ toast('❌ ' + e.message); }); },
  write:writeExcel, dlx:dlXlsx, dlc:dlCsv,
  qLoad:qLoad, qPickFiles:function(){ $('qPick').click(); }, qPickFolder:function(){ $('qPickDirIn').click(); },
  qPickDir:function(){ toast('請到電腦上跳出的「選擇資料夾」視窗選（可能在其他視窗後面）'); api('/api/pickdir', {folder:S.qDir || dirOf(S.path)}).then(function(j){ if(j.folder){ S.qDir = j.folder; save(); qSrcRefresh(); qLoad(); } }, function(e){ toast('❌ ' + e.message); }); },
  qClear:function(){ Q.recs = []; Q.all = []; Q.files = []; Q.folder = ''; Q.from = ''; Q.res = []; Q.q = ''; Q.flt = {}; qAll(); toast('已清除讀進來的資料（檔案本身不受影響）'); },
  qReset:function(){ Q.q = ''; Q.flt = {}; Q.sort = ''; Q.shown = 50; Q.open = -1; qBarRefresh(); qListRefresh(); },
  qMore:function(){ Q.shown += 50; qListRefresh(); }, qDlx:function(){ qDownload('xlsx'); }, qDlc:function(){ qDownload('csv'); },
  pathAdd:function(){ var p = S.path.trim(); if(!p) return; savePaths(V.server.paths.concat([p]), '已加入常用儲存路徑'); },
  pathDel:function(){ savePaths(V.server.paths.filter(function(x){ return !samePath(x, S.path); }), '已從常用移除（檔案本身不會刪除）'); },
  logout:function(){ closeModal(); gateLogout(); },
  backup:function(){ download('名片掃描整理器設定-' + today() + '.json', JSON.stringify({app:'business-card-scanner', v:1, saved:new Date().toISOString(), state:S}, null, 1), 'application/json'); },
  restore:function(){ $('restoreFile').click(); },
  wipe:function(){ openModal('<h2>清除全部資料？</h2><p>這台裝置上記住的設定（Excel 路徑、辨識方式、AI 金鑰…）都會刪掉，畫面上的名片也會清空。已寫進 Excel 的檔案不受影響。</p><div class="vstack"><button class="btn red" data-act="wipeYes">確定清除</button><button class="btn alt" data-act="close">取消</button></div>'); },
  wipeYes:function(){ ['state', 'ai', 'tab', 'fold', 'fsize'].forEach(lsDel); S = defaults(); CARDS = []; Q.recs = []; Q.all = []; Q.files = []; Q.res = []; closeModal(); render(); ping(true); toast('已清除'); },
  install:function(){
    var m = ios ? '請按 Safari 下方的「分享」圖示，選「加入主畫面」。' : '請按瀏覽器網址列右側的安裝圖示，或右上角選單的「安裝應用程式／加到主畫面」。';
    if(window._dp){ window._dp.prompt(); window._dp.userChoice.then(function(){ window._dp = null; }); }
    else openModal('<h2>📲 加入主畫面</h2><p>' + m + '</p><div class="vstack"><button class="btn" data-act="close">知道了</button></div>');
  }
};
document.addEventListener('click', function(ev){
  var el = ev.target.closest('[data-act],[data-tab],[data-fontsize],[data-open],[data-rot],[data-redo],[data-del],[data-paste],[data-pasteok],[data-qopen],[data-qcopy],[data-qvcf],[data-qreveal],[data-qdir]');
  if(!el){ if(ev.target.id === 'modal') closeModal(); return; }
  var ds = el.dataset;
  if(ds.act){ if(el.tagName === 'A') ev.preventDefault(); if(ACT[ds.act]) ACT[ds.act](); return; }
  if(ds.tab){ V.tab = ds.tab; lsSet('tab', V.tab); document.querySelectorAll('.tabs button').forEach(function(b){ b.setAttribute('aria-selected', b.dataset.tab === V.tab); }); document.querySelectorAll('.panel').forEach(function(s){ s.hidden = s.dataset.p !== V.tab; }); return; }
  if(ds.fontsize){ lsSet('fsize', ds.fontsize); applyView(); openSettings(); return; }
  if(ds.qopen){ var qi = +ds.qopen; Q.open = Q.open === qi ? -1 : qi; qListRefresh(); return; }
  if(ds.qcopy){ var qc = qItem(ds.qcopy); if(qc) copyText(D.contactText(qc.f), '已複製聯絡資料'); return; }
  if(ds.qvcf){ var qv = qItem(ds.qvcf); if(qv){ download((qv.f.name || qv.f.nameEn || qv.f.company || '名片').replace(/[\\/:*?"<>|]/g, '_') + '.vcf', D.vcard(qv.f), 'text/vcard;charset=utf-8'); toast('已下載 vCard，打開它就能存進通訊錄'); } return; }
  if(ds.qreveal){ api('/api/reveal', {path:ds.qreveal}).then(function(j){ if(!j.ok) toast('找不到這個檔案'); }, function(e){ toast('❌ ' + e.message); }); return; }
  if(ds.qdir){ S.qDir = ds.qdir; save(); var qd = $('qDir'); if(qd) qd.value = ds.qdir; qLoad(); return; }
  if(ds.open){ var id = +ds.open; S.open = S.open === id ? -1 : id; refresh(); var a = document.querySelector('[data-card="' + id + '"]'); if(a && S.open === id) a.scrollIntoView({block:'nearest'}); return; }
  var c = cardById(ds.rot || ds.redo || ds.del || ds.paste || ds.pasteok);
  if(!c) return;
  if(ds.rot){ c.rot = (c.rot + 90) % 360; refresh(); return; }
  if(ds.redo){ c.st = 'wait'; runQueue([c]); return; }
  if(ds.del){ CARDS.splice(CARDS.indexOf(c), 1); refresh(); toast('已刪除這張'); return; }
  if(ds.paste){ pasteAi(c.id); return; }
  if(ds.pasteok){
    try{ var j = (window.TOOL_AI ? TOOL_AI.parseJson : JSON.parse)($('pasteBox').value); var keep = {relation:c.f.relation || S.relation, tags:c.f.tags || S.tags}; c.f = fromAi(j); c.f.relation = keep.relation; c.f.tags = keep.tags; c.raw = $('pasteBox').value; c.st = 'done'; c.err = ''; c.saved = ''; closeModal(); refresh(); toast('已套用'); }
    catch(e){ toast('看不懂這段回覆，請貼 AI 回的 JSON'); }
  }
});
document.addEventListener('input', function(ev){
  var t = ev.target, ds = t.dataset;
  if(t.id === 'qInput'){ Q.q = t.value; Q.shown = 50; Q.open = -1; qListRefresh(); return; }
  if(ds.qf !== undefined){ Q.flt[ds.qf] = t.value; Q.shown = 50; Q.open = -1; qListRefresh(); return; }
  if(ds.qsort !== undefined){ Q.sort = t.value; qListRefresh(); return; }
  if(ds.q){ S[ds.q] = t.type === 'checkbox' ? t.checked : t.value.trim(); save(); if(ds.q === 'qMerge'){ Q.open = -1; Q.flt = {}; qBarRefresh(); qListRefresh(); } return; }
  if(t.id === 'pathSel'){ var pl = (V.server && V.server.paths) || [], pv = pl[+t.value]; if(t.value !== '' && pv){ S.path = pv; save(); $('xPath').value = pv; pathsRefresh(); checkPath(); } return; }
  if(ds.s){ S[ds.s] = t.type === 'checkbox' ? t.checked : t.value; save(); if(ds.s === 'path'){ checkPath(); pathsRefresh(); } if(ds.s === 'method') refreshMethod(); return; }
  if(ds.c){ var c = cardById(ds.c); if(c){ c.f[ds.k] = t.value; c.saved = ''; if(t.tagName === 'SELECT') refresh(); } }
});
// 欄位改完（離開）才重算重複與提醒，打字時不重繪，焦點才不會跑掉
document.addEventListener('change', function(ev){
  var t = ev.target;
  if(t.dataset.c && t.tagName === 'INPUT'){ var c = cardById(t.dataset.c); if(c && /mobile|tel|fax/.test(t.dataset.k)){ c.f[t.dataset.k] = D.clean(c.f)[t.dataset.k]; } refreshSoft(); }
  if(t.dataset.s === 'byCat' || t.dataset.s === 'saveImg' || t.dataset.s === 'mode'){ S[t.dataset.s] = t.type === 'checkbox' ? t.checked : t.value; save(); }
  if(t.id === 'pick' || t.id === 'pickDir' || t.id === 'cam'){ addFiles(t.files); t.value = ''; }
  if(t.id === 'qPick' || t.id === 'qPickDirIn'){ qReadFiles(t.files); t.value = ''; }
});
function refreshMethod(){ var h = $('panel-main'); if(h){ var y = window.scrollY; h.innerHTML = mainHTML(); bindDrop(); refresh(); window.scrollTo(0, y); } }
function refreshSoft(){ var y = window.scrollY, a = document.activeElement, id = a && a.id; refresh(); window.scrollTo(0, y); if(id && $(id)) $(id).focus(); }
function bindDrop(){
  var d = $('drop'); if(!d) return;
  ['dragenter', 'dragover'].forEach(function(e){ d.addEventListener(e, function(ev){ ev.preventDefault(); d.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function(e){ d.addEventListener(e, function(ev){ ev.preventDefault(); d.classList.remove('over'); }); });
  d.addEventListener('drop', function(ev){ addFiles(ev.dataTransfer.files); });
}
// 整頁也接受拖放，免得沒丟準就被瀏覽器打開圖片
document.addEventListener('dragover', function(e){ e.preventDefault(); });
document.addEventListener('drop', function(e){ if(!e.target.closest('#drop')){ e.preventDefault(); if(e.dataTransfer && e.dataTransfer.files.length){ if(V.tab === 'query') qReadFiles(e.dataTransfer.files); else addFiles(e.dataTransfer.files); } } });
document.addEventListener('paste', function(e){ var f = Array.prototype.filter.call((e.clipboardData && e.clipboardData.files) || [], function(x){ return /^image\//.test(x.type); }); if(f.length && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) addFiles(f); });
document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && $('modal').classList.contains('show')) closeModal(); if(e.key === 'Enter' && e.target.id === 'qDir'){ e.preventDefault(); qLoad(); } });
window.addEventListener('beforeunload', function(e){ if(CARDS.some(function(c){ return c.st === 'done' && !c.saved; })){ e.preventDefault(); e.returnValue = ''; } });

/* ---------- 跑馬燈（工作區共用公告，不可關） ---------- */
function initMarquee(){
  var URL_ = "https://script.google.com/macros/s/AKfycbwKX0DNNbY8y4nf90BFTHtxgfqJcHHcZasRrgycl4QAe52_hkjMWSkYk4xOsqU-JPCROw/exec";
  var REFRESH = 20 * 60 * 1000, bar = $('marqueeBar'), track = $('marqueeTrack'), lastKey = null;
  function appendText(c, text){ var re = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, li = 0, m; while((m = re.exec(text))){ if(m.index > li) c.appendChild(document.createTextNode(text.slice(li, m.index))); var a = document.createElement('a'); a.href = m[2]; a.textContent = m[1]; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.style.color = 'inherit'; a.style.textDecoration = 'underline'; c.appendChild(a); li = re.lastIndex; } if(li < text.length) c.appendChild(document.createTextNode(text.slice(li))); }
  function renderM(items){
    if(!items || !items.length) return;
    var k = JSON.stringify(items); if(k === lastKey) return; lastKey = k; track.innerHTML = '';
    var fr = document.createDocumentFragment();
    function pass(){ items.forEach(function(it, i){ if(i > 0) fr.appendChild(document.createTextNode('　★　')); appendText(fr, String(it)); }); }
    pass(); fr.appendChild(document.createTextNode('　★　')); pass(); track.appendChild(fr);
    bar.classList.add('show'); document.body.classList.add('has-marquee');
    track.style.animationDuration = Math.max(track.scrollWidth / 2 / 60, 12) + 's';
  }
  function fetchM(){ fetch(URL_, {method:'POST', body:JSON.stringify({serial:''})}).then(function(r){ return r.json(); }).then(function(d){ if(d && Array.isArray(d.marquee) && d.marquee.length){ lsSet('marquee', JSON.stringify(d.marquee)); renderM(d.marquee); } }).catch(function(){}); }
  renderM(lsJson('marquee', [])); fetchM(); setInterval(fetchM, REFRESH);
}

/* ---------- 登入序號閘門（複製自課程招生海報產生器／訓練證書產生器） ----------
   序號在使用者指定的試算表（1lhvn0BuoUsn9XZHus-QPXw3guA6Oipgjy0h_qtOd1vw）分頁「名片掃描整理器」，打綁在那份試算表的專用 Apps Script（gas/，2026-11-29 部署），請求帶 sheet 指定分頁。
   開啟時 fail-closed：驗證沒通過就整個工具都不能用。已登入後每 20 分鐘背景重驗，只有連線失敗或 server_error 不上鎖。
   序號存 businessCardScannerEntrySerial（刻意不用 bcs. 前綴，⚙ 清除全部資料不會登出）。純前端閘門，懂 DevTools 的人可移除遮罩，已知取捨。 */
var LICENSE_CHECK_URL = 'https://script.google.com/macros/s/AKfycbzXbrY6EpZvvi8xIhTS4HA_1YHjBUVt0eSvldLyx29qLg3aAWEgyVciqElMJEWuznPw2w/exec';
var LICENSE_SHEET = '名片掃描整理器';
var SERIAL_KEY = 'businessCardScannerEntrySerial', CLIENT_KEY = 'businessCardScannerEntryClientId', RECHECK_MS = 20 * 60 * 1000;
var FREE_SERIAL = 'FLf9M6zAX8pe';   // 公開在登入頁的免費試用序號；'' 就不顯示
function rawGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
function rawSet(k, v){ try{ localStorage.setItem(k, v); }catch(e){} }
function rawDel(k){ try{ localStorage.removeItem(k); }catch(e){} }
var gateOpen = false, LICINFO = null, gateInfo = {cls:'', text:'尚未驗證'};
var REASON_LABEL = {missing_serial:'請輸入登入序號', serial_not_found:'查無此序號，請確認有沒有打錯', expired:'這組序號已經過期了',
  headcount_exceeded:'這組序號的登入人數已滿，請稍後再試', network_error:'連不上網路，請確認網路後再按一次確認', server_error:'驗證暫時失敗，請等一下再試'};
function clientId(){
  var id = rawGet(CLIENT_KEY);
  if(!id){ id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'c-' + Date.now() + '-' + Math.random().toString(36).slice(2); rawSet(CLIENT_KEY, id); }
  return id;
}
function gateStatus(cls, text){ gateInfo.cls = cls; gateInfo.text = text; var e = $('entryGateStatus'); e.className = 'lic ' + cls; e.textContent = text; }
function gateHead(l){
  var limited = l && typeof l.headcountLimit === 'number', left = limited ? Math.max(l.headcountRemaining || 0, 0) : 0;
  $('entryGateHeadcount').textContent = l && l.reason === 'headcount_exceeded' ? '此序號還可登入 ' + left + ' 人（上限 ' + l.headcountLimit + ' 人）' : '';
}
function checkLicense(serial, attempt, renew){
  attempt = attempt || 1;
  var ctl = window.AbortController ? new AbortController() : null, tm = ctl && setTimeout(function(){ ctl.abort(); }, 20000);
  // Apps Script 不回應 OPTIONS 預檢，所以不設 Content-Type
  return fetch(LICENSE_CHECK_URL, {method:'POST', body:JSON.stringify({serial:serial, sheet:LICENSE_SHEET, clientId:clientId(), renew:!!renew}), signal:ctl ? ctl.signal : undefined}).catch(function(){
    throw new Error(REASON_LABEL.network_error);
  }).then(function(r){ clearTimeout(tm); if(!r.ok) throw new Error(REASON_LABEL.server_error); return r.text(); }).then(function(t){
    var d; try{ d = JSON.parse(t); }catch(e){ d = null; }
    if(!d || typeof d.valid !== 'boolean'){ if(attempt < 3) return checkLicense(serial, attempt + 1, renew); throw new Error(REASON_LABEL.server_error); }
    return d;
  });
}
// 到期日：後端回傳結束日期當天 00:00（台北）的 ISO，當天結束前都有效
function gateExp(l){
  if(!l || !l.expiresAt) return null;
  var e = new Date(l.expiresAt); if(isNaN(e)) return null;
  var end = new Date(e.getFullYear(), e.getMonth(), e.getDate()), t = new Date(), today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  return {text:end.getFullYear() + '/' + (end.getMonth() + 1) + '/' + end.getDate(), left:Math.max(Math.round((end - today) / 86400000), 0)};
}
function showLicTop(){
  var el = $('licTop'); if(!el) return;
  var x = gateExp(LICINFO);
  el.hidden = !gateOpen || !LICINFO; if(el.hidden) return;
  el.className = 'ibtn lictop' + (x && x.left <= 14 ? ' soon' : '');
  el.innerHTML = x ? '🔑 到期 <b>' + x.text + '</b><small>（還有 ' + x.left + ' 天）</small>' : '🔑 序號有效';
}
function gateUnlock(l){
  LICINFO = l; var x = gateExp(l);
  gateStatus('ok', '✓ 序號有效' + (x ? '，可以用到 ' + x.text + '（還有 ' + x.left + ' 天）' : '')); gateHead(l);
  $('entryGate').classList.add('hidden');
  var first = !gateOpen; gateOpen = true; showLicTop();
  if(first && !lsGet('warnSeen')){ lsSet('warnSeen', '1'); showWarn(); }   // 首訪警語在第一次解鎖後才跳
}
function gateLock(text, l, hint){   // hint＝還沒按確認的提示（灰字），不是錯誤
  gateOpen = false; LICINFO = null; showLicTop();
  if(hint) gateStatus('', text); else gateStatus('bad', '✗ ' + text); gateHead(l && l.reason === 'headcount_exceeded' ? l : null);
  closeModal(); $('entryGate').classList.remove('hidden');
}
function gateRun(serial, renew){
  if(!serial){ gateLock(REASON_LABEL.missing_serial); return Promise.resolve(); }
  return checkLicense(serial, 1, renew).then(function(l){
    if(l.valid) gateUnlock(l);
    else if(l.reason === 'server_error' && gateOpen) return;
    else gateLock(REASON_LABEL[l.reason] || l.message || '序號驗證失敗', l);
  }).catch(function(e){ if(!gateOpen) gateLock(e.message); });
}
function gateLogout(){
  var s = rawGet(SERIAL_KEY);
  if(s && navigator.sendBeacon){ try{ navigator.sendBeacon(LICENSE_CHECK_URL, new Blob([JSON.stringify({serial:s, sheet:LICENSE_SHEET, clientId:clientId(), release:true})], {type:'text/plain'})); }catch(e){} }
  rawDel(SERIAL_KEY); $('entryGateSerial').value = ''; gateLock('已登出，請輸入登入序號', null, true);
}
function initGate(){
  var input = $('entryGateSerial'), btn = $('btnEntryGateConfirm');
  function mask(hide){ var t = $('btnEntryGateToggle'); input.type = hide ? 'password' : 'text'; t.textContent = hide ? '👁 顯示' : '🙈 隱藏'; t.setAttribute('aria-pressed', String(!hide)); }
  btn.onclick = function(){ var s = input.value.trim(); rawSet(SERIAL_KEY, s); mask(true); gateStatus('', '驗證中…'); gateRun(s, false); };
  input.addEventListener('keydown', function(e){ if(e.key === 'Enter') btn.click(); });
  $('btnEntryGateToggle').onclick = function(){ mask(input.type === 'text'); };
  if(FREE_SERIAL){
    $('gateFreeCode').textContent = FREE_SERIAL;
    $('btnGateFree').onclick = function(){ input.value = FREE_SERIAL; btn.click(); };
    $('btnGateFreeCopy').onclick = function(){ var b = this; function done(){ b.textContent = '已複製 ✓'; setTimeout(function(){ b.textContent = '複製序號'; }, 2000); } if(navigator.clipboard) navigator.clipboard.writeText(FREE_SERIAL).then(done, done); else done(); };
  } else $('gateFree').hidden = true;
  input.value = rawGet(SERIAL_KEY) || '';
  if(input.value){ gateStatus('', '驗證中…'); gateRun(input.value, false); } else gateLock(FREE_SERIAL ? '請輸入登入序號，或用下面的免費試用序號' : '請輸入登入序號', null, true);
  setInterval(function(){ var s = rawGet(SERIAL_KEY); if(s && gateOpen) gateRun(s, true); }, RECHECK_MS);
}
/* ---------- 啟動 ---------- */
window.addEventListener('beforeinstallprompt', function(e){ e.preventDefault(); window._dp = e; });
if('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('service-worker.js').catch(function(){});
(function(){ if(!window.TOOL_WATERMARK) return; var w = document.createElement('div'); w.id = 'pdfWatermark'; w.setAttribute('aria-hidden', 'true'); w.innerHTML = '<img alt="" src="' + window.TOOL_WATERMARK + '">'; document.body.appendChild(w); })();
applyView(); render(); initMarquee(); ping(true);
initGate();
// 測試掛鉤
window._tool = {render:render, get S(){ return S; }, get V(){ return V; }, get CARDS(){ return CARDS; }, addFiles:addFiles, recognize:recognize, refresh:refresh, ping:ping};
})();

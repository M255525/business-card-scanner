/* 名片掃描整理器：解析與分類引擎（瀏覽器 window.BCS，node 可 require）
   純函式、不碰 DOM。OCR 出來的文字 → 拆成欄位 → 判斷產業類別 → 去重鍵 → Excel 列。
   改了這支檔案跑 node tools/test_engine.mjs */
(function(root){
'use strict';

// Excel 欄位（順序就是 Excel 的欄位順序；server.py 也用這份）
var FIELDS = [
  ['name', '姓名'], ['nameEn', '英文姓名'], ['company', '公司／單位'], ['title', '職稱'], ['dept', '部門'],
  ['mobile', '手機'], ['tel', '電話'], ['ext', '分機'], ['fax', '傳真'], ['email', 'Email'], ['web', '網址'],
  ['address', '地址'], ['taxId', '統一編號'], ['line', 'LINE ID'], ['category', '產業類別'], ['relation', '關係'],
  ['tags', '標籤'], ['note', '備註']
];
var KEYS = FIELDS.map(function(f){ return f[0]; });

// 產業類別：依公司名稱＋職稱＋全文關鍵字計分（自訂經驗法則，可在畫面上改）
var CATS = [
  ['科技資訊', ['科技', '資訊', '電腦', '軟體', '網路', '數位', '雲端', '電子', '半導體', '通訊', '智慧', '系統', 'AI', '人工智慧', '資安', '工程師', 'Tech', 'Software', 'Digital', 'Data', 'IT']],
  ['製造工業', ['工業', '製造', '機械', '精密', '工廠', '五金', '塑膠', '金屬', '化工', '紡織', '材料', '模具', '鋼鐵', '零件', '廠']],
  ['金融保險', ['銀行', '金控', '證券', '保險', '人壽', '產險', '投信', '投顧', '期貨', '信託', '理財', '財務顧問', 'Bank', 'Insurance', 'Securities']],
  ['餐飲食品', ['餐飲', '餐廳', '食品', '咖啡', '烘焙', '麵包', '茶', '飲料', '小吃', '廚房', '料理', '便當', '甜點', '餐酒', 'Cafe', 'Coffee', 'Restaurant', 'Food', 'Bakery']],
  ['零售電商', ['零售', '百貨', '商行', '商店', '門市', '電商', '購物', '超市', '量販', '批發', '貿易', '進出口', '選物', 'Shop', 'Store', 'Trading']],
  ['教育培訓', ['大學', '學校', '學院', '國小', '國中', '高中', '補習', '教育', '培訓', '訓練', '學苑', '書院', '教授', '講師', '老師', '校長', 'University', 'School', 'Academy', 'Education']],
  ['政府機關', ['政府', '市政府', '縣政府', '公所', '部', '署', '局', '處', '委員會', '議會', '國軍', '警察', '戶政', '地政', '稅務']],
  ['醫療健康', ['醫院', '診所', '醫療', '醫學', '藥局', '藥品', '生技', '生醫', '牙醫', '中醫', '復健', '護理', '長照', '健康', '醫師', '藥師', 'Clinic', 'Hospital', 'Medical', 'Pharma']],
  ['營建不動產', ['建設', '營造', '建築', '不動產', '房屋', '地產', '室內設計', '裝修', '工程行', '土木', '仲介', '物業']],
  ['設計媒體', ['設計', '廣告', '行銷', '傳播', '媒體', '影像', '攝影', '印刷', '出版', '文創', '藝術', '影視', '公關', 'Design', 'Media', 'Studio', 'Marketing']],
  ['專業服務', ['顧問', '管理顧問', '會計師', '事務所', '律師', '法律', '代書', '記帳', '人力', '企管', '專利', '商標', 'Consulting', 'Law', 'CPA']],
  ['物流運輸', ['物流', '運輸', '貨運', '快遞', '倉儲', '航運', '海運', '空運', '報關', '交通', '客運', 'Logistics', 'Express', 'Shipping']],
  ['旅遊觀光', ['旅行社', '旅遊', '觀光', '飯店', '酒店', '旅館', '民宿', '渡假', '休閒', 'Hotel', 'Travel', 'Resort']],
  ['非營利組織', ['協會', '學會', '基金會', '公會', '商會', '社團', '工會', '聯合會', '促進會', 'Association', 'Foundation']],
  ['其他', []]
];
var RELATIONS = ['客戶', '潛在客戶', '廠商', '合作夥伴', '同業', '政府單位', '朋友', '其他'];

var COMPANY_RE = /(股份有限公司|有限公司|公司|企業社|企業|工作室|商行|商號|事務所|銀行|醫院|診所|大學|學院|學校|協會|學會|基金會|公會|商會|集團|工廠|實業|國際|科技|建設|旅行社|飯店|酒店|中心|市政府|縣政府|公所|委員會|Co\.?,?\s*Ltd|Ltd\.?|Inc\.?|Corp\.?|Corporation|Company|LLC|Group|Studio|University|Hospital|Bank)/i;
var TITLE_WORDS = ['董事長', '副董事長', '總經理', '副總經理', '執行長', '營運長', '財務長', '技術長', '總裁', '副總裁', '總監', '副總', '協理', '經理', '副理', '襄理', '課長', '組長', '處長', '科長', '主任', '主管', '店長', '負責人', '創辦人', '共同創辦人', '合夥人', '董事', '監事', '理事長', '理事', '秘書長', '專員', '業務', '業務代表', '工程師', '設計師', '研究員', '顧問', '講師', '教授', '副教授', '助理教授', '老師', '校長', '院長', '醫師', '藥師', '護理師', '律師', '會計師', '建築師', '助理', '秘書', '會計', '行政', '主廚', '經紀人', '代表', '特助', '專案經理',
  'CEO', 'CTO', 'CFO', 'COO', 'CMO', 'President', 'Vice President', 'VP', 'Director', 'Manager', 'Engineer', 'Designer', 'Consultant', 'Sales', 'Founder', 'Co-Founder', 'Partner', 'Assistant', 'Specialist', 'Supervisor', 'Professor', 'Owner', 'Chairman', 'Representative', 'Officer', 'Lead', 'Head'];
var DEPT_RE = /^[一-鿿 A-Za-z&]{1,12}(部|課|組|處|室|中心|事業群|事業部|分公司|分行|營業所|門市|研究所|系|科)$/;
var SURNAMES = '王李張劉陳楊黃趙吳周徐孫馬朱胡郭何高林羅鄭梁謝宋唐許韓馮鄧曹彭曾蕭田董袁潘于蔣蔡余杜葉程蘇魏呂丁任沈姚盧姜崔鍾譚陸汪范金石廖賈夏韋付方白鄒孟熊秦邱江尹薛閻段雷侯龍史陶黎賀顧毛郝龔邵萬錢嚴覃武戴莫孔向湯柯游詹賴洪施翁簡甘温溫涂巫鄞紀卓藍古褚連傅莊阮童康歐留辜粘邢官伍凌連塗利翟車殷'.split('');
var COMPOUND = ['歐陽', '司馬', '諸葛', '上官', '張簡', '范姜', '東方', '夏侯', '皇甫', '尉遲', '公孫', '慕容', '長孫', '令狐', '端木'];

function s(v){ return v == null ? '' : String(v); }
// 全形英數 → 半形；OCR 常把中文字拆成「王 小 明」→ 黏回去
function normText(t){
  t = s(t).replace(/[！-～]/g, function(c){ return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/　/g, ' ').replace(/\r/g, '');
  t = t.replace(/([㐀-鿿])[ \t]+(?=[㐀-鿿])/g, '$1');
  t = t.replace(/([㐀-鿿])[ \t]+(?=\d)/g, '$1').replace(/(\d)[ \t]+(?=[㐀-鿿])/g, '$1');
  t = t.replace(/[|｜¦]/g, ' ').replace(/[ \t]{2,}/g, ' ');
  return t.split('\n').map(function(l){ return l.trim(); }).filter(Boolean).join('\n');
}
function digits(v){ return s(v).replace(/\D/g, ''); }

// 電話號碼整理成台灣常見寫法：0912-345-678、02-2345-6789、(04)2345-6789 → 04-2345-6789、+886 → 0
function fmtPhone(v){
  var raw = s(v).trim(); if(!raw) return '';
  var intl = /^\+(?!886)/.test(raw.replace(/\s/g, ''));
  var d = digits(raw);
  if(intl) return raw.replace(/\s+/g, ' ');
  if(/^886/.test(d)) d = '0' + d.slice(3);
  if(/^8869/.test(digits(raw))) d = '0' + digits(raw).slice(3);
  if(/^0800\d{6}$/.test(d)) return '0800-' + d.slice(4, 7) + '-' + d.slice(7);
  if(/^09\d{8}$/.test(d)) return d.slice(0, 4) + '-' + d.slice(4, 7) + '-' + d.slice(7);
  if(/^0(2|3|4|5|6|7|8)\d{7,8}$/.test(d)){
    var ac = /^0(37|49|82|89|826|836)/.test(d) ? (d.slice(0, 4) === '0826' || d.slice(0, 4) === '0836' ? 4 : 3) : 2;
    if(/^049/.test(d) || /^037/.test(d) || /^089/.test(d) || /^082/.test(d)) ac = 3;
    return d.slice(0, ac) + '-' + d.slice(ac, d.length - 4) + '-' + d.slice(-4);
  }
  return raw.replace(/\s+/g, ' ');
}
function isMobile(d){ return /^09\d{8}$/.test(d) || /^8869\d{8}$/.test(d); }

var PHONE_RE = /(\+?886[\s-]?\(?0?\)?[\s-]?\d[\d\s-]{6,12}\d|\(?0\d{1,3}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}|09\d{2}[\s-]?\d{3}[\s-]?\d{3}|0800[\s-]?\d{3}[\s-]?\d{3})/g;
var EMAIL_RE = /[A-Za-z0-9._%+-]+\s?@\s?[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
var WEB_RE = /((https?:\/\/)?(www\.)?[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.(com|net|org|tw|io|co|biz|info|edu|gov|shop|store|ai|app|me|cc)(\.[a-z]{2})?(\/[^\s，,]*)?)/i;

function labelOf(line){
  var l = line.replace(/\s/g, '');
  if(/^(手機|行動|行動電話|Mobile|Mob|Cell|M)[:：.]?/i.test(l) || /(手機|行動電話|Mobile|Cell)/i.test(l)) return 'mobile';
  if(/(傳真|Fax|^F[:：.])/i.test(l)) return 'fax';
  if(/(電話|Tel|Phone|^T[:：.]|^O[:：.]|Office)/i.test(l)) return 'tel';
  return '';
}

// 主解析：OCR 文字 → 欄位
function parse(text){
  var r = {}; KEYS.forEach(function(k){ r[k] = ''; });
  var lines = normText(text).split('\n'), used = [], rest = [];
  var phones = {mobile:[], tel:[], fax:[]};
  lines.forEach(function(line, i){
    var l = line, hit = false;
    // Email
    var em = l.match(EMAIL_RE);
    if(em && !r.email){ r.email = em[0].replace(/\s/g, '').replace(/[.,;]+$/, '').toLowerCase(); l = l.replace(em[0], ' '); hit = true; }
    // 統一編號
    var tx = l.match(/(統一編號|統編|統一編碼|Tax\s*ID|VAT)\s*[:：]?\s*(\d{8})/i);
    if(tx){ r.taxId = tx[2]; l = l.replace(tx[0], ' '); hit = true; }
    // LINE
    var ln = l.match(/LINE\s*(ID)?\s*[:：]\s*([@A-Za-z0-9._-]{2,30})/i);
    if(ln){ r.line = ln[2]; l = l.replace(ln[0], ' '); hit = true; }
    // 網址
    if(!r.web){ var wb = l.match(WEB_RE); if(wb && !/@/.test(wb[0]) && !EMAIL_RE.test(line.slice(Math.max(0, line.indexOf(wb[0]) - 30), line.indexOf(wb[0]) + wb[0].length + 1))){ r.web = wb[0].replace(/[.,;]+$/, ''); l = l.replace(wb[0], ' '); hit = true; } }
    // 電話（可能一行好幾支，各自看前面的標籤）
    var lab = labelOf(l), m, segs = [];
    PHONE_RE.lastIndex = 0;
    while((m = PHONE_RE.exec(l))){ segs.push({v:m[0], at:m.index}); }
    if(segs.length){
      segs.forEach(function(sg, j){
        var before = l.slice(j ? segs[j - 1].at + segs[j - 1].v.length : 0, sg.at);
        var lb = labelOf(before) || (j === 0 ? lab : '');
        var d = digits(sg.v);
        if(d.length < 8) return;
        var kind = lb || (isMobile(d) ? 'mobile' : 'tel');
        if(kind === 'tel' && isMobile(d) && !lb) kind = 'mobile';
        phones[kind].push(sg.v);
      });
      var ex = l.match(/(分機|ext\.?|Ext\.?|#)\s*(\d{1,6})/);
      if(ex && !r.ext) r.ext = ex[2];
      hit = true;
      l = '';
    }
    // 地址
    var al = l.replace(/^(地址|住址|Add(ress)?|A)\s*[:：.]\s*/i, '');
    if(!r.address && (/^(地址|住址|Add)/i.test(l.replace(/\s/g, '')) || /([縣市].{0,8}[鄉鎮市區].{0,20}([路街道巷弄]|大道).{0,12}號)|(\d{3,6}\s*[一-鿿]{2}[縣市])|(([路街]|大道).{0,6}段.{0,10}號)/.test(al) || /\b(Rd|Road|St|Street|Dist|District|City|Taiwan)\b.*\d|\d.*\b(Rd|Road|St\.|Street|Sec\.|Dist\.|City)\b/i.test(al))){
      r.address = al.replace(/^(地址|住址)\s*/, '').trim(); l = ''; hit = true;
    }
    if(l.replace(/[\s:：.,\-_]/g, '').length) rest.push({t:l.replace(/^[\s:：.,\-_]+|[\s:：.,\-_]+$/g, ''), i:i, raw:line});
    used.push(hit);
  });
  r.mobile = uniq(phones.mobile.map(fmtPhone)).join(' / ');
  r.tel = uniq(phones.tel.map(fmtPhone)).join(' / ');
  r.fax = uniq(phones.fax.map(fmtPhone)).join(' / ');

  // 剩下的文字：公司、職稱、部門、姓名
  var left = [];
  rest.forEach(function(x){
    var t = x.t;
    if(!r.company && COMPANY_RE.test(t) && t.length >= 3 && !/^[一-鿿]{2,4}$/.test(t) || (r.company && /^[A-Z0-9][A-Za-z0-9&.,' -]+(Co\.?,?\s*Ltd\.?|Inc\.?|Corp\.?|Corporation|Company|LLC)\.?$/i.test(t) && !r.companyEn)){
      if(!r.company){ r.company = t; return; }
      if(/[A-Za-z]/.test(t) && !/[一-鿿]/.test(t)){ r.companyEn = t; return; }
    }
    left.push(x);
  });
  var left2 = [];
  left.forEach(function(x){
    var t = x.t;
    // 「王小明 總經理」「總經理 王小明」同一行
    var nt = splitNameTitle(t);
    if(nt){ if(!r.name) r.name = nt.name; if(!r.title) r.title = nt.title; if(nt.dept && !r.dept) r.dept = nt.dept; return; }
    if(isTitle(t) && !r.title){ var dp = splitDeptTitle(t); if(dp){ if(!r.dept) r.dept = dp.dept; r.title = dp.title; } else r.title = t; return; }
    if(isTitle(t) && r.title && /[A-Za-z]/.test(t) && !/[一-鿿]/.test(t)){ r.note = addNote(r.note, t); return; }
    if(DEPT_RE.test(t.replace(/\s/g, '')) && !r.dept && !looksName(t)){ r.dept = t; return; }
    left2.push(x);
  });
  left2.forEach(function(x){
    var t = x.t;
    if(!r.name && looksName(t)){ r.name = t.replace(/\s/g, ''); return; }
    if(!r.nameEn && /^[A-Z][a-zA-Z'-]+(\s[A-Z]\.?)?(\s[A-Z][a-zA-Z'-]+){1,2}$/.test(t) && !COMPANY_RE.test(t) && !isTitle(t)){ r.nameEn = t; return; }
    if(!r.nameEn && /^[A-Z][A-Z'-]+(\s[A-Z][A-Z'-]+){1,2}$/.test(t) && !COMPANY_RE.test(t) && !isTitle(t)){ r.nameEn = t.toLowerCase().replace(/\b[a-z]/g, function(c){ return c.toUpperCase(); }); return; }
    if(!r.company && /[一-鿿]{3,}/.test(t) && t.length <= 25 && !r._compGuess){ r._compGuess = t; return; }
    r.note = addNote(r.note, t);
  });
  // 沒找到中文姓名：試著從還沒用掉的短字串裡挑（姓氏表）
  if(!r.company && r._compGuess) r.company = r._compGuess;
  else if(r._compGuess) r.note = addNote(r.note, r._compGuess);
  delete r._compGuess;
  if(r.companyEn){ r.note = addNote('英文公司名：' + r.companyEn, r.note); }
  delete r.companyEn;
  r.category = classify(r, text);
  return r;
}
function addNote(n, t){ return n ? n + '；' + t : t; }
function uniq(a){ var o = []; a.forEach(function(x){ if(x && o.indexOf(x) < 0) o.push(x); }); return o; }
function isTitle(t){
  var c = t.replace(/\s/g, '');
  if(c.length > 18) return false;
  return TITLE_WORDS.some(function(w){ return /^[A-Za-z]/.test(w) ? new RegExp('\\b' + w.replace(/[-]/g, '\\-') + '\\b', 'i').test(t) : c.indexOf(w) >= 0 && c.length <= w.length + 8; });
}
function looksName(t){
  var c = t.replace(/\s/g, '');
  if(!/^[一-鿿]{2,4}$/.test(c)) return false;
  if(COMPANY_RE.test(c) || isTitle(c) || DEPT_RE.test(c)) return false;
  if(COMPOUND.some(function(x){ return c.indexOf(x) === 0; })) return true;
  return SURNAMES.indexOf(c[0]) >= 0;
}
function splitDeptTitle(t){
  var c = t.replace(/\s/g, ''), m = c.match(/^(.{1,12}?(部|課|組|處|室|中心|事業群))(.+)$/);
  if(m && isTitle(m[3]) && DEPT_RE.test(m[1])) return {dept:m[1], title:m[3]};
  var p = t.split(/\s+/);
  if(p.length === 2 && DEPT_RE.test(p[0]) && isTitle(p[1])) return {dept:p[0], title:p[1]};
  return null;
}
function splitNameTitle(t){
  var p = t.split(/\s+/).filter(Boolean);
  if(p.length >= 2){
    if(looksName(p[0]) && isTitle(p.slice(1).join(' '))){ var rest = p.slice(1).join(' '), dt = splitDeptTitle(rest); return dt ? {name:p[0], title:dt.title, dept:dt.dept} : {name:p[0], title:rest}; }
    if(looksName(p[p.length - 1]) && isTitle(p.slice(0, -1).join(' '))) return {name:p[p.length - 1], title:p.slice(0, -1).join(' ')};
  }
  // 沒空白：「王小明總經理」
  var c = t.replace(/\s/g, '');
  if(/^[一-鿿]{4,12}$/.test(c)){
    for(var n = 3; n >= 2; n--){
      var nm = c.slice(0, n), tt = c.slice(n);
      if(looksName(nm) && TITLE_WORDS.indexOf(tt) >= 0) return {name:nm, title:tt};
    }
    // OCR 常把姓氏認錯（王→生），姓氏表對不到：後面剛好是完整職稱、前面 2～4 個中文字就當姓名
    for(var k = 2; k <= 4; k++){
      var nm2 = c.slice(0, k), tt2 = c.slice(k);
      if(TITLE_WORDS.indexOf(tt2) >= 0 && !COMPANY_RE.test(nm2) && !DEPT_RE.test(nm2) && !isTitle(nm2)) return {name:nm2, title:tt2};
    }
  }
  return null;
}

// 產業類別：公司名稱命中權重 3、職稱 2、其他文字 1；平手取清單前面的
function classify(r, text){
  var comp = s(r.company), title = s(r.title) + ' ' + s(r.dept), all = s(text) + ' ' + s(r.email) + ' ' + s(r.web);
  var best = '其他', bs = 0;
  CATS.forEach(function(c){
    var sc = 0;
    c[1].forEach(function(w){
      var re = /^[A-Za-z]+$/.test(w) ? new RegExp('\\b' + w + '\\b', 'i') : null;
      var has = function(x){ return re ? re.test(x) : x.indexOf(w) >= 0; };
      // 單字的「部署局處廠」只看公司名稱結尾，避免「業務部」被當政府
      if(w.length === 1){ if(new RegExp(w + '$').test(comp.replace(/\s/g, ''))) sc += 3; return; }
      if(has(comp)) sc += 3; else if(has(title)) sc += 2; else if(has(all)) sc += 1;
    });
    if(/\.gov\.tw/i.test(all) && c[0] === '政府機關') sc += 4;
    if(/\.edu\.tw/i.test(all) && c[0] === '教育培訓') sc += 4;
    if(/\.org\.tw/i.test(all) && c[0] === '非營利組織') sc += 2;
    if(sc > bs){ bs = sc; best = c[0]; }
  });
  return best;
}
var CAT_NAMES = CATS.map(function(c){ return c[0]; });

// 去重鍵：Email → 手機 → 姓名＋公司
function dupKey(r){
  var e = s(r.email).trim().toLowerCase(); if(e) return 'e:' + e;
  var m = digits(s(r.mobile).split('/')[0]); if(m.length >= 9) return 'm:' + m.replace(/^886/, '0');
  var n = s(r.name).replace(/\s/g, ''), c = s(r.company).replace(/\s/g, '');
  if(n) return 'n:' + n + '|' + c;
  return '';
}
// 一批名片裡找重複（回傳每張的第一個同鍵索引，沒有重複是 -1）
function findDupes(list){
  var seen = {};
  return list.map(function(r, i){ var k = dupKey(r); if(!k) return -1; if(k in seen) return seen[k]; seen[k] = i; return -1; });
}
// 欄位完整度提醒
function check(r){
  var w = [];
  if(!s(r.name).trim() && !s(r.nameEn).trim()) w.push('沒有姓名');
  if(!s(r.company).trim()) w.push('沒有公司');
  if(!s(r.mobile).trim() && !s(r.tel).trim() && !s(r.email).trim()) w.push('沒有任何聯絡方式');
  if(s(r.email) && !/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(s(r.email).trim())) w.push('Email 格式怪怪的');
  if(s(r.taxId) && !validTaxId(r.taxId)) w.push('統編檢查碼不符');
  return w;
}
// 統一編號檢查碼（財政部 2023 起的新規則：可被 5 整除；舊規則 10 也會通過）
function validTaxId(v){
  var d = digits(v); if(d.length !== 8) return false;
  var w = [1, 2, 1, 2, 1, 2, 4, 1], sum = 0;
  for(var i = 0; i < 8; i++){ var p = +d[i] * w[i]; sum += Math.floor(p / 10) + p % 10; }
  if(sum % 5 === 0) return true;
  return d[6] === '7' && (sum + 1) % 5 === 0;
}
// 整理一張卡的欄位（AI 回傳或使用者亂打都先過這裡）
function clean(x, fallbackCat){
  var r = {}; x = x || {};
  KEYS.forEach(function(k){ var v = x[k]; if(Array.isArray(v)) v = v.join(' / '); r[k] = s(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300); });
  ['mobile', 'tel', 'fax'].forEach(function(k){ if(r[k]) r[k] = uniq(r[k].split(/\s*[\/;,、]\s*/).map(fmtPhone)).join(' / '); });
  if(r.email) r.email = r.email.replace(/\s/g, '').toLowerCase();
  r.ext = digits(r.ext).slice(0, 6);
  if(r.taxId) r.taxId = digits(r.taxId).slice(0, 8);
  if(CAT_NAMES.indexOf(r.category) < 0) r.category = fallbackCat && CAT_NAMES.indexOf(fallbackCat) >= 0 ? fallbackCat : classify(r, '');
  return r;
}
// AI 看圖的提示詞（要求 JSON、不准猜）
function aiPrompt(){
  return '你是名片資料整理助手。請讀這張名片圖片，把上面「實際印出來的文字」整理成 JSON，不要猜測或補上名片上沒有的資料，看不清楚的欄位留空字串。\n' +
    '欄位：' + FIELDS.filter(function(f){ return ['relation', 'tags', 'category'].indexOf(f[0]) < 0; }).map(function(f){ return f[0] + '（' + f[1] + '）'; }).join('、') + '。\n' +
    '規則：電話保留原本數字；多支電話用「 / 」分隔；手機是 09 開頭；ext 只放分機數字；英文公司名、標語、服務項目等其他文字放 note。只回傳 JSON 物件，不要其他說明。';
}
// 給 Excel 的一列
function toRow(r){ return KEYS.map(function(k){ return s(r[k]); }); }

/* ---------- 查詢名片：讀資料夾裡的 Excel／CSV（表格 → 名片紀錄 → 搜尋） ---------- */
// 表頭別名（本工具寫出來的表頭＋常見的手動整理表頭；比對前去空白、全形轉半形、轉小寫）
var HEAD_ALIAS = {
  name:['姓名', '名字', '聯絡人', '中文姓名', 'name'], nameEn:['英文姓名', '英文名', 'englishname'],
  company:['公司／單位', '公司/單位', '公司', '公司名稱', '單位', '機構', '服務單位', 'company'], title:['職稱', '職位', '頭銜', 'title', 'jobtitle'],
  dept:['部門', 'department'], mobile:['手機', '行動電話', '手機號碼', 'mobile', 'cell'], tel:['電話', '公司電話', '市話', '聯絡電話', 'tel', 'phone'],
  ext:['分機', 'ext'], fax:['傳真', 'fax'], email:['email', 'e-mail', '電子郵件', '信箱', '電子信箱', 'mail'], web:['網址', '網站', 'web', 'website', 'url'],
  address:['地址', '公司地址', 'address'], taxId:['統一編號', '統編'], line:['lineid', 'line'], category:['產業類別', '產業', '類別', '行業'],
  relation:['關係'], tags:['標籤', 'tag', 'tags'], note:['備註', '說明', 'note', 'memo'],
  _img:['名片圖檔'], _created:['建立時間', '掃描日期', '建立日期'], _updated:['更新時間'], _no:['編號', '序號', 'no']
};
function headKey(h){
  var t = normText(s(h)).replace(/\s/g, '').toLowerCase();
  for(var k in HEAD_ALIAS) if(HEAD_ALIAS[k].some(function(a){ return a.replace(/\s/g, '').toLowerCase() === t; })) return k;
  return '';
}
// 一張活頁簿要讀哪些工作表：有「名片總表」只讀它（類別-○○ 是重複的副本）；否則跳過分類統計與類別-○○
function pickSheets(names){
  if(names.indexOf('名片總表') >= 0) return ['名片總表'];
  return names.filter(function(n){ return n !== '分類統計' && !/^類別-/.test(n); });
}
// 表格（二維陣列）→ 名片紀錄；表頭在前 5 列中，至少要認得 2 個欄位才算名片表
function tableToRecords(rows, src){
  rows = rows || []; var hi = -1, map = null;
  for(var i = 0; i < Math.min(5, rows.length); i++){
    var m = (rows[i] || []).map(headKey), known = m.filter(function(k){ return k && k[0] !== '_'; });
    if(known.length >= 2 && (m.indexOf('name') >= 0 || m.indexOf('company') >= 0 || m.indexOf('email') >= 0)){ hi = i; map = m; break; }
  }
  if(hi < 0) return {ok:false, recs:[]};
  var head = rows[hi].map(function(h){ return s(h).trim(); }), recs = [];
  for(var r = hi + 1; r < rows.length; r++){
    var row = rows[r] || [], f = {}, extra = {}, meta = {}, any = false;
    KEYS.forEach(function(k){ f[k] = ''; });
    row.forEach(function(v, ci){
      v = s(v).trim(); if(!v) return;
      var k = map[ci];
      if(!k){ if(head[ci]) extra[head[ci]] = v; return; }
      if(k[0] === '_'){ meta[k.slice(1)] = v; return; }
      f[k] = f[k] ? f[k] + ' / ' + v : v; any = true;
    });
    if(!any) continue;
    if(CAT_NAMES.indexOf(f.category) < 0 && !f.category) f.category = classify(f, '');
    recs.push({f:f, extra:extra, img:meta.img || '', created:meta.created || '', updated:meta.updated || '', src:[{file:(src && src.file) || '', sheet:(src && src.sheet) || '', row:r + 1}]});
  }
  return {ok:true, recs:recs};
}
// 同一個人（dupKey 相同）出現在好幾個檔：合併成一筆，空欄位用後面的補，來源全部留著
function mergeRecords(list){
  var out = [], idx = {};
  list.forEach(function(x){
    var k = dupKey(x.f);
    if(!k || !(k in idx)){ if(k) idx[k] = out.length; out.push({f:Object.assign({}, x.f), extra:Object.assign({}, x.extra), img:x.img, created:x.created, updated:x.updated, src:x.src.slice()}); return; }
    var o = out[idx[k]];
    KEYS.forEach(function(kk){ if(!o.f[kk] && x.f[kk]) o.f[kk] = x.f[kk]; });
    Object.keys(x.extra).forEach(function(e){ if(!o.extra[e]) o.extra[e] = x.extra[e]; });
    if(!o.img) o.img = x.img;
    o.src = o.src.concat(x.src);
  });
  return out;
}
// 搜尋用的正規化：全形轉半形、去空白、小寫
function qnorm(t){ return normText(s(t)).replace(/\s/g, '').toLowerCase(); }
function recText(x){ return qnorm(KEYS.map(function(k){ return x.f[k]; }).join('\n') + '\n' + Object.keys(x.extra || {}).map(function(e){ return x.extra[e]; }).join('\n')); }
function recDigits(x){ return ['mobile', 'tel', 'fax', 'taxId', 'ext', 'line'].map(function(k){ return digits(x.f[k]); }).join('|'); }
// 關鍵字以空白分開、全部都要符合；純數字（≥3 碼）也比對電話去掉符號後的數字，打 0912345678 找得到 0912-345-678
function half(t){ return s(t).replace(/[！-～]/g, function(c){ return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/　/g, ' '); }
function qTokens(q){ return half(q).split(/[\s,，、]+/).map(function(t){ return t.toLowerCase(); }).filter(Boolean); }
function matchRec(x, toks, flt){
  flt = flt || {};
  if(flt.category && x.f.category !== flt.category) return false;
  if(flt.relation && x.f.relation !== flt.relation) return false;
  if(flt.tag && s(x.f.tags).split(/\s*[,，、;；\/]\s*/).indexOf(flt.tag) < 0) return false;
  if(flt.file && !x.src.some(function(z){ return z.file === flt.file; })) return false;
  if(!toks || !toks.length) return true;
  var t = x._t || (x._t = recText(x)), d = x._d || (x._d = recDigits(x));
  return toks.every(function(k){ var kd = k.replace(/[-\s()+]/g, ''); return t.indexOf(k) >= 0 || (/^\d{3,}$/.test(kd) && (d.indexOf(kd) >= 0 || d.indexOf(kd.replace(/^886/, '0')) >= 0)); });
}
function search(list, q, flt){ var toks = qTokens(q); return list.filter(function(x){ return matchRec(x, toks, flt); }); }
// 篩選用的選項（只列資料裡真的有的）
function facets(list){
  var c = {}, r = {}, t = {}, f = {};
  list.forEach(function(x){
    if(x.f.category) c[x.f.category] = (c[x.f.category] || 0) + 1;
    if(x.f.relation) r[x.f.relation] = (r[x.f.relation] || 0) + 1;
    s(x.f.tags).split(/\s*[,，、;；\/]\s*/).forEach(function(z){ if(z) t[z] = (t[z] || 0) + 1; });
    x.src.forEach(function(z){ f[z.file] = 1; });
  });
  function arr(o){ return Object.keys(o).sort(function(a, b){ return (o[b] - o[a]) || a.localeCompare(b, 'zh-Hant'); }); }
  return {category:arr(c), relation:arr(r), tag:arr(t), file:Object.keys(f).sort()};
}
// 存進手機通訊錄用的 vCard 3.0
function vcard(r){
  function e(v){ return s(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, function(c){ return '\\' + c; }); }
  var L = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + e(r.name || r.nameEn || r.company), 'N:' + e(r.name || r.nameEn) + ';;;;'];
  if(r.company || r.dept) L.push('ORG:' + e(r.company) + (r.dept ? ';' + e(r.dept) : ''));
  if(r.title) L.push('TITLE:' + e(r.title));
  s(r.mobile).split(' / ').forEach(function(p){ if(p) L.push('TEL;TYPE=CELL:' + p); });
  s(r.tel).split(' / ').forEach(function(p){ if(p) L.push('TEL;TYPE=WORK:' + p + (r.ext ? ',' + r.ext : '')); });
  s(r.fax).split(' / ').forEach(function(p){ if(p) L.push('TEL;TYPE=FAX:' + p); });
  if(r.email) L.push('EMAIL;TYPE=WORK:' + r.email);
  if(r.web) L.push('URL:' + (/^https?:/i.test(r.web) ? r.web : 'https://' + r.web));
  if(r.address) L.push('ADR;TYPE=WORK:;;' + e(r.address) + ';;;;');
  var note = [r.line ? 'LINE ' + r.line : '', r.taxId ? '統編 ' + r.taxId : '', r.note].filter(Boolean).join('；');
  if(note) L.push('NOTE:' + e(note));
  L.push('END:VCARD');
  return L.join('\r\n') + '\r\n';
}
// 複製用的一段文字
function contactText(r){
  return [[r.name, r.nameEn].filter(Boolean).join(' '), [r.company, r.dept, r.title].filter(Boolean).join(' '),
    r.mobile ? '手機 ' + r.mobile : '', r.tel ? '電話 ' + r.tel + (r.ext ? ' #' + r.ext : '') : '', r.email ? 'Email ' + r.email : '', r.line ? 'LINE ' + r.line : '', r.address ? '地址 ' + r.address : ''].filter(Boolean).join('\n');
}

var API = {FIELDS:FIELDS, KEYS:KEYS, CATS:CATS, CAT_NAMES:CAT_NAMES, RELATIONS:RELATIONS, normText:normText, fmtPhone:fmtPhone, parse:parse, classify:classify,
  dupKey:dupKey, findDupes:findDupes, check:check, validTaxId:validTaxId, clean:clean, aiPrompt:aiPrompt, toRow:toRow, looksName:looksName, isTitle:isTitle,
  headKey:headKey, pickSheets:pickSheets, tableToRecords:tableToRecords, mergeRecords:mergeRecords, qTokens:qTokens, matchRec:matchRec, search:search, facets:facets, vcard:vcard, contactText:contactText};
if(typeof module !== 'undefined' && module.exports) module.exports = API; else root.BCS = API;
})(this);

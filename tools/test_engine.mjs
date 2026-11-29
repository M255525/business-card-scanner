// node tools/test_engine.mjs —— 名片解析引擎測試（範例名片全部虛構）
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../data.js');
let n = 0, bad = 0;
function eq(name, got, want){ n++; if(JSON.stringify(got) !== JSON.stringify(want)){ bad++; console.log('✗', name, '\n  得到', got, '\n  應為', want); } }
function ok(name, cond, extra){ n++; if(!cond){ bad++; console.log('✗', name, extra === undefined ? '' : extra); } }

// 電話格式
eq('手機', M.fmtPhone('0912345678'), '0912-345-678');
eq('手機 +886', M.fmtPhone('+886 912 345 678'), '0912-345-678');
eq('台北', M.fmtPhone('(02)2345-6789'), '02-2345-6789');
eq('台中 8 碼', M.fmtPhone('04 2345 6789'), '04-2345-6789');
eq('苗栗 037', M.fmtPhone('037-123456'), '037-12-3456');
eq('0800', M.fmtPhone('0800123456'), '0800-123-456');
eq('外國', M.fmtPhone('+1 415 555 0100'), '+1 415 555 0100');

// 正規化：全形、OCR 拆字
eq('全形轉半形', M.normText('ＴＥＬ：０２'), 'TEL:02');
eq('黏回中文', M.normText('王 小 明  總經理'), '王小明總經理');

// 範例 1：典型中文名片
let r = M.parse(`晨光數位科技股份有限公司
王小明 總經理
Tel: (02)2711-1234 #305
Mobile: 0912-345-678
Fax: 02-2711-5678
E-mail: Ming.Wang@chenguang-demo.com.tw
www.chenguang-demo.com.tw
台北市大安區復興南路一段100號8樓
統一編號：12345675`);
eq('1 公司', r.company, '晨光數位科技股份有限公司');
eq('1 姓名', r.name, '王小明');
eq('1 職稱', r.title, '總經理');
eq('1 電話', r.tel, '02-2711-1234');
eq('1 分機', r.ext, '305');
eq('1 手機', r.mobile, '0912-345-678');
eq('1 傳真', r.fax, '02-2711-5678');
eq('1 Email 小寫', r.email, 'ming.wang@chenguang-demo.com.tw');
eq('1 網址', r.web, 'www.chenguang-demo.com.tw');
eq('1 地址', r.address, '台北市大安區復興南路一段100號8樓');
eq('1 統編', r.taxId, '12345675');
eq('1 類別', r.category, '科技資訊');

// 範例 2：部門＋職稱、英文名、沒有標籤的手機
r = M.parse(`好味道餐飲有限公司
行銷企劃部 經理
林 美 華
Mei-Hua Lin
0933 222 111
meihua@goodtaste-demo.tw
LINE ID: goodtaste88
403 台中市西區公益路二段50號`);
eq('2 公司', r.company, '好味道餐飲有限公司');
eq('2 部門', r.dept, '行銷企劃部');
eq('2 職稱', r.title, '經理');
eq('2 姓名', r.name, '林美華');
eq('2 英文名', r.nameEn, 'Mei-Hua Lin');
eq('2 手機', r.mobile, '0933-222-111');
eq('2 LINE', r.line, 'goodtaste88');
ok('2 地址', /台中市西區公益路二段50號/.test(r.address), r.address);
eq('2 類別', r.category, '餐飲食品');

// 範例 3：學校、同一行兩支電話
r = M.parse(`青田科技大學 資訊管理系
陳志豪 副教授
電話 06-123-4567 傳真 06-123-4568
chen@demo-univ.edu.tw`);
eq('3 姓名', r.name, '陳志豪');
eq('3 職稱', r.title, '副教授');
eq('3 電話', r.tel, '06-123-4567');
eq('3 傳真', r.fax, '06-123-4568');
eq('3 類別', r.category, '教育培訓');

// 範例 4：協會、複姓
r = M.parse(`社團法人台灣微型創業促進協會
歐陽志明
理事長
手機 0988-765-432`);
eq('4 複姓', r.name, '歐陽志明');
eq('4 職稱', r.title, '理事長');
eq('4 類別', r.category, '非營利組織');

// 範例 5：業務部不能被判成政府機關
r = M.parse(`大川精密機械有限公司\n業務部 業務代表\n張家豪\n0911-000-111`);
eq('5 類別', r.category, '製造工業');
eq('5 部門', r.dept, '業務部');

// OCR 認錯姓氏還是要拆出職稱
r = M.parse(`晨光數位科技股份有限公司
生小明總經理
0912-345-678`);
eq('6 姓名（認錯字）', r.name, '生小明');
eq('6 職稱', r.title, '總經理');
r = M.parse(`大川精密機械有限公司
中家畢業務代表`);
eq('7 業務代表', r.title, '業務代表');
eq('7 姓名', r.name, '中家畢');

// 統編檢查碼
ok('統編 12345675', M.validTaxId('12345675'));
ok('統編 04595257（第7碼7）', M.validTaxId('04595257'));
ok('統編錯', !M.validTaxId('12345678'));

// 去重
eq('去重 email', M.dupKey({email:' A@B.com '}), 'e:a@b.com');
eq('去重手機', M.dupKey({mobile:'0912-345-678 / 0922-000-000'}), 'm:0912345678');
eq('去重姓名公司', M.dupKey({name:'王小明', company:'晨光'}), 'n:王小明|晨光');
eq('一批找重複', M.findDupes([{email:'a@b.com'}, {name:'x'}, {email:'A@b.com'}]), [-1, -1, 0]);

// clean：AI 回傳整理
let c = M.clean({name:' 王小明 ', mobile:['0912345678', '0912-345-678'], category:'亂寫', company:'某某銀行', taxId:'12-345-675', ext:'#12'});
eq('clean 去重手機', c.mobile, '0912-345-678');
eq('clean 類別亂寫→重判', c.category, '金融保險');
eq('clean 統編', c.taxId, '12345675');
eq('clean 分機', c.ext, '12');
ok('clean 全欄位', M.KEYS.every((k) => typeof c[k] === 'string'));

// 檢查提醒
ok('check 沒聯絡方式', M.check({name:'a', company:'b'}).indexOf('沒有任何聯絡方式') >= 0);
ok('check 完整', M.check({name:'a', company:'b', email:'a@b.cc'}).length === 0);

// 亂數：任何文字都不會丟例外、欄位都是字串
const chars = '王李陳公司部經理0123456789-@.: \n()＋+#TelFaxMobile市區路號www.com';
for(let i = 0; i < 2000; i++){
  let t = ''; const L = Math.random() * 200 | 0;
  for(let j = 0; j < L; j++) t += chars[Math.random() * chars.length | 0];
  let y; try{ y = M.parse(t); }catch(e){ ok('亂數 #' + i + ' 例外', false, e.message + ' ' + JSON.stringify(t)); continue; }
  ok('亂數 #' + i + ' 欄位', M.KEYS.every((k) => typeof y[k] === 'string') && M.CAT_NAMES.includes(y.category), t);
}

// ---------- 查詢名片：表頭對應、讀表、合併、搜尋、vCard ----------
eq('表頭：本工具', M.headKey('公司／單位'), 'company');
eq('表頭：全形與大小寫', M.headKey(' Ｅ-Mail '), 'email');
eq('表頭：別名', [M.headKey('聯絡人'), M.headKey('行動電話'), M.headKey('LINE ID'), M.headKey('統編'), M.headKey('名片圖檔')], ['name', 'mobile', 'line', 'taxId', '_img']);
eq('表頭：不認得', M.headKey('我的欄位'), '');
eq('工作表：有名片總表只讀它', M.pickSheets(['名片總表', '分類統計', '類別-科技資訊', '我的']), ['名片總表']);
eq('工作表：別人的檔跳過統計與類別', M.pickSheets(['客戶', '分類統計', '類別-其他']), ['客戶']);
let tb = M.tableToRecords([['我的客戶清單'], [], ['聯絡人', '公司名稱', '手機', 'E-mail', '我的欄位', '名片圖檔', '建立時間'],
  ['王小明', '晨光數位科技', '0912-345-678', 'a@b.tw', 'VIP', '名片圖檔/x.jpg', '2026-11-01 10:00'], ['', '', '', '', '只有自訂欄位', '', ''], ['林美華', '好味道餐飲有限公司']], {file:'a.xlsx', sheet:'客戶'});
ok('讀表：表頭在第 3 列', tb.ok && tb.recs.length === 2, tb);
eq('讀表：欄位與來源', [tb.recs[0].f.name, tb.recs[0].f.mobile, tb.recs[0].extra['我的欄位'], tb.recs[0].img, tb.recs[0].created, tb.recs[0].src[0].row], ['王小明', '0912-345-678', 'VIP', '名片圖檔/x.jpg', '2026-11-01 10:00', 4]);
eq('讀表：沒有類別就用規則補', tb.recs[1].f.category, '餐飲食品');
ok('讀表：不是名片表', !M.tableToRecords([['月份', '營業額'], ['1 月', '100']]).ok);
ok('讀表：只認得一個欄位不算', !M.tableToRecords([['姓名', '分數'], ['王', '90']]).ok);
const R2 = [
  {f:Object.assign({}, tb.recs[0].f), extra:{}, src:[{file:'a.xlsx', row:4}]},
  {f:{name:'王小明', company:'晨光', email:'A@B.tw', tel:'02-2711-1234', tags:'展覽, VIP'}, extra:{'備註2':'咖啡'}, src:[{file:'b.xlsx', row:2}]},
  {f:{name:'周雅婷', company:'青禾設計', mobile:'0922-333-444', tags:'展覽'}, extra:{}, src:[{file:'b.xlsx', row:3}]}
].map((x) => { M.KEYS.forEach((k) => { if(x.f[k] == null) x.f[k] = ''; }); return x; });
const mg = M.mergeRecords(R2);
ok('合併：Email 相同（不分大小寫）是同一人', mg.length === 2 && mg[0].src.length === 2, mg);
eq('合併：空欄位用後面補、自訂欄位保留', [mg[0].f.tel, mg[0].f.mobile, mg[0].extra['備註2']], ['02-2711-1234', '0912-345-678', '咖啡']);
ok('合併：不改原資料', R2[0].f.tel === '' && R2[0].src.length === 1);
eq('搜尋：數字找電話', M.search(mg, '0922333444').map((x) => x.f.name), ['周雅婷']);
eq('搜尋：+886 開頭', M.search(mg, '+886 922 333 444').map((x) => x.f.name), ['周雅婷']);
eq('搜尋：兩個字都要符合', M.search(mg, '晨光 王').length, 1);
eq('搜尋：全形空白與全形英數', M.search(mg, 'Ａ＠Ｂ　王').length, 1);
eq('搜尋：搜得到自訂欄位', M.search(mg, '咖啡').length, 1);
eq('搜尋：中文不被黏起來', M.qTokens('晨光 王'), ['晨光', '王']);
eq('搜尋：空字串全部', M.search(mg, '').length, 2);
eq('搜尋：標籤篩選', M.search(mg, '', {tag:'VIP'}).length, 1);
eq('搜尋：來源篩選', M.search(mg, '', {file:'a.xlsx'}).length, 1);
eq('搜尋：短數字不當電話（12 不會配到全部）', M.search(mg, '12').length, 1);
eq('篩選選項', M.facets(mg).tag, ['展覽', 'VIP']);
const vc = M.vcard({name:'王小明', company:'晨光, 數位', title:'總經理', mobile:'0912-345-678 / 0933-111-222', tel:'02-2711-1234', ext:'305', email:'a@b.tw', web:'www.x.tw', address:'台北市;大安區', note:'', line:'', taxId:''});
ok('vCard', vc.startsWith('BEGIN:VCARD\r\nVERSION:3.0') && vc.includes('ORG:晨光\\, 數位') && vc.includes('TEL;TYPE=CELL:0933-111-222') && vc.includes('TEL;TYPE=WORK:02-2711-1234,305') && vc.includes('URL:https://www.x.tw') && vc.includes('ADR;TYPE=WORK:;;台北市\\;大安區') && vc.endsWith('END:VCARD\r\n'), vc);
ok('複製文字', M.contactText({name:'王小明', company:'晨光', title:'經理', mobile:'0912', tel:'02', ext:'5', email:'', line:'', address:''}) === '王小明\n晨光 經理\n手機 0912\n電話 02 #5');

// ---------- xlsx.js 讀檔（自己寫的檔讀回來、CSV） ----------
const X = require('../xlsx.js').BCSX;
const wbBuf = await X.workbook([{name:'名片總表', rows:[['姓名', '手機', '備註'], ['王小明', '0912-345-678', 'A & B <c> "d"'], ['', '', ''], ['林', '', '換行\n第二行']]}, {name:'分類統計', rows:[['x']]}]).arrayBuffer();
const shs = await X.readWorkbook(wbBuf, M.pickSheets);
eq('讀 xlsx：只讀名片總表、特殊字元還原', [shs.length, shs[0].name, shs[0].rows[1][2], shs[0].rows[3][2]], [1, '名片總表', 'A & B <c> "d"', '換行\n第二行']);
let threw = ''; try{ await X.readWorkbook(new TextEncoder().encode('not a zip').buffer); }catch(e){ threw = e.message; }
ok('讀 xlsx：不是 zip 有說明', /\.xls/.test(threw), threw);
eq('CSV：引號、逗號、Excel 文字寫法', X.parseCsv('﻿姓名,電話\r\n"王,小明",="0912345678"\n"說""好""",\n'), [['姓名', '電話'], ['王,小明', '0912345678'], ['說"好"', '']]);
eq('CSV：Big5', X.decodeCsv(new Uint8Array([0xa9, 0x6d, 0xa6, 0x57])), '姓名');

console.log((bad ? '✗ ' : '✓ ') + (n - bad) + '/' + n + ' 通過');
process.exit(bad ? 1 : 0);

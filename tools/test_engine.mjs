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

console.log((bad ? '✗ ' : '✓ ') + (n - bad) + '/' + n + ' 通過');
process.exit(bad ? 1 : 0);

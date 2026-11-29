# 查詢名片分頁端對端測試：python tools/e2e_query.py [截圖資料夾]
# 在暫存資料夾做一組虛構名片檔（本工具寫的總表＋照片、別人手動整理的表頭、Big5 CSV、非名片表、~$ 鎖定檔、子資料夾、舊版 .xls），
# A. 起 server.py（port 8925，設定檔在暫存）：輸入資料夾讀取、搜尋、篩選、合併、照片、子資料夾、匯出、安全檢查
# B. 只起靜態伺服器（port 8926＝線上版／手機）：從裝置選檔在瀏覽器裡讀，手機尺寸沒有橫向捲動
import sys, io, os, json, subprocess, time, urllib.request, urllib.error, tempfile, shutil, base64, csv
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, ROOT)
import server as SV  # noqa: E402  它載入時就把 stdout 包成 UTF-8；只用它的 save_cards 產生「本工具寫出來的」總表
from playwright.sync_api import sync_playwright
from openpyxl import Workbook, load_workbook

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SHOTS = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'tools', '_shots', 'query')
os.makedirs(SHOTS, exist_ok=True)
fails = []
def ok(name, cond, extra=''):
    print(('✓ ' if cond else '✗ ') + name + (('  ' + str(extra)) if extra and not cond else ''))
    if not cond: fails.append(name)

# ---------- 虛構資料 ----------
TMP = tempfile.mkdtemp(prefix='bcs_q_')
DATA = os.path.join(TMP, '名片資料')
os.makedirs(os.path.join(DATA, '2025展覽'))
env = dict(os.environ, BCS_CONF=os.path.join(TMP, 'conf.json'))
png = 'data:image/png;base64,' + base64.b64encode(open(os.path.join(ROOT, 'tools', 'samples', 'sample1.png'), 'rb').read()).decode()
def card(**k):
    f = {key: '' for key, _ in SV.FIELDS}; f.update(k); return {'fields': f, 'image': png if k.get('name') == '王小明' else ''}
SV.save_cards(os.path.join(DATA, '名片總表.xlsx'), [
    card(name='王小明', company='晨光數位科技股份有限公司', title='總經理', mobile='0912-345-678', tel='02-2711-1234', ext='305', email='ming.wang@chenguang-demo.com.tw', address='台北市大安區復興南路一段100號8樓', category='科技資訊', relation='客戶', tags='2026 食品展, VIP'),
    card(name='林美華', company='好味道餐飲有限公司', title='經理', dept='行銷企劃部', mobile='0933-222-111', email='meihua@goodtaste-demo.tw', category='餐飲食品', relation='潛在客戶', tags='2026 食品展'),
    card(name='張家豪', company='大川精密機械有限公司', title='業務代表', mobile='0911-000-111', tel='04-2345-6789', category='製造工業', relation='廠商'),
], save_images=True)
wb = Workbook(); ws = wb.active; ws.title = '客戶'
ws.append(['我的客戶清單（手動整理）'])
ws.append(['聯絡人', '公司名稱', '行動電話', 'E-mail', '我的備註'])
ws.append(['王小明', '晨光數位科技', '', 'Ming.Wang@chenguang-demo.com.tw', '喜歡喝咖啡'])   # 同一人（Email 相同）
ws.append(['周雅婷', '青禾設計工作室', '0922 333 444', 'yt@qinghe-demo.tw', '介紹人：林美華'])
wb.save(os.path.join(DATA, '手動整理.xlsx'))
wb = Workbook(); wb.active.append(['月份', '營業額']); wb.active.append(['1 月', 100]); wb.save(os.path.join(DATA, '營業額.xlsx'))
with open(os.path.join(DATA, '展覽名單.csv'), 'w', encoding='cp950', newline='') as f:
    csv.writer(f).writerows([['姓名', '公司', '電話', '標籤'], ['黃志明', '海港物流股份有限公司', '07-333-4444', '高雄展']])
open(os.path.join(DATA, '~$名片總表.xlsx'), 'wb').write(b'lock')
open(os.path.join(DATA, '舊檔.xls'), 'wb').write(b'\xd0\xcf\x11\xe0old')
wb = Workbook(); wb.active.append(['姓名', '公司／單位', 'Email']); wb.active.append(['劉建國', '北辰保險經紀人', 'jg@beichen-demo.tw']); wb.save(os.path.join(DATA, '2025展覽', '展覽.xlsx'))

GATE = 'https://script.google.com/macros/s/AKfycbzXbrY6EpZvvi8xIhTS4HA_1YHjBUVt0eSvldLyx29qLg3aAWEgyVciqElMJEWuznPw2w/exec*'
def fake(route):
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'valid': True, 'expiresAt': '2099-12-31T00:00:00+08:00', 'headcountLimit': 5, 'headcountRemaining': 4}))
def new_ctx(b, **kw):
    ctx = b.new_context(accept_downloads=True, **kw)
    ctx.route('**/visitor-badge.laobi.icu/**', lambda r: r.abort()); ctx.route(GATE, fake)
    ctx.add_init_script("try{localStorage.setItem('bcs.warnSeen','1')}catch(e){}")
    return ctx
def login(pg, base):
    pg.goto(base); pg.wait_for_timeout(800)
    pg.fill('#entryGateSerial', 'GOOD'); pg.click('#btnEntryGateConfirm'); pg.wait_for_timeout(600)
    if pg.locator('#modal.show').count(): pg.click('#modalBox [data-act=close]')
    pg.click('[data-tab=query]'); pg.wait_for_timeout(200)
def wait_srv(base):
    for _ in range(40):
        try: urllib.request.urlopen(base, timeout=1); return
        except Exception: time.sleep(.25)
def summary(pg): return pg.inner_text('#qSum')
OVF = "(()=>{const w=document.documentElement.clientWidth;return document.documentElement.scrollWidth<=w+1})()"

procs = []
try:
    PORT = 8925; BASE = 'http://127.0.0.1:%d/' % PORT
    procs.append(subprocess.Popen([sys.executable, os.path.join(ROOT, 'server.py'), '--port', str(PORT), '--no-browser'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    SPORT = 8926; SBASE = 'http://127.0.0.1:%d/' % SPORT
    procs.append(subprocess.Popen([sys.executable, '-m', 'http.server', str(SPORT), '--bind', '127.0.0.1'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    wait_srv(BASE); wait_srv(SBASE)
    with sync_playwright() as p:
        b = p.chromium.launch()
        # ================= A. 本機伺服器：輸入資料夾 =================
        ctx = new_ctx(b, viewport={'width': 1280, 'height': 900}); pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        login(pg, BASE)
        ok('有查詢分頁且顯示資料夾欄', pg.locator('#qDir').count() == 1 and '先在上面讀取' in pg.inner_text('#qBar'))
        pg.fill('#qDir', 'D:\\沒有這個資料夾\\xyz'); pg.click('[data-act=qLoad]'); pg.wait_for_timeout(700)
        ok('找不到資料夾有說明', '找不到這個資料夾' in pg.inner_text('#qStatus'), pg.inner_text('#qStatus'))
        pg.fill('#qDir', DATA); pg.press('#qDir', 'Enter')
        pg.wait_for_function("document.getElementById('qStatus').textContent.indexOf('讀了')>=0", timeout=15000)
        st = pg.inner_text('#qStatus')
        ok('讀到 4 個檔（略過 ~$ 鎖定檔、.xls、子資料夾）', '讀了 4 個檔' in st, st)
        ok('6 筆名片、合併後 5 人', '6 筆名片' in st and '5 人' in st, st)
        pg.click('#qStatus summary'); files = pg.inner_text('.qfiles')
        ok('非名片表有說明', '營業額.xlsx' in files and '沒有名片表' in files, files)
        ok('總表只讀名片總表（不重複讀類別-）', '名片總表.xlsx：3 筆（名片總表）' in files, files)
        ok('Big5 CSV 讀得到', '展覽名單.csv：1 筆' in files, files)
        ok('找到 5 人', summary(pg).startswith('找到 5 人'), summary(pg))
        pg.fill('#qInput', '0912345678'); pg.wait_for_timeout(150)
        ok('電話打純數字找得到', summary(pg).startswith('找到 1') and '王小明' in pg.inner_text('#qList'), summary(pg))
        pg.fill('#qInput', '晨光　王'); pg.wait_for_timeout(150)
        ok('全形空白隔開兩個關鍵字（都要符合）', summary(pg).startswith('找到 1'), summary(pg))
        ok('關鍵字標黃', pg.locator('#qList mark').count() >= 2)
        pg.fill('#qInput', '咖啡'); pg.wait_for_timeout(150)
        ok('搜得到使用者自己加的欄位（合併後）', summary(pg).startswith('找到 1') and '王小明' in pg.inner_text('#qList'), summary(pg))
        pg.fill('#qInput', '找不到的字xyz'); pg.wait_for_timeout(150)
        ok('沒結果有說明', '找不到符合的名片' in pg.inner_text('#qList'))
        pg.fill('#qInput', ''); pg.select_option('[data-qf=category]', '餐飲食品'); pg.wait_for_timeout(150)
        ok('產業類別篩選', summary(pg).startswith('找到 1') and '林美華' in pg.inner_text('#qList'), summary(pg))
        pg.select_option('[data-qf=category]', ''); pg.select_option('[data-qf=tag]', '2026 食品展'); pg.wait_for_timeout(150)
        ok('標籤篩選（逗號分開的多個標籤）', summary(pg).startswith('找到 2'), summary(pg))
        pg.click('[data-act=qReset]'); pg.wait_for_timeout(150)
        ok('清除條件', summary(pg).startswith('找到 5'))
        pg.fill('#qInput', '王小明'); pg.wait_for_timeout(150)
        pg.click('[data-qopen="0"]'); pg.wait_for_timeout(600)
        body = pg.inner_text('.qcard.open')
        ok('展開看全部欄位與兩個來源', '我的備註' in body and '名片總表.xlsx' in body and '手動整理.xlsx' in body and '第 3 列' in body, body)
        ok('名片照片顯示', pg.evaluate("(()=>{const i=document.querySelector('.qcard.open .qimg');return !!i&&i.complete&&i.naturalWidth>0})()"))
        ok('有打開位置按鈕', pg.locator('.qcard.open [data-qreveal]').count() == 2)
        ok('撥號連結 tel:', pg.locator('.qcard a[href="tel:0912345678"]').count() == 1 and pg.locator('.qcard a[href="tel:0227111234,305"]').count() == 1)
        pg.screenshot(path=os.path.join(SHOTS, 'A_server_detail.png'), full_page=True)
        with pg.expect_download() as dl: pg.click('[data-qvcf="0"]')
        vcf = open(dl.value.path(), encoding='utf-8').read()
        ok('vCard 有姓名、手機、公司電話分機、Email', dl.value.suggested_filename == '王小明.vcf' and 'FN:王小明' in vcf and 'TEL;TYPE=CELL:0912-345-678' in vcf and 'TEL;TYPE=WORK:02-2711-1234,305' in vcf and 'EMAIL;TYPE=WORK:ming.wang@chenguang-demo.com.tw' in vcf, vcf)
        pg.uncheck('[data-q=qMerge]'); pg.wait_for_timeout(150)
        ok('不合併時同一人列兩筆', summary(pg).startswith('找到 2 筆'), summary(pg))
        pg.check('[data-q=qMerge]'); pg.fill('#qInput', ''); pg.wait_for_timeout(150)
        with pg.expect_download() as dl: pg.click('[data-act=qDlx]')
        xp = os.path.join(TMP, 'q.xlsx'); dl.value.save_as(xp); wbx = load_workbook(xp); rows = list(wbx.active.iter_rows(values_only=True))
        ok('匯出查詢結果 xlsx', len(rows) == 6 and rows[0][1] == '姓名' and rows[0][-1] == '來源', rows[:2])
        pg.check('[data-q=qSub]'); pg.click('[data-act=qLoad]')
        pg.wait_for_function("document.getElementById('qStatus').textContent.indexOf('讀了 5')>=0", timeout=15000)
        ok('勾子資料夾多讀到一個檔（略過名片圖檔資料夾）', '7 筆名片' in pg.inner_text('#qStatus'), pg.inner_text('#qStatus'))
        pg.fill('#qInput', '北辰'); pg.wait_for_timeout(150)
        ok('子資料夾的名片查得到', '劉建國' in pg.inner_text('#qList'))
        pg.select_option('[data-qf=file]', '2025展覽/展覽.xlsx'); pg.wait_for_timeout(150)
        ok('來源檔案篩選', summary(pg).startswith('找到 1'))
        pg.reload(); pg.wait_for_timeout(1200); pg.click('[data-tab=query]') if pg.locator('#qDir').is_hidden() else None
        ok('資料夾與子資料夾設定記住、名片資料沒記住', pg.input_value('#qDir') == DATA and pg.is_checked('[data-q=qSub]') and pg.locator('.qcard').count() == 0)
        ok('localStorage 沒有名片內容', '晨光' not in pg.evaluate("JSON.stringify(localStorage)"))
        # 安全：只有查過的資料夾底下的檔案可以看、外部網站不能叫
        ok('資料夾外的圖片擋下', pg.evaluate("fetch('/api/img?path='+encodeURIComponent('C:\\\\Windows\\\\Web\\\\Wallpaper\\\\Windows\\\\img0.jpg')).then(r=>r.status)") == 404)
        ok('資料夾外的檔案不能在檔案總管打開', pg.evaluate("fetch('/api/reveal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:'C:\\\\Windows\\\\win.ini'})}).then(r=>r.json()).then(j=>j.ok)") is False)
        try:
            req = urllib.request.Request(BASE + 'api/folder', data=json.dumps({'folder': DATA}).encode(), headers={'Content-Type': 'application/json', 'Origin': 'https://evil.example'})
            urllib.request.urlopen(req, timeout=3); code = 200
        except urllib.error.HTTPError as e: code = e.code
        ok('外部網站不能讀資料夾', code == 403, code)
        ok('A 沒有 JS 錯誤', not errs, errs)
        ctx.close()

        # ================= B. 沒有伺服器（線上版）：從裝置選檔 =================
        ctx = new_ctx(b, viewport={'width': 1280, 'height': 900}); pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        login(pg, SBASE)
        ok('線上版沒有資料夾欄、有選檔按鈕', pg.locator('#qDir').count() == 0 and pg.locator('[data-act=qPickFiles]').count() == 1)
        pg.set_input_files('#qPick', [os.path.join(DATA, '舊檔.xls')]); pg.wait_for_timeout(400)
        ok('只選 .xls 有說明', '.xls' in pg.inner_text('.toast'), pg.inner_text('.toast'))
        pg.set_input_files('#qPick', [os.path.join(DATA, f) for f in ('名片總表.xlsx', '手動整理.xlsx', '營業額.xlsx', '展覽名單.csv')])
        pg.wait_for_function("document.getElementById('qStatus').textContent.indexOf('讀了')>=0", timeout=15000)
        st = pg.inner_text('#qStatus')
        ok('瀏覽器讀 xlsx（openpyxl 寫的）＋Big5 CSV：6 筆、5 人', '讀了 4 個檔' in st and '6 筆名片' in st and '5 人' in st, st)
        pg.fill('#qInput', '0922333444'); pg.wait_for_timeout(150)
        ok('瀏覽器模式搜尋', '周雅婷' in pg.inner_text('#qList'))
        pg.click('[data-qopen="0"]'); pg.wait_for_timeout(200)
        ok('瀏覽器模式沒有照片與打開位置', pg.locator('.qimg').count() == 0 and pg.locator('[data-qreveal]').count() == 0)
        ok('B 沒有 JS 錯誤', not errs, errs)
        ctx.close()

        # ================= C. 手機尺寸 =================
        d = dict(p.devices['iPhone SE']); d.pop('default_browser_type', None)
        ctx = new_ctx(b, **d); pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        login(pg, SBASE)
        ok('手機：查詢分頁沒有橫向捲動（空）', pg.evaluate(OVF))
        pg.set_input_files('#qPick', [os.path.join(DATA, f) for f in ('名片總表.xlsx', '手動整理.xlsx', '展覽名單.csv')])
        pg.wait_for_function("document.getElementById('qStatus').textContent.indexOf('讀了')>=0", timeout=15000)
        pg.click('[data-qopen="0"]'); pg.wait_for_timeout(200)
        ok('手機：有結果並展開時沒有橫向捲動', pg.evaluate(OVF))
        pg.screenshot(path=os.path.join(SHOTS, 'C_mobile.png'), full_page=True)
        ok('C 沒有 JS 錯誤', not errs, errs)
        ctx.close()
        b.close()
finally:
    for pr in procs: pr.terminate()
    shutil.rmtree(TMP, ignore_errors=True)
print('失敗 %d 項' % len(fails) if fails else '全部通過')
sys.exit(1 if fails else 0)

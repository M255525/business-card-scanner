# 端對端測試：python tools/e2e_bcs.py [截圖資料夾]
# 自己在 port 8923 起 server.py（不佔用正式預覽的 8913；設定檔與 Excel 都寫到暫存資料夾）
# 會真的從 jsDelivr 下載 Tesseract.js 辨識 tools/samples 的虛構名片；AI 看圖用假回應（不連外）。
import sys, io, os, json, subprocess, time, urllib.request, urllib.error, tempfile, shutil
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', line_buffering=True)
from playwright.sync_api import sync_playwright
from openpyxl import load_workbook

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SHOTS = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'tools', '_shots')
os.makedirs(SHOTS, exist_ok=True)
PORT = 8923
BASE = 'http://127.0.0.1:%d/' % PORT
fails = []
def ok(name, cond, extra=''):
    print(('✓ ' if cond else '✗ ') + name + (('  ' + str(extra)) if extra and not cond else ''))
    if not cond: fails.append(name)

TMP = tempfile.mkdtemp(prefix='bcs_e2e_')
XLSX = os.path.join(TMP, '子資料夾', '名片測試.xlsx')
env = dict(os.environ, BCS_CONF=os.path.join(TMP, 'conf.json'))
srv = subprocess.Popen([sys.executable, os.path.join(ROOT, 'server.py'), '--port', str(PORT), '--no-browser'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
SAMPLES = [os.path.join(ROOT, 'tools', 'samples', 'sample%d.png' % i) for i in (1, 2, 3)]
for _ in range(40):
    try: urllib.request.urlopen(BASE, timeout=1); break
    except Exception: time.sleep(.25)
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True)
        # 擋掉訪客計數器，測試不灌「工具使用分析」的數字
        ctx.route('**/visitor-badge.laobi.icu/**', lambda r: r.abort())
        pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        # 序號閘門：假造授權回應，不碰真的試算表（GOOD 有效、OLD 過期、其他查無）
        def fake_license(route):
            body = json.loads(route.request.post_data or '{}')
            sn = body.get('serial', '')
            ok_sheet = body.get('sheet') == '名片掃描整理器'
            if sn == 'GOOD' and ok_sheet: d = {'valid': True, 'expiresAt': '2099-12-31T00:00:00+08:00', 'headcountLimit': 5, 'headcountRemaining': 4}
            elif sn == 'OLD': d = {'valid': False, 'reason': 'expired'}
            else: d = {'valid': False, 'reason': 'serial_not_found'}
            route.fulfill(status=200, content_type='application/json', body=json.dumps(d))
        GATE = 'https://script.google.com/macros/s/AKfycbzXbrY6EpZvvi8xIhTS4HA_1YHjBUVt0eSvldLyx29qLg3aAWEgyVciqElMJEWuznPw2w/exec*'
        ctx.route(GATE, fake_license)
        pg.goto(BASE); pg.wait_for_timeout(900)
        ok('閘門擋住工具', pg.locator('#entryGate:not(.hidden)').count() == 1)
        ok('閘門有免費試用序號', pg.inner_text('#gateFreeCode') == 'FLf9M6zAX8pe')
        pg.fill('#entryGateSerial', 'NOPE'); pg.click('#btnEntryGateConfirm'); pg.wait_for_timeout(400)
        ok('查無序號', '查無此序號' in pg.inner_text('#entryGateStatus'))
        pg.fill('#entryGateSerial', 'OLD'); pg.press('#entryGateSerial', 'Enter'); pg.wait_for_timeout(400)
        ok('過期序號', '過期' in pg.inner_text('#entryGateStatus') and pg.locator('#entryGate:not(.hidden)').count() == 1)
        pg.fill('#entryGateSerial', 'GOOD'); pg.click('#btnEntryGateConfirm'); pg.wait_for_timeout(500)
        ok('有效序號解鎖', pg.locator('#entryGate.hidden').count() == 1 and '2099/12/31' in pg.inner_text('#licTop'))
        ok('序號不用工具前綴（清資料不登出）', pg.evaluate("localStorage.getItem('businessCardScannerEntrySerial')") == 'GOOD')

        # ---------- 標準配備 ----------
        ok('首次造訪跳出警語', pg.locator('#modal.show').count() == 1 and '使用警語' in pg.inner_text('#modalBox'))
        ok('警語有個資與非官方聲明', '個人資料保護法' in pg.inner_text('#modalBox') and '非官方' in pg.inner_text('#modalBox'))
        pg.click('#modalBox [data-act=close]')
        ok('重新整理不再跳警語，且自動登入', (pg.reload(), pg.wait_for_timeout(900), pg.locator('#modal.show').count() == 0 and pg.locator('#entryGate.hidden').count() == 1)[2])
        ok('沒有 JS 錯誤', not errs, errs)
        ok('頁面上看得到警語入口', pg.locator('.warn-line [data-act=warn]').count() == 1)
        ok('頁尾有創作者、手冊、計數器', '創作者' in pg.inner_text('.foot') and pg.locator('.foot a[href="manual.html"]').count() == 1 and pg.locator('.foot img[src*="page_id=m255525.businesscardscanner"]').count() == 1)
        ok('跑馬燈存在且沒有關閉鈕', pg.locator('#marqueeBar #marqueeTrack').count() == 1 and pg.locator('#marqueeBar button').count() == 0)
        css = pg.evaluate("Array.from(document.styleSheets).map(s=>{try{return Array.from(s.cssRules).map(r=>r.cssText).join('\\n')}catch(e){return ''}}).join('\\n')")
        ok('跑馬燈滑鼠移入暫停', 'paused' in css and '#marqueeBar:hover' in css)
        ok('[hidden] 有 !important', '[hidden] { display: none !important; }' in css)

        pg.click('[data-act=settings]')
        ok('⚙ 常用設定是收合式', pg.locator('#modalBox details.set-sec').count() >= 3 and pg.locator('#modalBox details.set-sec[open]').count() == 0)
        ok('設定裡沒有跑馬燈開關', '跑馬燈' not in pg.inner_text('#modalBox'))
        pg.click('#modalBox details[data-sec=about] > summary')
        about = pg.inner_text('#modalBox details[data-sec=about]')
        ok('關於本工具集中五項入口', all(k in about for k in ('創作者', '操作手冊', '使用警語', '加入主畫面', '訪客數')), about)
        pg.click('[data-act=close]'); pg.click('[data-act=settings]')
        ok('記住展開狀態', pg.locator('#modalBox details[data-sec=about][open]').count() == 1)
        pg.click('#modalBox details[data-sec=view] > summary'); pg.click('[data-fontsize=xl]')
        ok('大字', pg.evaluate("document.documentElement.dataset.fsize") == 'xl')
        pg.click('[data-fontsize=m]'); pg.click('[data-act=close]')

        # ---------- 主功能：本機文字辨識 ----------
        ok('連上本機伺服器', '已連線' in pg.inner_text('#srvChip'), pg.inner_text('#srvChip'))
        pg.select_option('[data-s=relation]', '潛在客戶'); pg.fill('[data-s=tags]', '測試展覽')
        pg.set_input_files('#pick', SAMPLES); pg.wait_for_timeout(1500)
        ok('加入 3 張', pg.evaluate('_tool.CARDS.length') == 3)
        t0 = time.time()
        pg.click('[data-act=run]')
        pg.wait_for_function('_tool.CARDS.every(c=>c.st==="done"||c.st==="err") && !_tool.V.busy', timeout=300000)
        print('   辨識 3 張花了 %.0f 秒（含第一次下載辨識資料）' % (time.time() - t0))
        cards = pg.evaluate('_tool.CARDS.map(c=>({st:c.st, err:c.err, f:c.f, raw:c.raw}))')
        ok('3 張都辨識成功（Tesseract）', all(c['st'] == 'done' for c in cards), [c['err'] for c in cards])
        for i, c in enumerate(cards):
            print('   第 %d 張：' % (i + 1), {k: c['f'][k] for k in ('name', 'company', 'title', 'dept', 'mobile', 'tel', 'email', 'address', 'category')})
        f0 = cards[0]['f']
        ok('第 1 張手機', f0['mobile'] == '0912-345-678', f0['mobile'])
        ok('第 1 張 Email', f0['email'] == 'ming.wang@chenguang-demo.com.tw', f0['email'])
        ok('第 1 張姓名與職稱拆開', len(f0['name']) == 3 and f0['title'] == '總經理', (f0['name'], f0['title']))
        ok('第 1 張類別', f0['category'] == '科技資訊', f0['category'])
        ok('第 2 張類別餐飲', cards[1]['f']['category'] == '餐飲食品', cards[1]['f']['category'])
        ok('第 3 張類別製造', cards[2]['f']['category'] == '製造工業', cards[2]['f']['category'])
        ok('套用這批的關係與標籤', all(c['f']['relation'] == '潛在客戶' and c['f']['tags'] == '測試展覽' for c in cards))
        # 校對：展開第 2 張、改姓名，焦點不跑
        pg.click('[data-open="2"]')
        nm = pg.locator('[data-c="2"][data-k=name]'); nm.fill('林美華'); nm.type('A')
        ok('改欄位時焦點還在', pg.evaluate("document.activeElement.dataset.k") == 'name')
        nm.fill('林美華'); pg.select_option('[data-c="2"][data-k=category]', '零售電商')
        ok('改類別', pg.evaluate('_tool.CARDS[1].f.category') == '零售電商')
        pg.select_option('[data-c="2"][data-k=category]', '餐飲食品')
        pg.screenshot(path=os.path.join(SHOTS, 'review.png'), full_page=True)

        # ---------- 寫入 Excel ----------
        pg.fill('#xPath', XLSX); pg.wait_for_timeout(900)
        ok('路徑檢查：會新建', '會新建' in pg.inner_text('#pathInfo'), pg.inner_text('#pathInfo'))
        def write():
            pg.evaluate("document.getElementById('writeMsg').textContent=''")
            pg.click('[data-act=write]')
            pg.wait_for_function("/完成|❌/.test(document.getElementById('writeMsg').textContent)", timeout=20000)
            return pg.inner_text('#writeMsg')
        m = write()
        ok('寫入成功 3 筆', '新增 3 筆' in m, m)
        wb = load_workbook(XLSX)
        ok('Excel 工作表', wb.sheetnames[:2] == ['名片總表', '分類統計'] and '類別-餐飲食品' in wb.sheetnames, wb.sheetnames)
        rows = list(wb['名片總表'].iter_rows(values_only=True)); head = rows[0]
        ok('總表 3 筆', len(rows) == 4, len(rows))
        r1 = dict(zip(head, rows[1]))
        ok('手機以文字保留 0', r1['手機'] == '0912-345-678', r1['手機'])
        ok('關係與標籤寫入', r1['關係'] == '潛在客戶' and r1['標籤'] == '測試展覽', r1)
        ok('名片圖檔存檔＋連結', bool(r1['名片圖檔']) and os.path.exists(os.path.join(os.path.dirname(XLSX), r1['名片圖檔'])), r1['名片圖檔'])
        ok('畫面標記已寫入', pg.locator('.st-saved').count() == 3)
        m = write()
        ok('重複寫入會略過', '略過 3 筆' in m, m)
        pg.select_option('[data-s=mode]', 'update')
        m = write()
        ok('選更新會更新', '更新 3 筆' in m, m)
        ok('還是 3 筆', load_workbook(XLSX)['名片總表'].max_row == 4)
        ok('路徑記在伺服器設定', json.load(open(os.path.join(TMP, 'conf.json'), encoding='utf-8'))['path'] == XLSX)
        pg.fill('#xPath', XLSX + ' '); pg.wait_for_timeout(900)
        ok('路徑檢查：附加', '找到檔案' in pg.inner_text('#pathInfo'), pg.inner_text('#pathInfo'))
        pg.fill('#xPath', XLSX)
        # 常用儲存路徑：寫入成功自動加入；加第二筆、切換、改路徑欄、移除
        conf = lambda: json.load(open(os.path.join(TMP, 'conf.json'), encoding='utf-8'))
        ok('寫入成功的路徑自動加進常用', conf()['paths'] == [XLSX], conf().get('paths'))
        ok('常用選單選中目前路徑', pg.locator('#pathSel option:checked').inner_text() == XLSX)
        X2 = os.path.join(TMP, '另一份', '展覽名片.xlsx')
        pg.fill('#xPath', X2); pg.wait_for_timeout(200)
        ok('改路徑欄後可加入常用', pg.locator('[data-act=pathAdd]:not([disabled])').count() == 1 and '不在常用' in pg.inner_text('#pathSel'))
        pg.click('[data-act=pathAdd]'); pg.wait_for_timeout(600)
        ok('加入第二筆常用路徑', conf()['paths'] == [XLSX, X2], conf().get('paths'))
        pg.select_option('#pathSel', '0'); pg.wait_for_timeout(300)
        ok('選常用路徑會填進路徑欄', pg.input_value('#xPath') == XLSX and pg.evaluate('_tool.S.path') == XLSX)
        pg.fill('#xPath', XLSX.replace('名片測試', '名片測試2')); pg.wait_for_timeout(200)
        ok('路徑欄仍可直接修改', pg.evaluate('_tool.S.path').endswith('名片測試2.xlsx'))
        pg.select_option('#pathSel', '1'); pg.wait_for_timeout(300)
        pg.click('[data-act=pathDel]'); pg.wait_for_timeout(600)
        ok('移除常用路徑', conf()['paths'] == [XLSX], conf().get('paths'))
        pg.reload(); pg.wait_for_timeout(1200)
        ok('重新整理後常用清單還在', pg.locator('#pathSel option').count() == 2 and XLSX in pg.inner_text('#pathSel'))
        pg.fill('#xPath', XLSX); pg.wait_for_timeout(300)
        pg.set_input_files('#pick', SAMPLES); pg.wait_for_timeout(1200)
        pg.click('[data-act=run]'); pg.wait_for_function('_tool.CARDS.length && _tool.CARDS.every(c=>c.st==="done"||c.st==="err") && !_tool.V.busy', timeout=300000)
        # 另外下載 xlsx／CSV
        with pg.expect_download() as dl: pg.click('[data-act=dlx]')
        dp = os.path.join(TMP, 'dl.xlsx'); dl.value.save_as(dp)
        w2 = load_workbook(dp)
        ok('瀏覽器下載的 xlsx 打得開', w2.sheetnames[0] == '名片總表' and w2['名片總表'].max_row == 4 and '分類統計' in w2.sheetnames, w2.sheetnames)
        with pg.expect_download() as dl: pg.click('[data-act=dlc]')
        cp = os.path.join(TMP, 'dl.csv'); dl.value.save_as(cp)
        ok('CSV 有電話', open(cp, encoding='utf-8-sig').read().count('0912-345-678') == 1)

        # ---------- AI 看圖（假回應）＋貼上 AI 回覆 ----------
        pg.evaluate("localStorage.setItem('bcs.ai', JSON.stringify({provider:'openai', key:'sample-value'}))")
        fake = {'choices': [{'message': {'content': json.dumps({'name': '陳志豪', 'company': '青田科技大學', 'title': '副教授', 'mobile': '0988765432', 'email': 'Chen@demo-univ.edu.tw', 'category': '亂填'}, ensure_ascii=False)}}]}
        ctx.route('https://api.openai.com/**', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(fake, ensure_ascii=False)))
        pg.select_option('[data-s=method]', 'ai'); pg.wait_for_timeout(200)
        pg.set_input_files('#pick', SAMPLES[:1]); pg.wait_for_timeout(800)
        pg.click('[data-act=run]'); pg.wait_for_function('_tool.CARDS[3] && /done|err/.test(_tool.CARDS[3].st)', timeout=20000)
        f3 = pg.evaluate('_tool.CARDS[3].f')
        ok('AI 結果整理（手機格式、Email 小寫、類別由規則判斷）', f3['mobile'] == '0988-765-432' and f3['email'] == 'chen@demo-univ.edu.tw' and f3['category'] == '教育培訓', f3)
        pg.click('[data-open="4"]'); pg.click('[data-paste="4"]')
        pg.fill('#pasteBox', '好的，結果如下：{"name":"測試人","company":"某某銀行","tel":"(02)2222-3333","email":"ming.wang@chenguang-demo.com.tw"}')
        pg.click('[data-pasteok="4"]')
        f3 = pg.evaluate('_tool.CARDS[3].f')
        ok('貼上 AI 回覆', f3['name'] == '測試人' and f3['tel'] == '02-2222-3333' and f3['category'] == '金融保險', f3)
        ok('同一批重複提醒', '與第 1 張重複' in pg.inner_text('[data-card="4"]'))
        pg.select_option('[data-s=method]', 'ocr')
        pg.click('[data-act=clearAll]'); pg.click('[data-act=clearYes]')
        ok('清空這一批', pg.evaluate('_tool.CARDS.length') == 0)

        # ---------- 沒有伺服器（例如 GitHub 線上版）／安全 ----------
        c2 = b.new_context(service_workers='block'); c2.route('**/visitor-badge.laobi.icu/**', lambda r: r.abort()); c2.route(GATE, fake_license)
        c2.add_init_script("localStorage.setItem('businessCardScannerEntrySerial','GOOD'); localStorage.setItem('bcs.warnSeen','1')")
        np = c2.new_page(); np.route('**/api/ping', lambda r: r.abort()); np.goto(BASE); np.wait_for_timeout(900)
        ok('沒有伺服器時顯示下載與說明', '沒有連上本機伺服器' in np.inner_text('#outBox') and np.locator('[data-act=write]').count() == 0)
        np.close(); c2.close()
        try:
            rq = urllib.request.Request(BASE + 'api/save', data=b'{}', headers={'Origin': 'https://evil.example', 'Content-Type': 'application/json'})
            urllib.request.urlopen(rq); ok('擋外部來源', False)
        except urllib.error.HTTPError as e: ok('擋外部來源', e.code == 403, e.code)
        try:
            urllib.request.urlopen(BASE + 'server_config.json'); ok('不提供設定檔', False)
        except urllib.error.HTTPError as e: ok('不提供設定檔', e.code == 404, e.code)

        # ---------- 備份還原（只含設定） ----------
        pg.click('[data-act=settings]')
        if pg.locator('#modalBox details[data-sec=data][open]').count() == 0: pg.click('#modalBox details[data-sec=data] > summary')
        with pg.expect_download() as dl: pg.click('[data-act=backup]')
        path = os.path.join(SHOTS, 'backup.json'); dl.value.save_as(path)
        j = json.load(open(path, encoding='utf-8'))
        ok('備份檔格式', j.get('app') == 'business-card-scanner' and j['state']['relation'] == '潛在客戶')
        pg.click('[data-act=wipe]'); pg.click('[data-act=wipeYes]')
        ok('清除後回到預設', pg.evaluate('_tool.S.relation') == '')
        ok('清除全部資料不會登出', pg.locator('#entryGate.hidden').count() == 1)
        pg.click('[data-act=settings]')
        if pg.locator('#modalBox details[data-sec=data][open]').count() == 0: pg.click('#modalBox details[data-sec=data] > summary')
        pg.set_input_files('#restoreFile', path); pg.wait_for_timeout(300)
        ok('從備份還原', pg.evaluate('_tool.S.relation') == '潛在客戶')

        # ---------- AI 設定（不連外） ----------
        ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=BASE.rstrip('/'))
        pg.click('[data-act=aiCopy]') if pg.locator('[data-act=aiCopy]').count() else None
        pg.set_input_files('#pick', SAMPLES[:1]); pg.wait_for_timeout(600)
        pg.click('[data-act=aiCopy]'); pg.wait_for_timeout(200)
        ok('複製提示詞', '不要猜測' in pg.evaluate('navigator.clipboard.readText()'))
        pg.click('[data-act=clearAll]'); pg.click('[data-act=clearYes]')
        pg.click('[data-act=settings]')
        if pg.locator('#modalBox details[data-sec=ai][open]').count() == 0: pg.click('#modalBox details[data-sec=ai] > summary')
        ok('AI 設定有 7 家', pg.locator('#aiProv option').count() == 7)
        pg.fill('#aiKey', 'sample-value-123')
        ok('金鑰只存本機', 'sample-value-123' in (pg.evaluate("localStorage.getItem('bcs.ai')") or ''))
        pg.select_option('#aiProv', 'custom'); pg.wait_for_timeout(200)
        ok('切到自訂端點會出現網址欄', pg.locator('#aiBase').count() == 1)
        pg.click('[data-ai-clear]'); pg.click('#modalBox [data-act=close]')
        ok('Gemini 舊模型自動換新', pg.evaluate("TOOL_AI.geminiModelFix('gemini-2.0-flash')") != 'gemini-2.0-flash')

        pg.click('[data-act=settings]')
        if pg.locator('#modalBox details[data-sec=lic][open]').count() == 0: pg.click('#modalBox details[data-sec=lic] > summary')
        pg.click('[data-act=logout]'); pg.wait_for_timeout(300)
        ok('登出後閘門出現', pg.locator('#entryGate:not(.hidden)').count() == 1)
        pg.fill('#entryGateSerial', 'GOOD'); pg.click('#btnEntryGateConfirm'); pg.wait_for_timeout(500)
        # ---------- PWA、手冊、列印 ----------
        pg.wait_for_timeout(800)
        ok('service worker 已註冊', pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>!!r)"))
        mf = json.loads(urllib.request.urlopen(BASE + 'manifest.json').read().decode('utf-8'))
        ok('manifest 圖示', len(mf.get('icons', [])) == 3 and all(os.path.exists(os.path.join(ROOT, i['src'])) for i in mf['icons']))
        sw = open(os.path.join(ROOT, 'service-worker.js'), encoding='utf-8').read()
        ok('SW 只刪自己前綴的快取', "k.indexOf(CACHE_NAME.replace(" in sw)
        ok('SW 快取清單含 xlsx.js', "'./xlsx.js'" in sw)
        pg.emulate_media(media='print')
        ok('列印有浮水印', pg.evaluate("getComputedStyle(document.getElementById('pdfWatermark')).display") == 'flex')
        pg.emulate_media(media='screen')
        mp = ctx.new_page(); mp.goto(BASE + 'manual.html')
        ok('手冊有完整版創作者資料', mp.locator('#creator .mk-creator').count() == 1 and len(mp.inner_text('#creator')) > 400)
        ok('手冊有手冊計數器', mp.locator('img[src*="m255525.businesscardscanner.manual"]').count() == 1)
        ok('手冊有非官方聲明', '非官方工具' in mp.inner_text('body'))
        mp.close()

        # ---------- 手機寬度 ----------
        pg.set_input_files('#pick', SAMPLES[:2]); pg.wait_for_timeout(800)
        pg.evaluate('_tool.CARDS.forEach(c=>{c.st="done"; c.f.name="王小明"; c.f.company="晨光數位科技股份有限公司"}); _tool.S.open=-2; _tool.refresh()')
        pg.set_viewport_size({'width': 390, 'height': 800}); pg.wait_for_timeout(300)
        ok('390px 不橫向捲動', pg.evaluate("document.documentElement.scrollWidth <= 391"), pg.evaluate("document.documentElement.scrollWidth"))
        pg.screenshot(path=os.path.join(SHOTS, 'mobile.png'), full_page=True)
        pg.set_viewport_size({'width': 1280, 'height': 900}); pg.screenshot(path=os.path.join(SHOTS, 'desktop.png'), full_page=True)
        ok('全程沒有 JS 錯誤', not errs, errs)
        b.close()
finally:
    srv.terminate()
    shutil.rmtree(TMP, ignore_errors=True)

print('\n' + ('全部通過' if not fails else '失敗 %d 項：%s' % (len(fails), '、'.join(fails))))
sys.exit(1 if fails else 0)

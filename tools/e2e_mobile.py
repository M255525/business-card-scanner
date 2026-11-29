# 手機尺寸端對端測試：python tools/e2e_mobile.py [截圖資料夾]
# 用 Chromium 模擬 iPhone 13／Pixel 7／iPhone SE，靜態伺服器 port 8924（不開 server.py＝線上版情境）。
# 真的從 jsDelivr 下載 Tesseract.js 辨識 tools/samples；序號閘門用假回應、擋訪客計數器。
import sys, io, os, json, subprocess, time, urllib.request
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', line_buffering=True)
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SHOTS = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'tools', '_shots', 'mobile'); os.makedirs(SHOTS, exist_ok=True)
PORT = 8924; BASE = 'http://127.0.0.1:%d/' % PORT
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(40):
    try: urllib.request.urlopen(BASE, timeout=1); break
    except Exception: time.sleep(.25)
SAMPLES = [os.path.join(ROOT, 'tools', 'samples', 'sample%d.png' % i) for i in (1, 2)]
GATE = 'https://script.google.com/macros/s/AKfycbzXbrY6EpZvvi8xIhTS4HA_1YHjBUVt0eSvldLyx29qLg3aAWEgyVciqElMJEWuznPw2w/exec*'
def fake(route):
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'valid': True, 'expiresAt': '2099-12-31T00:00:00+08:00', 'headcountLimit': 5, 'headcountRemaining': 4}))
OVF = "(()=>{const w=document.documentElement.clientWidth;const bad=[];document.querySelectorAll('body *').forEach(e=>{const r=e.getBoundingClientRect();if(r.width&&r.right>w+2&&getComputedStyle(e).position!=='fixed'){let p=e,sc=false;while(p=p.parentElement){const o=getComputedStyle(p).overflowX;if(o==='auto'||o==='scroll'||o==='hidden'){sc=true;break}}if(!sc)bad.push((e.id||e.className||e.tagName)+':'+Math.round(r.right))}});return {sw:document.documentElement.scrollWidth,w,bad:bad.slice(0,8)}})()"
fails = []
def ok(n, c, x=''):
    print(('✓ ' if c else '✗ ') + n + ('  ' + str(x) if x and not c else '')); 
    if not c: fails.append(n)
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        for dev in ('iPhone 13', 'Pixel 7', 'iPhone SE'):
            d = dict(p.devices[dev]); d.pop('default_browser_type', None)
            ctx = b.new_context(**d, accept_downloads=True)
            ctx.route('**/visitor-badge.laobi.icu/**', lambda r: r.abort()); ctx.route(GATE, fake)
            pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            tag = dev.replace(' ', '')
            pg.goto(BASE); pg.wait_for_timeout(900)
            pg.screenshot(path=os.path.join(SHOTS, tag + '_1gate.png'))
            ok(dev + ' 第一次打開是灰色提示不是紅字', 'bad' not in pg.get_attribute('#entryGateStatus', 'class') and '請輸入登入序號' in pg.inner_text('#entryGateStatus'))
            if dev == 'iPhone 13':
                pg.click('#btnEntryGateConfirm'); pg.wait_for_timeout(300)
                ok(dev + ' 空白按確認才變紅字', 'bad' in pg.get_attribute('#entryGateStatus', 'class'))
            pg.fill('#entryGateSerial', 'GOOD'); pg.click('#btnEntryGateConfirm'); pg.wait_for_timeout(600)
            pg.screenshot(path=os.path.join(SHOTS, tag + '_2warn.png'))
            if pg.locator('#modal.show').count(): pg.click('#modalBox [data-act=close]')
            pg.wait_for_timeout(300)
            o = pg.evaluate(OVF); ok(dev + ' 首頁沒有橫向捲動', o['sw'] <= o['w'] + 1 and not o['bad'], o)
            pg.screenshot(path=os.path.join(SHOTS, tag + '_3home.png'), full_page=True)
            ok(dev + ' 有拍照 input（capture=environment）', pg.locator('#cam[capture=environment]').count() == 1)
            ok(dev + ' 沒有伺服器時顯示下載說明', '沒有連上本機伺服器' in pg.inner_text('#outBox'))
            if dev == 'iPhone 13':
                t0 = time.time()
                pg.set_input_files('#pick', SAMPLES); pg.wait_for_timeout(1200)
                pg.click('[data-act=run]')
                pg.wait_for_function('_tool.CARDS.every(c=>c.st==="done"||c.st==="err") && !_tool.V.busy', timeout=300000)
                print('  OCR 兩張耗時 %.0f 秒' % (time.time() - t0))
                ok(dev + ' 辨識完成', pg.evaluate('_tool.CARDS.filter(c=>c.st==="done").length') == 2)
                o = pg.evaluate(OVF); ok(dev + ' 校對畫面沒有橫向捲動', o['sw'] <= o['w'] + 1 and not o['bad'], o)
                pg.screenshot(path=os.path.join(SHOTS, tag + '_4review.png'), full_page=True)
                with pg.expect_download() as dl: pg.click('[data-act=dlx]')
                ok(dev + ' 下載 xlsx', dl.value.suggested_filename.endswith('.xlsx'), dl.value.suggested_filename)
                pg.click('[data-act=settings]'); pg.wait_for_timeout(300)
                pg.screenshot(path=os.path.join(SHOTS, tag + '_5settings.png'))
                pg.click('[data-act=close]')
            ok(dev + ' 沒有 JS 錯誤', not errs, errs)
            ctx.close()
        b.close()
finally:
    srv.terminate()
print('失敗 %d 項' % len(fails) if fails else '全部通過')
sys.exit(1 if fails else 0)

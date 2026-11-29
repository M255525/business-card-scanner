# -*- coding: utf-8 -*-
"""名片掃描整理器：本機伺服器（只綁 127.0.0.1）

  python server.py            → 開 http://127.0.0.1:8913/ ，網頁辨識完的名片可直接寫進你指定路徑的 Excel
  python server.py --port 8923 --no-browser

- 只用 Python 標準函式庫＋openpyxl（pip install openpyxl）。
- 名片資料只在這台電腦：網頁 → 本機伺服器 → 你指定的 .xlsx，不會傳到網路上。
- 查詢名片：POST /api/folder 讀一個資料夾（可含子資料夾）裡的 .xlsx／.csv，只讀不改。
- Excel 結構：「名片總表」（全部名片）＋每個產業類別一張工作表＋「分類統計」；
  已存在的檔案會附加，依 Email → 手機 → 姓名＋公司 判斷重複（略過或更新）。
"""
import argparse, base64, datetime, io, json, os, re, sys, threading, webbrowser
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

if sys.stdout and hasattr(sys.stdout, 'buffer'):
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', line_buffering=True)

ROOT = os.path.dirname(os.path.abspath(__file__))
VERSION = '1.0'
CONF = os.environ.get('BCS_CONF') or os.path.join(ROOT, 'server_config.json')  # 記住上次的 Excel 路徑（gitignore；測試用 BCS_CONF 指到暫存檔）
DEFAULT_XLSX = os.path.join(os.path.expanduser('~'), 'Documents', '名片資料', '名片總表.xlsx')

# 欄位順序要和 data.js 的 FIELDS 一致
FIELDS = [('name', '姓名'), ('nameEn', '英文姓名'), ('company', '公司／單位'), ('title', '職稱'), ('dept', '部門'),
          ('mobile', '手機'), ('tel', '電話'), ('ext', '分機'), ('fax', '傳真'), ('email', 'Email'), ('web', '網址'),
          ('address', '地址'), ('taxId', '統一編號'), ('line', 'LINE ID'), ('category', '產業類別'), ('relation', '關係'),
          ('tags', '標籤'), ('note', '備註')]
HEAD = ['編號'] + [f[1] for f in FIELDS] + ['名片圖檔', '建立時間', '更新時間']
MAIN_SHEET, STAT_SHEET = '名片總表', '分類統計'
WIDTH = {'編號': 7, '姓名': 11, '英文姓名': 16, '公司／單位': 28, '職稱': 13, '部門': 13, '手機': 15, '電話': 15, '分機': 7, '傳真': 15,
         'Email': 28, '網址': 24, '地址': 36, '統一編號': 11, 'LINE ID': 14, '產業類別': 11, '關係': 9, '標籤': 14, '備註': 30,
         '名片圖檔': 18, '建立時間': 17, '更新時間': 17}
LOCK = threading.Lock()


def load_conf():
    try:
        with open(CONF, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


def save_conf(c):
    try:
        with open(CONF, 'w', encoding='utf-8') as f:
            json.dump(c, f, ensure_ascii=False, indent=1)
    except Exception:
        pass


MAX_PATHS = 20


def remember_path(paths, p, front=True):
    """把路徑加進常用清單（同一個檔案不分大小寫只留一筆）；front=True 時新的放最前面"""
    rest = [x for x in paths if os.path.normcase(x) != os.path.normcase(p)]
    return ([p] + rest if front else rest + [p])[:MAX_PATHS]


def digits(v):
    return re.sub(r'\D', '', str(v or ''))


def dup_key(r):
    e = str(r.get('email') or '').strip().lower()
    if e:
        return 'e:' + e
    m = digits(str(r.get('mobile') or '').split('/')[0])
    if len(m) >= 9:
        return 'm:' + re.sub(r'^886', '0', m)
    n = re.sub(r'\s', '', str(r.get('name') or ''))
    c = re.sub(r'\s', '', str(r.get('company') or ''))
    return ('n:' + n + '|' + c) if n else ''


def norm_path(p):
    p = os.path.expandvars(os.path.expanduser(str(p or '').strip().strip('"')))
    if not p:
        raise ValueError('請輸入 Excel 檔案路徑')
    if not p.lower().endswith('.xlsx'):
        if os.path.isdir(p) or p.endswith(('\\', '/')):
            p = os.path.join(p, '名片總表.xlsx')
        else:
            p += '.xlsx'
    if not os.path.isabs(p):
        raise ValueError('請輸入完整路徑，例如 C:\\Users\\你\\Documents\\名片總表.xlsx')
    return os.path.normpath(p)


def safe_name(s):
    s = re.sub(r'[\\/:*?"<>|\r\n\t]', '_', str(s or '')).strip(' ._')
    return s[:40] or '名片'


def read_existing(ws):
    """讀名片總表 → list[dict]（用表頭對欄位，使用者自己加的欄位也保留）"""
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        return [], HEAD[:]
    head = [str(h) if h is not None else '' for h in rows[0]]
    out = []
    for row in rows[1:]:
        if row is None or all(v in (None, '') for v in row):
            continue
        out.append({head[i]: ('' if v is None else v) for i, v in enumerate(row) if i < len(head) and head[i]})
    extra = [h for h in head if h and h not in HEAD]
    return out, HEAD + extra


def style_sheet(ws, head):
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter
    hf, fill = Font(bold=True, color='FFFFFF', name='Microsoft JhengHei'), PatternFill('solid', fgColor='2F3E52')
    for i, h in enumerate(head, 1):
        c = ws.cell(row=1, column=i)
        c.font, c.fill, c.alignment = hf, fill, Alignment(vertical='center')
        ws.column_dimensions[get_column_letter(i)].width = WIDTH.get(h, 14)
    ws.freeze_panes = 'C2'
    if ws.max_row > 1:
        ws.auto_filter.ref = 'A1:%s%d' % (get_column_letter(len(head)), ws.max_row)


def write_rows(ws, head, recs):
    from openpyxl.styles import Font
    ws.append(head)
    for r in recs:
        ws.append([str(r.get(h, '')) if h != '編號' else r.get(h, '') for h in head])
    # 名片圖檔欄做成超連結
    if '名片圖檔' in head:
        ci = head.index('名片圖檔') + 1
        for row in range(2, ws.max_row + 1):
            c = ws.cell(row=row, column=ci)
            if c.value:
                c.hyperlink = str(c.value)
                c.font = Font(color='1F5FBF', underline='single')
    # 電話、統編維持文字（不讓 Excel 吃掉開頭的 0）
    for h in ('手機', '電話', '傳真', '統一編號', '分機'):
        if h in head:
            ci = head.index(h) + 1
            for row in range(2, ws.max_row + 1):
                ws.cell(row=row, column=ci).number_format = '@'
    style_sheet(ws, head)


def save_cards(path, cards, mode='skip', by_cat=True, save_images=False):
    from openpyxl import Workbook, load_workbook
    path = norm_path(path)
    folder = os.path.dirname(path)
    os.makedirs(folder, exist_ok=True)
    now = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
    with LOCK:
        if os.path.exists(path):
            try:
                wb = load_workbook(path)
            except PermissionError:
                raise ValueError('Excel 檔正被其他程式開著（例如 Excel），請先關閉再寫入')
            except Exception as e:
                raise ValueError('這個檔案打不開，可能不是 .xlsx：%s' % e)
            ws = wb[MAIN_SHEET] if MAIN_SHEET in wb.sheetnames else None
            existing, head = read_existing(ws) if ws is not None else ([], HEAD[:])
        else:
            wb, existing, head = Workbook(), [], HEAD[:]
            wb.remove(wb.active)
        index = {}
        for i, r in enumerate(existing):
            k = dup_key({f: r.get(lbl, '') for f, lbl in FIELDS})
            if k:
                index.setdefault(k, i)
        next_no = max([int(r.get('編號') or 0) for r in existing if str(r.get('編號') or '').isdigit()] + [0]) + 1
        added = updated = skipped = 0
        result = []
        img_dir = os.path.join(folder, '名片圖檔')
        for card in cards:
            f = card.get('fields') or {}
            rec = {lbl: str(f.get(k, '') or '').strip() for k, lbl in FIELDS}
            if not any(rec.values()):
                result.append('empty')
                skipped += 1
                continue
            k = dup_key(f)
            img_rel = ''
            if save_images and card.get('image'):
                m = re.match(r'^data:image/(jpeg|png|webp);base64,(.+)$', card['image'], re.S)
                if m:
                    os.makedirs(img_dir, exist_ok=True)
                    ext = 'jpg' if m.group(1) == 'jpeg' else m.group(1)
                    base = '%s_%s_%s' % (datetime.datetime.now().strftime('%Y%m%d'), safe_name(rec['姓名'] or rec['英文姓名']), safe_name(rec['公司／單位']))
                    fn, n = base + '.' + ext, 2
                    while os.path.exists(os.path.join(img_dir, fn)):
                        fn, n = '%s_%d.%s' % (base, n, ext), n + 1
                    with open(os.path.join(img_dir, fn), 'wb') as fp:
                        fp.write(base64.b64decode(m.group(2)))
                    img_rel = '名片圖檔/' + fn
            if k and k in index:
                if mode == 'update':
                    old = existing[index[k]]
                    for lbl, v in rec.items():
                        if v:
                            old[lbl] = v
                    if img_rel:
                        old['名片圖檔'] = img_rel
                    old['更新時間'] = now
                    updated += 1
                    result.append('updated')
                else:
                    skipped += 1
                    result.append('dup')
                continue
            rec.update({'編號': next_no, '名片圖檔': img_rel, '建立時間': now, '更新時間': ''})
            next_no += 1
            existing.append(rec)
            if k:
                index[k] = len(existing) - 1
            added += 1
            result.append('added')
        # 重建：總表、各類別、統計（使用者另外加的其他工作表保留不動）
        cats = []
        for r in existing:
            c = r.get('產業類別') or '其他'
            if c not in cats:
                cats.append(c)
        managed = [MAIN_SHEET, STAT_SHEET] + ['類別-' + c for c in cats] + [s for s in wb.sheetnames if s.startswith('類別-')]
        for s in list(wb.sheetnames):
            if s in managed:
                del wb[s]
        ws = wb.create_sheet(MAIN_SHEET, 0)
        write_rows(ws, head, existing)
        if by_cat:
            for i, c in enumerate(sorted(cats)):
                write_rows(wb.create_sheet(('類別-' + c)[:31]), head, [r for r in existing if (r.get('產業類別') or '其他') == c])
        st = wb.create_sheet(STAT_SHEET, 1)
        st.append(['產業類別', '張數'])
        for c in sorted(cats, key=lambda c: -sum(1 for r in existing if (r.get('產業類別') or '其他') == c)):
            st.append([c, sum(1 for r in existing if (r.get('產業類別') or '其他') == c)])
        st.append([])
        st.append(['關係', '張數'])
        rels = {}
        for r in existing:
            rels[r.get('關係') or '（未填）'] = rels.get(r.get('關係') or '（未填）', 0) + 1
        for k2, v in sorted(rels.items(), key=lambda x: -x[1]):
            st.append([k2, v])
        st.append([])
        st.append(['合計', len(existing)])
        st.append(['最後寫入', now])
        style_sheet(st, ['產業類別', '張數'])
        st.freeze_panes = None
        wb.active = 0
        tmp = path + '.tmp'
        try:
            wb.save(tmp)
            os.replace(tmp, path)
        except PermissionError:
            try:
                os.remove(tmp)
            except Exception:
                pass
            raise ValueError('Excel 檔正被其他程式開著（例如 Excel），請先關閉再寫入')
    return {'ok': True, 'path': path, 'added': added, 'updated': updated, 'skipped': skipped, 'total': len(existing), 'result': result,
            'categories': len(cats), 'imageDir': img_dir if save_images else ''}


def check_path(path):
    path = norm_path(path)
    info = {'ok': True, 'path': path, 'exists': os.path.exists(path), 'count': 0, 'folderExists': os.path.isdir(os.path.dirname(path))}
    if info['exists']:
        try:
            from openpyxl import load_workbook
            wb = load_workbook(path, read_only=True)
            if MAIN_SHEET in wb.sheetnames:
                info['count'] = max(0, wb[MAIN_SHEET].max_row - 1)
            wb.close()
        except Exception as e:
            info['warn'] = '檔案打不開：%s' % e
    return info


# ---------- 查詢名片：讀一個資料夾裡的 Excel／CSV（只讀不改） ----------
MAX_FILES, MAX_ROWS = 300, 50000
SEARCHED = set()   # 查過的資料夾（只有這些資料夾底下的檔案可以用 /api/img 看、/api/reveal 打開）
IMG_EXT = ('.jpg', '.jpeg', '.png', '.webp')


def cell_str(v):
    if v is None:
        return ''
    if isinstance(v, datetime.datetime):
        return v.strftime('%Y-%m-%d %H:%M') if (v.hour or v.minute) else v.strftime('%Y-%m-%d')
    if isinstance(v, datetime.date):
        return v.strftime('%Y-%m-%d')
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def pick_sheets(names):
    """和 data.js 的 pickSheets 相同：有名片總表只讀它（類別-○○ 是副本），否則跳過分類統計與類別-○○"""
    if MAIN_SHEET in names:
        return [MAIN_SHEET]
    return [n for n in names if n != STAT_SHEET and not n.startswith('類別-')]


def read_table_file(fp):
    ext = os.path.splitext(fp)[1].lower()
    if ext == '.csv':
        import csv
        with open(fp, 'rb') as f:
            raw = f.read()
        txt = None
        for enc in ('utf-8-sig', 'cp950'):
            try:
                txt = raw.decode(enc)
                break
            except UnicodeDecodeError:
                pass
        if txt is None:
            raise ValueError('看不懂這個 CSV 的編碼')
        rows = [[re.sub(r'^="(.*)"$', r'\1', c) for c in r] for r in csv.reader(io.StringIO(txt))]
        return [{'name': os.path.basename(fp), 'rows': rows}]
    from openpyxl import load_workbook
    try:
        wb = load_workbook(fp, read_only=True, data_only=True)
    except PermissionError:
        raise ValueError('檔案被鎖住（可能正在 Excel 裡開著），請關閉後再讀一次')
    try:
        out = []
        for n in pick_sheets(wb.sheetnames):
            ws = wb[n]
            if not hasattr(ws, 'iter_rows'):
                continue
            out.append({'name': n, 'rows': [[cell_str(v) for v in r] for r in ws.iter_rows(values_only=True)]})
        return out
    finally:
        wb.close()


def norm_dir(folder):
    d = os.path.expandvars(os.path.expanduser(str(folder or '').strip().strip('"')))
    if not d:
        raise ValueError('請輸入資料夾路徑')
    if not os.path.isabs(d):
        raise ValueError('請輸入完整路徑，例如 C:\\Users\\你\\Documents\\名片資料')
    d = os.path.normpath(d)
    if os.path.isfile(d):   # 給了檔案就用它所在的資料夾
        d = os.path.dirname(d)
    if not os.path.isdir(d):
        raise ValueError('找不到這個資料夾：%s' % d)
    return d


def read_folder(folder, sub=False):
    d = norm_dir(folder)
    found = []
    for base, dirs, files in os.walk(d):
        dirs[:] = sorted(x for x in dirs if not x.startswith('.') and x != '名片圖檔') if sub else []
        for f in sorted(files):
            if f.startswith(('~$', '.')) or not f.lower().endswith(('.xlsx', '.xlsm', '.csv')):
                continue
            found.append(os.path.join(base, f))
        if len(found) > MAX_FILES:
            break
    more = len(found) > MAX_FILES
    found = found[:MAX_FILES]
    out, total = [], 0
    for fp in found:
        item = {'file': os.path.relpath(fp, d).replace('\\', '/'), 'path': fp, 'dir': os.path.dirname(fp),
                'mtime': datetime.datetime.fromtimestamp(os.path.getmtime(fp)).strftime('%Y-%m-%d %H:%M'), 'sheets': []}
        if total >= MAX_ROWS:
            item['error'] = '資料太多，這個檔沒有讀（上限 %d 列）' % MAX_ROWS
        else:
            try:
                item['sheets'] = read_table_file(fp)
                total += sum(len(x['rows']) for x in item['sheets'])
            except ValueError as e:
                item['error'] = str(e)
            except Exception as e:
                item['error'] = '打不開：%s' % e
        out.append(item)
    SEARCHED.add(os.path.normcase(d))
    return {'ok': True, 'folder': d, 'files': out, 'more': more}


def allowed_file(p, exts):
    p = os.path.normpath(str(p or ''))
    if not os.path.isabs(p) or not p.lower().endswith(exts) or not os.path.isfile(p):
        return ''
    n = os.path.normcase(p)
    return p if any(n.startswith(x.rstrip('\\/') + os.sep) for x in SEARCHED) else ''


def pick_dir(initial):
    """跳出「選擇資料夾」視窗（在伺服器這台電腦上）"""
    import tkinter as tk
    from tkinter import filedialog
    out = {}

    def run():
        root = tk.Tk()
        root.withdraw()
        root.attributes('-topmost', True)
        d = initial if initial and os.path.isdir(initial) else os.path.dirname(DEFAULT_XLSX)
        out['p'] = filedialog.askdirectory(parent=root, title='選擇放名片 Excel 的資料夾', initialdir=d if os.path.isdir(d) else os.path.expanduser('~'))
        root.destroy()
    t = threading.Thread(target=run)
    t.start()
    t.join(600)
    return os.path.normpath(out['p']) if out.get('p') else ''


def pick_path(initial):
    """跳出 Windows 的「另存新檔」視窗讓使用者選位置（在伺服器這台電腦上）"""
    import tkinter as tk
    from tkinter import filedialog
    out = {}

    def run():
        root = tk.Tk()
        root.withdraw()
        root.attributes('-topmost', True)
        d, f = (os.path.split(initial) if initial else (os.path.dirname(DEFAULT_XLSX), '名片總表.xlsx'))
        p = filedialog.asksaveasfilename(parent=root, title='選擇要寫入的名片 Excel 檔（已存在的檔案會附加，不會覆蓋）', initialdir=d if os.path.isdir(d) else os.path.expanduser('~'),
                                         initialfile=f, defaultextension='.xlsx', filetypes=[('Excel 活頁簿', '*.xlsx')], confirmoverwrite=False)
        root.destroy()
        out['p'] = p
    t = threading.Thread(target=run)
    t.start()
    t.join(600)
    return out.get('p') or ''


def open_folder(path):
    path = norm_path(path)
    d = os.path.dirname(path)
    if os.name == 'nt' and os.path.isdir(d):
        if os.path.exists(path):
            import subprocess
            subprocess.Popen(['explorer', '/select,', path])
        else:
            os.startfile(d)
        return True
    return False


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def _allowed(self):
        host = (self.headers.get('Host') or '').split(':')[0]
        if host not in ('127.0.0.1', 'localhost'):
            return False
        o = self.headers.get('Origin')
        return (not o) or re.match(r'^http://(127\.0\.0\.1|localhost)(:\d+)?$', o) is not None

    def _json(self, code, obj):
        b = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path.startswith('/api/'):
            if not self._allowed():
                return self._json(403, {'ok': False, 'error': '只接受本機連線'})
            if self.path.startswith('/api/ping'):
                c = load_conf()
                return self._json(200, {'ok': True, 'app': 'business-card-scanner', 'version': VERSION, 'path': c.get('path') or DEFAULT_XLSX, 'def': DEFAULT_XLSX, 'paths': c.get('paths') or []})
            if self.path.startswith('/api/img?'):
                from urllib.parse import urlparse, parse_qs
                p = allowed_file((parse_qs(urlparse(self.path).query).get('path') or [''])[0], IMG_EXT)
                if not p:
                    return self._json(404, {'ok': False, 'error': '找不到這張圖'})
                with open(p, 'rb') as f:
                    data = f.read()
                ext = os.path.splitext(p)[1].lower()
                self.send_response(200)
                self.send_header('Content-Type', {'.png': 'image/png', '.webp': 'image/webp'}.get(ext, 'image/jpeg'))
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            return self._json(404, {'ok': False, 'error': '沒有這個功能'})
        if any(seg in self.path for seg in ('server_config.json', '/.git')):
            return self._json(404, {'ok': False})
        return super().do_GET()

    def do_POST(self):
        if not self._allowed():
            return self._json(403, {'ok': False, 'error': '只接受本機連線'})
        try:
            n = int(self.headers.get('Content-Length') or 0)
            if n > 200 * 1024 * 1024:
                return self._json(413, {'ok': False, 'error': '一次送太多，請分批寫入'})
            body = json.loads(self.rfile.read(n).decode('utf-8') or '{}')
            if self.path == '/api/save':
                res = save_cards(body.get('path'), body.get('cards') or [], body.get('mode') or 'skip', body.get('byCategory', True), bool(body.get('saveImages')))
                c = load_conf()
                c['path'] = res['path']
                old = c.get('paths') or []
                if not any(os.path.normcase(x) == os.path.normcase(res['path']) for x in old):  # 寫入成功的新路徑自動記進常用（加在最後，不打亂順序）
                    old = remember_path(old, res['path'], front=False)
                c['paths'] = old
                save_conf(c)
                res['paths'] = c['paths']
                return self._json(200, res)
            if self.path == '/api/paths':
                # 常用儲存路徑：整份清單由網頁送來（新增、移除、改順序都一樣），存在本機 server_config.json
                out = []
                for p in body.get('paths') or []:
                    out = remember_path(out, norm_path(p), front=False)
                c = load_conf()
                c['paths'] = out[:MAX_PATHS]
                save_conf(c)
                return self._json(200, {'ok': True, 'paths': c['paths']})
            if self.path == '/api/check':
                return self._json(200, check_path(body.get('path')))
            if self.path == '/api/pick':
                p = pick_path(body.get('path') or '')
                return self._json(200, {'ok': True, 'path': norm_path(p) if p else ''})
            if self.path == '/api/folder':
                return self._json(200, read_folder(body.get('folder'), bool(body.get('sub'))))
            if self.path == '/api/pickdir':
                return self._json(200, {'ok': True, 'folder': pick_dir(body.get('folder') or '')})
            if self.path == '/api/reveal':
                p = allowed_file(body.get('path'), ('.xlsx', '.xlsm', '.csv') + IMG_EXT)
                if p and os.name == 'nt':
                    import subprocess
                    subprocess.Popen(['explorer', '/select,', p])
                return self._json(200, {'ok': bool(p)})
            if self.path == '/api/open':
                return self._json(200, {'ok': open_folder(body.get('path'))})
            return self._json(404, {'ok': False, 'error': '沒有這個功能'})
        except ValueError as e:
            return self._json(400, {'ok': False, 'error': str(e)})
        except Exception as e:
            return self._json(500, {'ok': False, 'error': ('讀取失敗：%s' if self.path == '/api/folder' else '寫入失敗：%s') % e})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8913)
    ap.add_argument('--no-browser', action='store_true')
    a = ap.parse_args()
    try:
        import openpyxl  # noqa
    except ImportError:
        print('缺少 openpyxl，請先執行：pip install openpyxl')
        sys.exit(1)
    srv = ThreadingHTTPServer(('127.0.0.1', a.port), Handler)
    url = 'http://127.0.0.1:%d/' % a.port
    print('名片掃描整理器 本機伺服器：' + url)
    print('（關閉這個視窗就會停止；名片資料只寫到你指定的 Excel，不會上傳）')
    if not a.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()

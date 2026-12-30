# business-card-scanner — 名片掃描整理器

批次上傳名片照片 → 逐張辨識（瀏覽器內 Tesseract.js 中英文 OCR，或使用者自己的 AI 金鑰看圖）→ `data.js` 規則拆成 18 個欄位＋判斷產業類別 → 逐張校對 → **本機伺服器 `server.py` 寫進使用者指定路徑的 Excel**（附加、去重、各類別工作表、分類統計、名片照片另存＋超連結）。沒開伺服器（例如 GitHub Pages 線上版）時改成下載 xlsx／CSV。另有「🔎 查詢名片」分頁讀一個資料夾裡的名片 Excel 來查。2026-11-29 由 tool-scaffold 建立，使用者要求「標準五件套＋序號登入，參考講義出題試卷工坊」。

- **2026-11-29 已上線** <https://m255525.github.io/business-card-scanner/>（`publish.mjs`：建 repo＋push → 開 Pages → 補 master 部署規則 → workflow_dispatch）。程式牆 `REPO_META`、github-dashboard、AI 工具導航已登記。改版後升 `service-worker.js` 的 `CACHE_NAME` 再 push。

## 執行
- 本機版：`python server.py`（或雙擊 `啟動名片掃描.bat`）→ http://127.0.0.1:8913/ 。只用標準庫＋openpyxl。`--port`、`--no-browser`。程式牆 `LOCAL_APPS` 是 `kind:'server'`、`cmd: python server.py --no-browser`；`.claude/launch.json` 也是跑 server.py。
- 線上版：GitHub Pages（只有下載，沒有寫入指定路徑）。網頁只在 hostname 是 127.0.0.1／localhost 時才 `ping` 伺服器。

## server.py
- 只綁 127.0.0.1，`/api/*` 檢查 Host（127.0.0.1／localhost）與 Origin（只收本機），擋外部網站打本機 API；不提供 `server_config.json`、`.git`。
- `GET /api/ping`（回上次路徑，預設 `~/Documents/名片資料/名片總表.xlsx`）、`POST /api/check {path}`、`POST /api/save {path, cards:[{fields, image}], mode:'skip'|'update', byCategory, saveImages}`、`POST /api/pick`（tkinter 另存新檔視窗，跳在伺服器那台電腦）、`POST /api/open`（檔案總管選取該檔）。
- 路徑規則 `norm_path`：要絕對路徑；資料夾或結尾斜線 → 補 `名片總表.xlsx`；沒副檔名補 `.xlsx`；資料夾不存在自動建。
- 寫入：讀「名片總表」（用表頭對欄位，**使用者自己加的欄位保留**）→ 依 `dup_key`（Email → 手機 → 姓名＋公司，與 `data.js` 的 `dupKey` 相同）略過或更新 → 重建「名片總表」「分類統計」「類別-○○」（使用者自己的其他工作表不動）→ 先存 `.tmp` 再 `os.replace`。Excel 開著時回「請先關閉」。電話、統編、分機設文字格式。照片存 Excel 旁 `名片圖檔/日期_姓名_公司.jpg`。
- 設定檔 `server_config.json`（gitignore）記上次路徑；測試用環境變數 `BCS_CONF` 指到暫存檔。
- **欄位順序 `FIELDS` 兩邊要一致**（`data.js` 與 `server.py`）。
- **常用儲存路徑**（2026-11-29 使用者要求「增加儲存路徑，但原路徑可以修改」）：`server_config.json` 的 `paths`（最多 20 筆，不分大小寫去重），`POST /api/paths {paths}` 整份覆寫；`/api/save` 成功時新路徑自動加在最後（已有的不改順序）；`ping` 回 `paths` 與 `def`（預設路徑），瀏覽器 `S.path` 是空的或等於預設時才改用伺服器記的上次路徑。畫面 `#pathsBox` 下拉選了填進 `#xPath`，`#xPath` 照樣可改；改路徑時只重畫 `#pathsBox`（焦點不跑）。使用者本機設定檔已預設 OneDrive「文件」資料夾的 `名片整理.xlsx`（只在本機、不進 git）。

## 規則（data.js，改了跑 `node tools/test_engine.mjs`，2089 項，含查詢與 xlsx 讀檔）
- `normText`：全形轉半形、黏回 OCR 拆開的中文字與「中文 數字」。`parse`：Email、統編、LINE、網址、電話（看前面的標籤：手機／Tel／Fax，沒標籤 09 開頭＝手機）、分機、地址 → 剩下的找公司（`COMPANY_RE`）、「姓名＋職稱」同一行（含 OCR 認錯姓氏時用完整職稱字切）、部門＋職稱、姓名（姓氏表＋複姓）、英文姓名，其他進備註。
- `fmtPhone`：台灣格式（0912-345-678、02-2345-6789、037/049/089/082 三碼區碼、0800），+886 轉 0，其他國碼保留。
- `classify`：15 類，公司名稱命中 3 分、職稱部門 2 分、其他文字 1 分；單字「部署局處廠」只看公司名稱結尾（避免「業務部」變政府）；.gov.tw／.edu.tw／.org.tw 加分。**自訂經驗法則，不是主計總處行業標準分類**（手冊與說明頁都有寫）。
- `validTaxId`：統編檢查碼（可被 5 整除的新規則，第 7 碼為 7 的特例）。
- AI 看圖：`aiPrompt()` 要求只讀印出來的字、不猜；回傳過 `clean()`，**產業類別一律由規則 `classify` 判斷，不用 AI 給的**。

## 畫面（app.js）
- 名片圖片與辨識結果只在記憶體 `CARDS`（不存瀏覽器）；`S`（localStorage `bcs.state`）只記設定：path、method、relation、tags、mode、byCat、saveImg、open。備份檔只含設定。有辨識好但沒寫入的名片時離開頁面會提醒。
- Tesseract.js 5.1.1（jsDelivr，鎖版本），`['chi_tra','eng']` 一個 worker 重複用；辨識前轉正、放大到 1600px、灰階拉對比。
- 欄位輸入不重繪（焦點不跑），change 才 `refreshSoft`（重算重複與提醒）。`[data-s]` 是設定、`[data-c][data-k]` 是名片欄位。
- 瀏覽器下載的 xlsx 由 `xlsx.js`（自寫 zip，改寫自 attendance-qr 的 `io.js`，支援多工作表；不用 SheetJS）。

## 🔎 查詢名片分頁（2026-11-29 使用者要求「新增分頁，查詢特定資料夾中 Excel 的名片資料」）
- **只讀不改**；讀進來的名片只在記憶體 `Q`（`Q.recs` 逐筆、`Q.all` 合併後），`S` 只記 `qDir`／`qSub`／`qMerge`。
- 有伺服器：`POST /api/folder {folder, sub}` → `read_folder` 讀 .xlsx／.xlsm／.csv（略過 `~$`、`.` 開頭、`名片圖檔` 子資料夾；上限 300 檔／5 萬列；CSV 先 utf-8-sig 再 cp950；`pick_sheets` 與 `data.js` 的 `pickSheets` 相同：有「名片總表」只讀它）→ 回原始二維陣列，**表頭對應一律在瀏覽器的 `data.js` 做**（只有一份規則）。`/api/pickdir`（tkinter 選資料夾）、`GET /api/img?path=`（名片照片）、`/api/reveal`（檔案總管選取）**只允許 `SEARCHED`（這次伺服器啟動後查過的資料夾）底下的檔**。
- 沒伺服器（線上版／手機）：選檔或 `webkitdirectory` → `xlsx.js` 的 `readWorkbook`（自己解 zip 中央目錄＋瀏覽器內建 `DecompressionStream('deflate-raw')`，regex 取共用字串／inline 字串／數字，不算公式不轉日期）、`parseCsv`（`="0912…"` Excel 文字寫法）、`decodeCsv`（UTF-8 有替代字元就改 Big5）。頁面拖放在查詢分頁時讀 Excel。
- `data.js`：`headKey`（`HEAD_ALIAS` 別名，全形轉半形去空白小寫）、`tableToRecords`（前 5 列找表頭，要認得 ≥2 個且含姓名／公司／Email 之一；認不得的欄位放 `extra`，也搜得到；沒類別用 `classify` 補）、`mergeRecords`（`dupKey` 合併，空欄補、來源全留，不改原資料）、`search`／`matchRec`（空白分隔全部符合；**用 `half()` 只轉全形，不可用 `normText`，它會把「晨光 王」黏成一個字**；≥3 碼數字比對電話去符號數字、+886 轉 0）、`facets`、`vcard`（3.0）、`contactText`。
- 圖片路徑：總表的「名片圖檔」是相對路徑，`qBuild` 轉成 Excel 所在資料夾的絕對路徑才給 `/api/img`。

## 登入序號閘門（六件套，照講義出題試卷工坊）
- 序號表：使用者指定的試算表 `1lhvn0BuoUsn9XZHus-QPXw3guA6Oipgjy0h_qtOd1vw` 分頁「名片掃描整理器」（表頭：序號／開始日期／結束日期，選填人數限制）。後端是綁在那份試算表的**專用** Apps Script `gas/`（`Code.js` 複製自講義出題試卷工坊 gas，只改預設 `SHEET_NAME`；scriptId 見 `gas/.clasp.json`，`clasp create --parentId` 建立、2026-11-29 部署 `AKfycbzXbrY6…`；改了 `clasp push` 後要 `clasp create-deployment -i <部署 id>` 更新同一個網址）。請求帶 `sheet`（驗證、背景重驗、登出 release 都要帶）。免費序號 `FLf9M6zAX8pe`。
- `#entryGate` fail-closed，每 20 分鐘背景重驗；序號存 `businessCardScannerEntrySerial`（不用 `bcs.` 前綴，清資料不登出）；⚙「🔑 登入序號」登出；頂列 `#licTop` 到期日；首訪警語第一次解鎖後才跳。驗證只送序號與裝置代碼，不送名片資料。
- **不要拿真的序號打 API 測試**（會佔人數名額）；e2e 用 `ctx.route` 假造（GOOD／OLD／其他）。

## 標準配備
跑馬燈（不可關、滑鼠移入暫停）、⚙ 收合式設定（資料／🔑 登入序號／🤖 AI 設定／顯示／關於本工具）、首訪警語＋頁面入口（含個資法、AI 傳圖、非官方商標聲明）、`manual.html#creator`（改 `tools/manual_body.html` 後跑 `python tools/build_manual.py`）、PWA（上線改版升 `service-worker.js` 的 `CACHE_NAME`）、訪客計數器 `m255525.businesscardscanner`、列印浮水印。畫風：名片收納盒（深藍皮革盒蓋頂列、黃銅五金、米白卡紙名片＋類別索引籤）；圖示 `tools/make_icons.py` 程式自繪。

## 測試
- `node tools/test_engine.mjs`：手算案例（全部虛構名片）＋2000 組亂數文字不丟例外。
- `python tools/e2e_bcs.py [截圖資料夾]`：自己起 server.py（port 8923，設定與 Excel 都在暫存資料夾），**真的從 jsDelivr 下載 Tesseract 辨識 `tools/samples/` 的 3 張程式自繪虛構名片**；閘門、寫入新建／略過／更新、工作表、文字格式電話、照片連結、瀏覽器 xlsx／CSV、AI 假回應、貼上 AI 回覆、重複提醒、沒伺服器（另開 `service_workers='block'` 環境，SW 轉發的請求 Playwright 攔不到）、擋外部 Origin、備份還原、390px。2026-11-29 74 項全過。
- `python tools/e2e_mobile.py [截圖資料夾]`：手機尺寸（Chromium 模擬 iPhone 13／Pixel 7／iPhone SE），只起靜態伺服器 port 8924＝線上版情境：沒有橫向捲動、拍照 input、只能下載的說明、iPhone 13 實際辨識＋下載 xlsx；閘門第一次打開是灰色提示（`gateLock(…, null, true)`），空白按確認才紅字。2026-11-29 20 項全過；**實體手機與 iOS Safari 未實測**。
- `python tools/e2e_query.py [截圖資料夾]`：查詢分頁。暫存資料夾做虛構名片檔（save_cards 寫的總表＋照片、別人表頭的手動表、Big5 CSV、非名片表、`~$` 鎖定檔、.xls、子資料夾）；A 起 server.py port 8925（讀資料夾、搜尋、篩選、合併、照片、vCard、匯出、子資料夾、記住設定不記資料、資料夾外圖片與 reveal 擋下、外部 Origin 403）、B 靜態伺服器 port 8926 從裝置選檔、C iPhone SE 沒有橫向捲動。**會 import server.py（它載入時重包 stdout），所以測試自己不要再包 stdout**。2026-11-29 全過。
- 樣本圖 `python tools/make_samples.py` 重產。真實手機拍的名片辨識率未實測。

## AI 備援
**AI 備援共用檔 `ai-backup.js`**（2026-12-30 加，正本在 `小工具/tool-scaffold/template/`，改正本後跑 `node ai-backup-sync.mjs --write`，不要直接改這份）：攔截送往 6 家 AI 官方網址的請求——停用的舊模型名稱自動換新、額度用完／忙碌／下架時換同一家其他模型（Gemini 都有免費額度的全試，其他家只往更便宜的換）、失敗時丟出中文原因與處理方法；要在其他程式之前載入。

/* AI 備援模型＋錯誤白話說明（共用檔，正本：小工具/tool-scaffold/template/ai-backup.js，改了跑 node ai-backup-sync.mjs --write）
   只攔截送往 6 家 AI 官方網址的「產生文字」請求，其他 fetch 完全不碰；金鑰不記錄、不外送。
   1. 已停用的模型名稱（使用者瀏覽器裡存的舊設定）自動換成現行模型。
   2. 額度用完、忙碌、下架時，換同一家的其他模型；其他家只往更便宜的換，Gemini 清單內都有免費額度所以都能當備援。
   3. 還是失敗就丟出中文說明（原因、怎麼辦、原始訊息）。看不懂的 400 類錯誤原樣交還給工具處理。
   要放在其他程式之前載入。模型 2026-12-30 依各家官方文件查證。 */
(function(root){
'use strict';
if(root.AIB || typeof root.fetch !== 'function') return;
var real = root.fetch.bind(root);
var P = {
  gemini:{name:'Gemini', host:'generativelanguage.googleapis.com', any:true, backup:['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-helium'],
    // 3.5／3.7 Flash 會自動轉到 3.6／3.8，額度也算在新模型上
    fix:{'gemini-3.5-flash':'gemini-3.6-flash', 'gemini-3.7-flash':'gemini-3.8-flash'}},
  openai:{name:'OpenAI', host:'api.openai.com', backup:['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'],
    fix:{'gpt-5':'gpt-6.2-sol', 'gpt-5-mini':'gpt-6.1-terra', 'gpt-5-nano':'gpt-6-luna', 'gpt-4o-mini':'gpt-6-luna', 'gpt-4.1-mini':'gpt-6-luna'}},
  claude:{name:'Claude', host:'api.anthropic.com', backup:['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], fix:{'claude-sonnet-4-8':'claude-sonnet-5-5', 'claude-sonnet-4-5':'claude-sonnet-5-5'}},
  openrouter:{name:'OpenRouter', host:'openrouter.ai', backup:['anthropic/claude-sonnet-5.6', 'openai/gpt-6.1-terra', 'google/gemini-3.6-flash', 'openai/gpt-6-luna'],
    fix:{'openai/gpt-4o-mini':'openai/gpt-6-luna', 'openai/gpt-5-mini':'openai/gpt-6.1-terra', 'openai/gpt-5':'openai/gpt-6.2-sol', 'google/gemini-2.5-flash':'google/gemini-3.6-flash', 'google/gemini-3.5-flash':'google/gemini-3.6-flash', 'anthropic/claude-sonnet-4.5':'anthropic/claude-sonnet-5.6'}},
  xai:{name:'xAI Grok', host:'api.x.ai', backup:['grok-4.7', 'grok-4.5', 'grok-4.3'], fix:{'grok-4':'grok-4.7', 'grok-3-mini':'grok-4.3', 'grok-3':'grok-4.3'}},
  deepseek:{name:'DeepSeek', host:'api.deepseek.com', backup:['deepseek-v4-pro', 'deepseek-flash'], fix:{'deepseek-chat':'deepseek-flash', 'deepseek-reasoner':'deepseek-v4-pro'}}
};
var KIND = {day:'今天額度用完', minute:'呼叫太頻繁', nofree:'沒有免費額度', model:'不能使用', busy:'忙碌中'};
function get(k, d){ try{ var v = JSON.parse(root.localStorage.getItem(k)); return v == null ? d : v; }catch(e){ return d; } }
function set(k, v){ try{ root.localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }
function wait(ms){ return new Promise(function(r){ setTimeout(r, ms * AIB.speed); }); }
function hash(s){ var h = 2166136261; for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
function resting(){ var r = get('mk.ai.rest', {}), o = {}; Object.keys(r).forEach(function(k){ if(r[k] > Date.now()) o[k] = r[k]; }); return o; }
function rest(k, t){ var r = resting(); r[k] = t; set('mk.ai.rest', r); }
function when(t){ var d = new Date(t), n = new Date(), k = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(n).setHours(0, 0, 0, 0)) / 864e5); return (k === 0 ? '今天' : k === 1 ? '明天' : (d.getMonth() + 1) + '/' + d.getDate()) + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
// Google 的每日額度在太平洋時間午夜重算
function pacificLeft(){ try{ var p = new Date().toLocaleTimeString('en-GB', {timeZone:'America/Los_Angeles'}).split(':').map(Number); return 86400 - (p[0] % 24 * 3600 + p[1] * 60 + p[2]); }catch(e){ return 6 * 3600; } }
function retrySec(t){ var m = /(?:retry|try again) in ((?:[\d.]+\s*(?:ms|h|m|s)\s*)+)/i.exec(t), s = 0; if(!m) return 0; m[1].replace(/([\d.]+)\s*(ms|h|m|s)/gi, function(_, n, u){ s += Number(n) * {ms:.001, h:3600, m:60, s:1}[u.toLowerCase()]; }); return Math.ceil(s); }

// 狀態碼＋原文 → 原因、怎麼辦、換模型有沒有用（next）、多久後恢復（sec）
function classify(status, text, p, m){
  var who = P[p].name, s = retrySec(text), lim = /limit:\s*(\d+)/.exec(text);
  function r(kind, why, fix, next, sec){ return {kind:kind, status:status, why:why, fix:fix, next:!!next, sec:sec || 0}; }
  if(/api[_ ]key[_ ]not[_ ]valid|api_key_invalid|(invalid|incorrect)[^.]{0,20}api[- _]?key|invalid_api_key/i.test(text) || status === 401) return r('key', who + ' 不接受這把金鑰，可能貼錯、少了字，或金鑰已經刪除。', '重新貼上金鑰，並確認選的 AI 服務和金鑰是同一家。');
  if(/location is not supported|country, region|unsupported_country/i.test(text)) return r('region', who + ' 不提供你目前所在地區使用。', '關掉 VPN 再試，或改用其他家 AI 服務。');
  if(status === 402 || /insufficient_quota|credit_balance|credit balance|insufficient balance|spend[_ ]limit|spending (limit|cap)|usage[_ ]limit/i.test(text)) return r('billing', '你的 ' + who + ' 帳號餘額不足，或已達到花費上限。同一個帳號的其他模型也不能用。', '到 ' + who + ' 後台儲值或調高上限，或改用其他家 AI 服務。');
  if(status === 404 || /model_not_found|model[^.]{0,80}(not found|does not exist|no longer available|deprecated)|not a valid model/i.test(text)) return r('model', '「' + m + '」已下架、名稱打錯，或你的帳號不能用這個模型。', '在 AI 設定換一個模型。', true);
  if(status === 429){
    if(lim && lim[1] === '0') return r('nofree', '「' + m + '」沒有免費額度，要付費方案才能用。', '換一個有免費額度的模型，或替帳號開啟付費。', true, 6 * 3600);
    if(/per ?day|daily/i.test(text)){ if(s < 600) s = p === 'gemini' ? pacificLeft() : 6 * 3600; return r('day', '「' + m + '」' + (/free/i.test(text) ? '的免費額度' : '的額度') + '今天用完了' + (lim ? '（每天 ' + lim[1] + (/token/i.test(text) ? ' 個 token' : ' 次') + '）' : '') + '，約' + when(Date.now() + s * 1000) + ' 恢復。這不是工具故障，你的金鑰也沒有壞。', '等額度恢復、換一個模型，或替帳號開啟付費方案。額度是整個專案共用，在別的工具用同一個專案的金鑰也會算進去。', true, s); }
    return r('minute', '短時間內呼叫太多次，超過「' + m + '」每分鐘的上限。', '等一兩分鐘再試。', true, s || 60);
  }
  if(status === 403) return r('perm', '這把金鑰沒有權限使用 ' + who + ' 的這項服務。', '到 ' + who + ' 後台檢查金鑰的權限或使用限制。');
  if(status >= 500) return r('busy', who + ' 的伺服器忙碌或暫時故障，不是你的設定有問題。', '過幾分鐘再試。', true);
  return null;   // 其他錯誤交還給工具自己處理
}
function candidates(p, m){
  var x = P[p], b = x.backup, i = b.indexOf(m);
  if(get('mk.ai.noBackup', false) || /image|tts|audio|live|embed|veo|imagen|transcri|:free|banana/i.test(m)) return [m];
  return [m].concat(x.any ? b.filter(function(y){ return y !== m; }) : i < 0 ? b.slice(1) : b.slice(i + 1));
}
// 看得懂的請求才接手：POST、官方網址、body 是 JSON 字串
function read(url, o){
  if(!o || String(o.method || '').toUpperCase() !== 'POST' || typeof o.body !== 'string') return null;
  var u; try{ u = new URL(typeof url === 'string' ? url : url.href || url.url); }catch(e){ return null; }
  var p = Object.keys(P).filter(function(k){ return P[k].host === u.hostname; })[0], g, body; if(!p) return null;
  if(p === 'gemini'){ g = /^(.*\/models\/)([^/:]+)(:(?:generateContent|streamGenerateContent))$/.exec(u.pathname); if(!g) return null; }
  else if(!/\/(chat\/completions|messages)$/.test(u.pathname)) return null;
  try{ body = JSON.parse(o.body); }catch(e){ return null; }
  var m = g ? decodeURIComponent(g[2]) : body.model; if(!m || typeof m !== 'string') return null;
  var h = o.headers || {}, key = u.searchParams.get('key') || '';
  if(!key) ['x-goog-api-key', 'x-api-key', 'authorization'].forEach(function(n){ var v = typeof h.get === 'function' ? h.get(n) : h[Object.keys(h).filter(function(k){ return k.toLowerCase() === n; })[0]]; if(v) key = v; });
  return {p:p, m:P[p].fix[m] || m, id:p + '|' + hash(String(key)) + '|', send:function(x){
    if(g){ var v = new URL(u.href); v.pathname = g[1] + encodeURIComponent(x) + g[3]; return real(v.href, o); }
    var c = {}; Object.keys(o).forEach(function(k){ c[k] = o[k]; }); c.body = x === body.model ? o.body : JSON.stringify(Object.assign({}, body, {model:x})); return real(u.href, c);
  }};
}
async function aiFetch(q){
  var all = candidates(q.p, q.m), r = resting(), list = all.filter(function(m){ return !r[q.id + m]; }), tried = [], first = null, raw0 = '';
  if(!list.length) list = all;   // 全部都在休息時仍照順序試，使用者可能剛升級方案
  for(var i = 0; i < list.length; i++){
    var more = i < list.length - 1, m = list[i], resp, info, text;
    for(var n = 1; ; n++){
      resp = await q.send(m);
      if(resp.ok){
        AIB.used = m;
        if(m !== all[0]) notice('「' + all[0] + '」' + (KIND[first && first.kind] || '額度還沒恢復') + '，這次改用「' + m + '」', true); else AIB.shown = '';
        return resp;
      }
      text = await resp.clone().text(); info = classify(resp.status, text.slice(0, 6000), q.p, m);
      // 忙碌先重試一次；沒有備援可換時多等幾次
      if(info && (info.kind === 'busy' ? n < (more ? 2 : 3) : info.kind === 'minute' && !more && n < 3)){ if(!more) notice(P[q.p].name + ' ' + KIND[info.kind] + '，' + n * 6 + ' 秒後重試…'); await wait(more ? 2000 : n * 6000); continue; }
      break;
    }
    if(!info){ if(i && more) continue; if(!i) return resp; break; }   // 備援模型不接受這種內容就再換下一個
    if(info.sec) rest(q.id + m, Date.now() + info.sec * 1000);
    tried.push(m + '（' + (KIND[info.kind] || '不能用') + '）');
    if(!first){ first = info; raw0 = text; }
    if(!info.next){ first = info; raw0 = text; tried = []; break; }
  }
  var em = raw0; try{ var j = JSON.parse(raw0); j = Array.isArray(j) ? j[0] : j; em = j.error && j.error.message || j.message || raw0; }catch(e){}
  var err = new Error(first.why + (tried.length > 1 ? '也試過同一家的備援模型，都不能用：' + tried.join('、') + '。' : '') + '怎麼辦：' + first.fix + '（原始訊息：HTTP ' + first.status + ' ' + String(em).replace(/\s+/g, ' ').slice(0, 220) + '）');
  err.aib = first; if(first.next && get('mk.ai.noBackup', false)) notice('備援模型目前關閉。', false, true);
  throw err;
}
// 右上角的小提示，每次換模型只說一次
function notice(t, off, on){
  if(AIB.shown === t && !on) return; AIB.shown = t;
  var d = root.document; if(!d || !d.body) return;
  var o = d.getElementById('aibNote'); if(o) o.remove();
  var e = d.createElement('div'); e.id = 'aibNote'; e.setAttribute('role', 'status');
  e.style.cssText = 'position:fixed;top:44px;right:12px;z-index:2147483000;max-width:min(22rem,calc(100vw - 24px));background:#1f2a30;color:#fff;border-radius:10px;padding:10px 12px;font:500 14px/1.6 "Noto Sans TC","Microsoft JhengHei",sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35)';
  e.appendChild(d.createTextNode('🤖 ' + t));
  if(off || on){ var b = d.createElement('button'); b.type = 'button'; b.textContent = on ? '開啟備援模型' : '不要自動換'; b.style.cssText = 'display:block;margin-top:6px;background:transparent;color:#fff;border:1px solid #9fb0b8;border-radius:6px;padding:4px 10px;font:inherit;font-size:13px;cursor:pointer';
    b.onclick = function(ev){ ev.stopPropagation(); set('mk.ai.noBackup', !on); e.remove(); AIB.shown = ''; notice(on ? '已開啟，下次會自動換同一家的其他模型。' : '好，之後只用你選的模型。'); }; e.appendChild(b); }
  d.body.appendChild(e); setTimeout(function(){ e.remove(); }, 9000);
}
var AIB = root.AIB = {v:1, PROVIDERS:P, classify:classify, candidates:candidates, shown:'', used:'', speed:1};
root.fetch = function(url, o){ var q = read(url, o); return q ? aiFetch(q) : real(url, o); };
try{ var st = root.document.createElement('style'); st.textContent = '@media print{#aibNote{display:none!important}}'; root.document.head.appendChild(st); }catch(e){}
})(window);

/* AI 分析介面:金鑰管理、模型選擇、分析類型、結果顯示 */
(function () {
  const ZW = window.ZW, AI = ZW.AI;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let abort = null, lastText = "";

  /* 極簡 Markdown:先跳脫 HTML 再轉換,所以 AI 回傳的內容無法插入網頁程式碼 */
  AI.mdToHtml = function (md) {
    const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
    const out = []; let list = false;
    const close = () => { if (list) { out.push("</ul>"); list = false; } };
    String(md).split(/\r?\n/).forEach((line) => {
      let m;
      if ((m = line.match(/^\s{0,3}(#{1,4})\s+(.*)$/))) { close(); const n = Math.min(m[1].length + 1, 5); out.push("<h" + n + ">" + inline(m[2]) + "</h" + n + ">"); }
      else if ((m = line.match(/^\s*[-*•]\s+(.*)$/)) || (m = line.match(/^\s*\d+[.、)]\s+(.*)$/))) { if (!list) { out.push("<ul>"); list = true; } out.push("<li>" + inline(m[1]) + "</li>"); }
      else if (/^\s*$/.test(line)) close();
      else if (/^\s*[-*_]{3,}\s*$/.test(line)) { close(); out.push("<hr>"); }
      else { close(); out.push("<p>" + inline(line) + "</p>"); }
    });
    close();
    return out.join("");
  };

  function renderKeys() {
    const list = AI.keys.list(), box = $("aiKeyList");
    $("aiKeyCount").textContent = list.length ? "(" + list.length + " 組)" : "";
    if (!list.length) { box.innerHTML = '<div class="ai-empty">尚未輸入金鑰。</div>'; return; }
    box.innerHTML = list.map((k) => {
      const st = k.status === "ok" ? '<span class="ai-ok">可用</span>' : k.status === "bad" ? '<span class="ai-bad">無效</span>' : '<span class="ai-unk">未測試</span>';
      const models = k.models ? '<span class="ai-mini">可用模型 ' + k.models.length + ' 個</span>' : "";
      return '<div class="ai-key" data-id="' + esc(k.id) + '">' +
        '<label class="ai-keyline"><input type="checkbox" data-act="toggle"' + (k.enabled ? " checked" : "") + '> <b>' + esc(k.label) + '</b> <code>' + esc(AI.keys.mask(k.key)) + '</code> ' + st + ' ' + models + '</label>' +
        (k.note ? '<div class="ai-mini">' + esc(k.note) + '</div>' : "") +
        '<div class="ai-keybtns"><button type="button" data-act="test">測試</button><button type="button" data-act="del">刪除</button></div></div>';
    }).join("");
  }

  async function testKey(id) {
    const k = AI.keys.list().find((x) => x.id === id); if (!k) return;
    AI.keys.update(id, { note: "測試中…" }); renderKeys();
    const r = await AI.checkKey(k.key);
    if (r.ok) AI.keys.update(id, { status: "ok", note: r.models ? "" : "", models: r.models, checkedAt: Date.now() });
    else AI.keys.update(id, { status: r.kind === "badkey" ? "bad" : "", note: (r.kind === "badkey" ? "金鑰無效:" : r.kind === "network" ? "連不上 Google(請確認網路):" : "測試失敗:") + (r.msg || ""), models: null });
    renderKeys();
  }

  function fillSelects() {
    $("aiMode").innerHTML = AI.MODES.map((m) => '<option value="' + m.id + '">' + esc(m.label) + "</option>").join("");
    $("aiModel").innerHTML =
      '<option value="auto-free">自動(只用免費模型,由強到弱)</option>' +
      '<option value="auto-paid">自動(含付費模型 Carbon/Neon,失敗再退回免費)</option>' +
      '<optgroup label="免費層可用">' + AI.MODELS.filter((m) => m.free).map((m) => '<option value="' + m.id + '">' + esc(m.label) + "</option>").join("") + "</optgroup>" +
      '<optgroup label="需付費金鑰">' + AI.MODELS.filter((m) => !m.free).map((m) => '<option value="' + m.id + '">' + esc(m.label) + "</option>").join("") + "</optgroup>";
    const s = AI.settings.get();
    $("aiMode").value = s.mode; $("aiModel").value = s.model; $("aiFallback").checked = s.fallback;
    $("aiEnable").checked = s.enabled;
    $("aiBody").hidden = !s.enabled;
  }

  async function run() {
    const chart = ZW.getChart && ZW.getChart();
    const out = $("aiStatus");
    if (!chart) { out.textContent = "請先按「開始排盤」產生命盤。"; return; }
    const keys = AI.keys.usable();
    if (!keys.length) { out.textContent = "請先在上方輸入至少一組 Gemini API 金鑰。"; return; }
    if (!navigator.onLine) { out.textContent = "目前沒有網路。AI 分析需要連線(排盤本身仍可離線使用)。"; return; }
    const s = AI.settings.get();
    const prompt = AI.buildPrompt(chart, ZW.buildReading(chart), { mode: s.mode, info: $("aiInfo").value, question: $("aiQuestion").value });
    const models = AI.orderFor(s.model, s.fallback);
    abort = new AbortController();
    $("aiRun").disabled = true; $("aiCancel").hidden = false; $("aiResultWrap").hidden = true;
    out.textContent = "送出中…";
    try {
      const r = await AI.generate({ keys, models, prompt, signal: abort.signal, onProgress: (m) => (out.textContent = m), onKeyBad: (id, msg) => { AI.keys.update(id, { status: "bad", note: "金鑰無效:" + msg }); renderKeys(); } });
      if (r.ok) {
        lastText = r.text;
        $("aiResult").innerHTML = AI.mdToHtml(r.text);
        $("aiResultWrap").hidden = false;
        out.textContent = "完成。使用模型:" + AI.modelLabel(r.model) + "(" + r.keyLabel + ")。AI 可能出錯,請搭配命盤自行判斷。";
        if (r.log.length) out.textContent += " (過程中有 " + r.log.length + " 次切換/失敗)";
      } else {
        out.innerHTML = "<b>全部失敗。</b>" + (r.allBad ? " 所有金鑰都無效。" : "") + "<ul class=\"ai-log\">" + r.log.map((l) => "<li>" + esc(l) + "</li>").join("") + "</ul>" +
          '<div class="ai-mini">常見原因:免費額度用完(每分鐘/每日上限,同一個 Google 專案的金鑰共用額度)、金鑰錯誤、網路問題。可稍後再試或換其他專案的金鑰。</div>';
      }
    } catch (e) {
      out.textContent = e && e.name === "AbortError" ? "已取消。" : "發生錯誤:" + (e && e.message || e);
    } finally { $("aiRun").disabled = false; $("aiCancel").hidden = true; abort = null; }
  }

  function download(text, name) {
    const blob = new Blob(["﻿" + text], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function setup() {
    const root = $("aiPanel"); if (!root) return;
    root.innerHTML =
      '<h2 class="ai-title">AI 分析(Gemini)</h2>' +
      '<label class="ai-switch"><input type="checkbox" id="aiEnable"> 啟用 AI 模式</label>' +
      '<div id="aiBody" hidden>' +
      '<div class="ai-warn">⚠ 使用 AI 時,命盤資料(出生年月日時、性別)與你填的補充內容會<b>傳送到 Google</b>。Google 免費層的內容可能被用來改善其產品,請勿填入不想外流的個資(例如真實姓名、身分證字號)。需要網路;排盤本身仍可離線使用。</div>' +
      '<details class="ai-box" open><summary>API 金鑰 <span id="aiKeyCount"></span></summary>' +
      '<p class="ai-mini">金鑰只存在<b>這台裝置的瀏覽器</b>,不會寫進程式、不會放進匯出的檔案,也不會傳給 Google 以外的任何人。換瀏覽器或清除網站資料就需要重新輸入。到 <b>aistudio.google.com/apikey</b> 免費申請。可一次貼多組(換行或逗號分隔)。</p>' +
      '<textarea id="aiKeyInput" rows="3" placeholder="貼上 Gemini API 金鑰,可多組" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>' +
      '<div class="ai-row"><button type="button" id="aiKeyAdd">新增金鑰</button><button type="button" id="aiKeyTestAll">測試全部</button><button type="button" id="aiKeyClear">全部刪除</button></div>' +
      '<div id="aiKeyMsg" class="ai-mini"></div><div id="aiKeyList"></div>' +
      '<p class="ai-mini">提醒:Google 的額度是<b>以專案計算</b>,同一個 Google Cloud 專案建立的多把金鑰共用同一份額度。要增加額度,請用不同專案(或不同帳號)申請的金鑰。</p></details>' +
      '<div class="ai-grid">' +
      '<label>模型<select id="aiModel"></select></label>' +
      '<label>分析類型<select id="aiMode"></select></label></div>' +
      '<label class="ai-check"><input type="checkbox" id="aiFallback"> 所選模型失敗時,自動改試其他免費模型</label>' +
      '<label>你的補充資料(已發生的事、職業、現況等;越真實越能驗證,AI 會對照命盤並指出不吻合處)<textarea id="aiInfo" rows="5" placeholder="例:2024/11 失業,2026/3 考上公務員;99年結婚…"></textarea></label>' +
      '<label>想問的問題(選填)<textarea id="aiQuestion" rows="2" placeholder="例:今年適合換工作嗎?"></textarea></label>' +
      '<div class="ai-row"><button type="button" id="aiRun" class="ai-primary">開始 AI 分析</button><button type="button" id="aiCancel" hidden>取消</button></div>' +
      '<div id="aiStatus" class="ai-status" aria-live="polite"></div>' +
      '<div id="aiResultWrap" hidden><div class="ai-row"><button type="button" id="aiCopy">複製結果</button><button type="button" id="aiSave">存成文字檔</button></div><div id="aiResult" class="ai-result"></div></div>' +
      '</div>';
    fillSelects(); renderKeys();
    if (!AI.keys.persistent) $("aiKeyMsg").textContent = "此瀏覽器禁止儲存資料,金鑰只會保留到關閉頁面為止。";

    $("aiEnable").addEventListener("change", (e) => { AI.settings.set({ enabled: e.target.checked }); $("aiBody").hidden = !e.target.checked; });
    $("aiModel").addEventListener("change", (e) => AI.settings.set({ model: e.target.value }));
    $("aiMode").addEventListener("change", (e) => AI.settings.set({ mode: e.target.value }));
    $("aiFallback").addEventListener("change", (e) => AI.settings.set({ fallback: e.target.checked }));
    $("aiKeyAdd").addEventListener("click", () => {
      const r = AI.keys.addMany($("aiKeyInput").value);
      $("aiKeyMsg").textContent = "新增 " + r.added + " 組" + (r.duplicate ? ",重複 " + r.duplicate : "") + (r.invalid ? ",格式不對 " + r.invalid : "") + "。";
      if (r.added) $("aiKeyInput").value = "";
      renderKeys();
    });
    $("aiKeyClear").addEventListener("click", () => { if (confirm("確定刪除所有已儲存的金鑰?")) { AI.keys.clear(); renderKeys(); } });
    $("aiKeyTestAll").addEventListener("click", async () => { for (const k of AI.keys.list()) await testKey(k.id); });
    $("aiKeyList").addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      const id = b.closest(".ai-key").dataset.id, act = b.dataset.act;
      if (act === "del") { AI.keys.remove(id); renderKeys(); }
      else if (act === "test") testKey(id);
    });
    $("aiKeyList").addEventListener("change", (e) => {
      if (e.target.dataset.act === "toggle") AI.keys.update(e.target.closest(".ai-key").dataset.id, { enabled: e.target.checked });
    });
    $("aiRun").addEventListener("click", run);
    $("aiCancel").addEventListener("click", () => abort && abort.abort());
    $("aiCopy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(lastText); $("aiStatus").textContent = "已複製。"; } catch (e) { $("aiStatus").textContent = "無法自動複製,請手動選取文字。"; }
    });
    $("aiSave").addEventListener("click", () => download(lastText, "紫微AI分析.txt"));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup); else setup();
})();

/* Gemini API 呼叫:多金鑰、多模型自動切換。
   - 金鑰放在 HTTP 標頭 x-goog-api-key,不放網址(避免出現在紀錄裡)。
   - 429/500/503/網路錯誤 → 換下一把金鑰;模型不存在(404)或不支援 → 換下一個模型;
     金鑰無效(400 API key / 401 / 403) → 標記該金鑰失效並跳過。
   - 額度是「每個 Google Cloud 專案」計算,同專案的多把金鑰共用額度。 */
(function (root) {
  const ZW = (root.ZW = root.ZW || {});
  const AI = (ZW.AI = ZW.AI || {});

  function classify(status, bodyText) {
    let msg = "", reason = "";
    try { const j = JSON.parse(bodyText); msg = (j.error && j.error.message) || ""; reason = (j.error && j.error.status) || ""; } catch (e) { msg = (bodyText || "").slice(0, 200); }
    const low = (msg + " " + reason).toLowerCase();
    if (status === 429 || reason === "RESOURCE_EXHAUSTED") return { kind: "quota", msg };
    if (status === 401 || status === 403 || /api key not valid|api_key_invalid|permission_denied|api key expired/.test(low)) return { kind: "badkey", msg };
    if (status === 400 && /api key/.test(low)) return { kind: "badkey", msg };
    if (status === 404 || /not found|is not supported|no longer available|deprecated/.test(low)) return { kind: "nomodel", msg };
    if (status >= 500 || status === 408) return { kind: "busy", msg };
    return { kind: "other", msg: msg || ("HTTP " + status) };
  }
  AI.classifyError = classify;

  function extractText(json) {
    const out = [];
    ((json && json.candidates) || []).slice(0, 1).forEach((c) => {
      ((c.content && c.content.parts) || []).forEach((p) => { if (p.text && !p.thought) out.push(p.text); });
    });
    return out.join("");
  }
  AI.extractText = extractText;

  function blockedReason(json) {
    if (json && json.promptFeedback && json.promptFeedback.blockReason) return "提示被安全機制擋下(" + json.promptFeedback.blockReason + ")";
    const c = json && json.candidates && json.candidates[0];
    if (c && !extractText(json) && c.finishReason && c.finishReason !== "STOP") return "模型沒有回傳內容(" + c.finishReason + ")";
    return "";
  }

  function body(prompt) {
    return {
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: "user", parts: [{ text: prompt.user }] }],
      generationConfig: { temperature: 0.6, maxOutputTokens: 8192 }
    };
  }

  /* 測試單一金鑰:用 ListModels(不耗生成額度) */
  AI.checkKey = async function (key, fetchFn) {
    const f = fetchFn || root.fetch.bind(root);
    try {
      const r = await f(AI.API_BASE + "/models?pageSize=200", { headers: { "x-goog-api-key": key } });
      const t = await r.text();
      if (!r.ok) { const c = classify(r.status, t); return { ok: c.kind !== "badkey", kind: c.kind, msg: c.msg, models: null }; }
      return { ok: true, models: AI.parseModelList(JSON.parse(t)) };
    } catch (e) { return { ok: false, kind: "network", msg: String(e && e.message || e), models: null }; }
  };

  async function callOnce(key, model, prompt, fetchFn, signal) {
    const url = AI.API_BASE + "/models/" + encodeURIComponent(model) + ":generateContent";
    let r, t;
    try {
      r = await fetchFn(url, { method: "POST", signal, headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body(prompt)) });
      t = await r.text();
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      return { ok: false, kind: "network", msg: "連線失敗(請確認網路)" };
    }
    if (!r.ok) return Object.assign({ ok: false }, classify(r.status, t));
    let j; try { j = JSON.parse(t); } catch (e) { return { ok: false, kind: "other", msg: "回應格式錯誤" }; }
    const text = extractText(j);
    if (!text) return { ok: false, kind: "empty", msg: blockedReason(j) || "回應是空的" };
    return { ok: true, text };
  }

  /* 主流程。opts: { keys:[{id,label,key,models}], models:[id...], prompt, fetch, signal, onProgress(msg), onKeyBad(id,msg) }
     順序:對每個模型依序嘗試每把金鑰;某金鑰對某模型額度用完 → 該金鑰此次不再試該模型。 */
  AI.generate = async function (opts) {
    const fetchFn = opts.fetch || root.fetch.bind(root);
    const say = opts.onProgress || function () {};
    const log = [];
    const dead = new Set();
    for (const model of opts.models) {
      for (const k of opts.keys) {
        if (dead.has(k.id)) continue;
        if (k.models && k.models.length && !k.models.includes(model)) { log.push(k.label + " 無 " + model + ",略過"); continue; }
        say("使用 " + AI.modelLabel(model) + "(" + k.label + ")分析中…");
        const r = await callOnce(k.key, model, opts.prompt, fetchFn, opts.signal);
        if (r.ok) return { ok: true, text: r.text, model, keyId: k.id, keyLabel: k.label, log };
        log.push(k.label + " / " + model + ":" + (r.msg || r.kind));
        if (r.kind === "badkey") { dead.add(k.id); if (opts.onKeyBad) opts.onKeyBad(k.id, r.msg); continue; }
        if (r.kind === "nomodel") break;           // 這個模型對所有金鑰多半都不可用 → 換模型
        // quota / busy / network / other / empty → 換下一把金鑰
      }
    }
    return { ok: false, log, allBad: opts.keys.every((k) => dead.has(k.id)) };
  };
})(typeof window !== "undefined" ? window : globalThis);

/* AI 模組測試(不連網):提示詞、金鑰儲存、切換邏輯、Markdown 跳脫。 node test/test_ai.js */
const vm = require("vm"), fs = require("fs"), path = require("path");
const store = {};
const ctx = { console, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }, crypto: require("crypto").webcrypto };
ctx.window = ctx; ctx.fetch = () => { throw new Error("no real network"); };
vm.createContext(ctx);
for (const f of ["version","data","brightness_minor","lunar_table","lunar","engine","reading_data","scoring","reading","ai_models","ai_keys","ai_prompt","ai_gemini"])
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "js", f + ".js"), "utf8"), ctx, { filename: f });
const ZW = ctx.ZW, AI = ZW.AI;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("失敗:", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + " 期望 " + JSON.stringify(b) + " 實際 " + JSON.stringify(a));

// 金鑰
const K1 = "AIzaSy" + "A".repeat(33), K2 = "AIzaSy" + "B".repeat(33);
let r = AI.keys.addMany(K1 + "\n" + K2 + ", " + K1 + " short");
eq([r.added, r.duplicate, r.invalid], [2, 1, 1], "addMany 計數");
ok(AI.keys.mask(K1).indexOf("AAAA") === -1 || AI.keys.mask(K1).length < K1.length, "遮罩");
ok(!AI.keys.mask(K1).includes("AAAAAAAA"), "遮罩不洩漏中段");
ok(Object.keys(store).every((k) => k.startsWith("ziwei.ai.")), "只用 ziwei.ai.* 儲存");

// 提示詞不含金鑰、含命盤與要求
const ch = ZW.computeChart({ gender: "男", calType: "solar", year: 1981, month: 5, day: 28, hour: 0, flowDate: { year: 2026, month: 12, day: 14 } });
const p = AI.buildPrompt(ch, ZW.buildReading(ch), { mode: "verify", info: "2024失業", question: "今年如何" });
ok(!p.user.includes(K1) && !p.system.includes(K1), "提示詞不含金鑰");
ok(p.system.includes("不能只說好話") && p.system.includes("不要重新排盤"), "系統提示含誠實/不重排要求");
ok(p.user.includes("水二局") && p.user.includes("巨門") && p.user.includes("2024失業") && p.user.includes("今年如何"), "提示詞含命盤與使用者資料");
ok((p.user.match(/### /g) || []).length === 12, "12 宮");
// 子時(hour 0)不可被當成午時
ok(p.user.includes("子時"), "子時保留");

// 模型順序
eq(AI.autoOrder(false)[0], "gemini-4-hydrogen", "免費首選 Hydrogen");
ok(!AI.autoOrder(false).some((id) => /carbon|neon|pro/.test(id)), "免費順序不含付費模型");
eq(AI.autoOrder(true).slice(0, 2), ["gemini-4-carbon", "gemini-4-neon"], "付費優先");
ok(!AI.MODELS.some((m) => /live|tts|image|transcribe|argon|omni/.test(m.id)), "不含非文字/棄用模型");
eq(AI.orderFor("gemini-3.6-flash", false), ["gemini-3.6-flash"], "單選不退回");
ok(AI.orderFor("gemini-3.6-flash", true).length > 1, "單選可退回");
eq(AI.parseModelList({ models: [{ name: "models/a", supportedGenerationMethods: ["generateContent"] }, { name: "models/b", supportedGenerationMethods: ["bidiGenerateContent"] }] }), ["a"], "ListModels 解析");

// 切換邏輯(mock fetch)
const keys = AI.keys.list();
const resp = (status, obj) => ({ ok: status < 300, status, text: async () => JSON.stringify(obj) });
const good = (t) => resp(200, { candidates: [{ content: { parts: [{ text: t }] }, finishReason: "STOP" }] });
async function scenario(handler, models) {
  const calls = [];
  const fetchFn = async (url, init) => { const m = decodeURIComponent(url.split("/models/")[1].split(":")[0]); const key = init.headers["x-goog-api-key"]; calls.push([m, key === K1 ? "k1" : "k2"]); ok(!url.includes("key="), "金鑰不在網址"); return handler(m, key); };
  const res = await AI.generate({ keys, models, prompt: p, fetch: fetchFn });
  return { res, calls };
}
(async () => {
  let s = await scenario((m, k) => (k === K1 ? resp(429, { error: { status: "RESOURCE_EXHAUSTED", message: "quota" } }) : good("OK2")), ["gemini-4-hydrogen"]);
  ok(s.res.ok && s.res.text === "OK2" && s.res.keyLabel === keys[1].label, "429 換第二把金鑰");
  eq(s.calls, [["gemini-4-hydrogen", "k1"], ["gemini-4-hydrogen", "k2"]], "429 呼叫順序");

  s = await scenario((m) => (m === "gemini-4-hydrogen" ? resp(404, { error: { status: "NOT_FOUND", message: "model not found" } }) : good("OK3")), ["gemini-4-hydrogen", "gemini-3.8-flash"]);
  ok(s.res.ok && s.res.model === "gemini-3.8-flash", "404 換模型");
  eq(s.calls.length, 2, "404 不重複試每把金鑰");

  let bad = [];
  const calls = [];
  const res = await AI.generate({ keys, models: ["gemini-4-hydrogen"], prompt: p, onKeyBad: (id) => bad.push(id),
    fetch: async (u, i) => { calls.push(i.headers["x-goog-api-key"]); return i.headers["x-goog-api-key"] === K1 ? resp(400, { error: { status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key." } }) : good("OK4"); } });
  ok(res.ok && bad.length === 1 && bad[0] === keys[0].id, "無效金鑰被標記並跳過");

  s = await scenario(() => resp(503, { error: { message: "overloaded" } }), ["gemini-4-hydrogen", "gemini-3.8-flash"]);
  ok(!s.res.ok && s.calls.length === 4 && s.res.log.length === 4, "全部 503:每模型×每金鑰各試一次後回報失敗");

  s = await scenario(() => resp(200, { promptFeedback: { blockReason: "SAFETY" } }), ["gemini-4-hydrogen"]);
  ok(!s.res.ok && s.res.log.join().includes("SAFETY"), "被安全機制擋下的回報");

  // thought 片段不顯示
  eq(AI.extractText({ candidates: [{ content: { parts: [{ text: "想", thought: true }, { text: "答" }] } }] }), "答", "略過 thought");

  // 金鑰限定模型
  const k3 = [{ id: "x", label: "x", key: K1, models: ["gemini-3.8-flash"] }];
  const seen = [];
  await AI.generate({ keys: k3, models: ["gemini-4-hydrogen", "gemini-3.8-flash"], prompt: p, fetch: async (u) => { seen.push(u); return good("z"); } });
  ok(seen.length === 1 && seen[0].includes("gemini-3.8-flash"), "略過該金鑰沒有的模型");

  console.log(`AI 測試:通過 ${pass} 項,失敗 ${fail} 項`);
  process.exit(fail ? 1 : 0);
})();

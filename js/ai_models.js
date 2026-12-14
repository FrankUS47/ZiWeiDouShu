/* AI 模型清單(Gemini)。依官方文件(2026-12)整理:
   - 只收「能做文字分析(generateContent)」的模型。
   - Live API / TTS / 圖像 / 轉錄 / 影片專用模型不能拿來分析文字,不收。
   - gemini-4-argon 已棄用(2026/12/15 起請求自動轉到 Carbon),不收。
   - free:true = 官方定價頁標示「免費層可用」;free:false = 需要付費(已開通計費)的金鑰。
   順序即「自動」模式的嘗試順序(依我對各模型強度的判斷,可在介面手動改選)。 */
(function (root) {
  const ZW = (root.ZW = root.ZW || {});
  const AI = (ZW.AI = ZW.AI || {});

  AI.API_BASE = "https://generativelanguage.googleapis.com/v1beta";

  AI.MODELS = [
    { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", free: true, note: "Gemini 4 世代,免費層唯一的 4 代模型(首選)" },
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", free: true, note: "最強的 Flash,免費層可用" },
    { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash", free: true, note: "上一代 Flash" },
    { id: "gemini-3-flash-preview", label: "Gemini 3 Flash(預覽)", free: true, note: "預覽版,可能隨時調整" },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", free: true, note: "又快又省,推理較弱" },
    { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", free: true, note: "最輕量的備援" },
    { id: "gemini-4-carbon", label: "Gemini 4 Carbon", free: false, note: "最強推理,需付費金鑰" },
    { id: "gemini-4-neon", label: "Gemini 4 Neon", free: false, note: "介於 Carbon 與 Hydrogen,需付費金鑰" },
    { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro(預覽)", free: false, note: "需付費金鑰" }
  ];

  const PAID_FIRST = ["gemini-4-carbon", "gemini-4-neon"];

  /* 自動模式的嘗試順序。includePaid=false:只試免費模型;true:付費金鑰可先用 Carbon、Neon,失敗再退到免費模型 */
  AI.autoOrder = function (includePaid) {
    const free = AI.MODELS.filter((m) => m.free).map((m) => m.id);
    return includePaid ? PAID_FIRST.concat(free) : free;
  };

  /* 使用者手動選一個模型時:先試它,失敗(且勾選自動改試)再依序試其他免費模型 */
  AI.orderFor = function (choice, fallback) {
    if (choice === "auto-free") return AI.autoOrder(false);
    if (choice === "auto-paid") return AI.autoOrder(true);
    const rest = fallback ? AI.autoOrder(false).filter((id) => id !== choice) : [];
    return [choice].concat(rest);
  };

  AI.modelLabel = (id) => { const m = AI.MODELS.find((x) => x.id === id); return m ? m.label : id; };

  /* ListModels 回應 → 這組金鑰「能用 generateContent」的模型代碼集合 */
  AI.parseModelList = function (json) {
    const out = [];
    ((json && json.models) || []).forEach((m) => {
      const methods = m.supportedGenerationMethods || [];
      if (methods.includes("generateContent")) out.push(String(m.name || "").replace(/^models\//, ""));
    });
    return out;
  };
})(typeof window !== "undefined" ? window : globalThis);

/* AI 提示詞:把「程式排好的命盤」整理成文字,連同使用者補充資料交給 AI。
   重點:命盤由程式計算(已用範例盤與 iztro 交叉驗證),AI 不得重排;要求誠實、不報喜不報憂。
   這裡絕不放入 API 金鑰。 */
(function (root) {
  const ZW = (root.ZW = root.ZW || {});
  const AI = (ZW.AI = ZW.AI || {});

  AI.MODES = [
    { id: "overall", label: "全盤總評", ask: "對整張命盤做完整分析:性格與格局、命宮與身宮、各宮優缺點、四化影響、一生主要課題。" },
    { id: "career", label: "事業與工作", ask: "重點分析事業宮、官祿、財帛、遷移與其三方四正,適合的工作型態、轉職或考試的時機與風險。" },
    { id: "love", label: "感情與婚姻", ask: "重點分析夫妻宮、福德、子女、交友與其三方四正,感情模式、婚姻風險、與伴侶相處的課題。" },
    { id: "wealth", label: "財運與理財", ask: "重點分析財帛、田宅、福德、官祿與其三方四正,賺錢方式、守財能力、破財風險。不提供具體投資建議。" },
    { id: "health", label: "健康傾向(非診斷)", ask: "重點看疾厄宮與命宮,只談生活上的注意方向,不做醫療診斷,並提醒有症狀應就醫。" },
    { id: "now", label: "目前大限與今年流年", ask: "重點分析目前十年大限所在宮位、流年命宮的落點及其三方四正,列出今年與未來幾年的機會與風險。(資料中未提供流年四化,不要自行編造。)" },
    { id: "verify", label: "對照已發生的事(驗證命盤)", ask: "把使用者提供的已發生事件逐一對照命盤,判斷哪些吻合、哪些不吻合、哪些無法判斷,誠實指出命盤解釋不了的地方。" },
    { id: "custom", label: "自訂問題", ask: "針對使用者的問題回答,必須引用命盤中的具體星曜與宮位作為依據。" }
  ];

  const SYSTEM = [
    "你是一位嚴謹、誠實的紫微斗數分析師,使用繁體中文(台灣用語)回答。",
    "【資料來源】使用者提供的命盤是由程式依標準規則排好的(已與其他排盤軟體交叉驗證)。請直接採用,不要重新排盤,也不要自行更改星曜、宮位、亮度、四化或大限;若你記憶中的算法與提供的資料不同,以提供的資料為準。",
    "【分析要求】",
    "1. 必須正確、具體:每個結論都要指出依據(哪個宮位、哪些星曜、亮度、四化、三方四正)。沒有依據的話不要寫。",
    "2. 不能只說好話:每個主題都要同時說明優勢與缺點、風險、容易出問題的地方;凶象、化忌、煞星、陷落、空宮要直接說清楚,不要用含糊語氣淡化。",
    "3. 不要為了討好使用者而附和。若命盤與使用者自述的事件不符,要明說「不吻合」,不可硬湊;命盤證據互相矛盾時要指出矛盾。",
    "4. 區分「命盤明確顯示」與「推測」,不確定時直說不確定;不要把機率講成必然,也不要宿命論或恐嚇。",
    "5. 不做醫療診斷、法律或投資的確定性建議;健康、財務、法律事項只提供方向並建議諮詢專業人士。",
    "6. 結尾給出可執行的建議(哪些該做、哪些該避開),建議要針對缺點與風險,而不是只有鼓勵。",
    "【格式】使用 Markdown:用 ## 標題分段,條列重點,最後加「整體評估(含主要風險)」。不要輸出與命盤無關的客套話。"
  ].join("\n");

  const BRI = { "不": "不得地" };
  const starText = (s) => s.name + (s.bright ? "(" + (BRI[s.bright] || s.bright) + ")" : "") + (s.sihua ? "化" + s.sihua : "");
  const byBranch = (chart, b) => chart.cells.find((x) => x.branch === b);
  function groupStars(chart, g) {
    const c = byBranch(chart, g.branchIdx);
    return c ? c.left.concat(c.right).map(starText) : g.stars;
  }
  function cellStars(c) {
    const main = c.left.filter((s) => s.kind === "main").map(starText);
    const others = c.left.filter((s) => s.kind !== "main").concat(c.right).map(starText);
    return { main, others };
  }

  /* 把命盤整理成文字(含四化、大限、流年與各宮三方四正、☆ 吉凶程度) */
  AI.chartToText = function (chart, reading) {
    const L = [];
    const pName = (b) => { const c = chart.cells.find((x) => x.branch === b); return c ? c.name : ""; };
    L.push("## 基本資料");
    L.push("- 性別:" + chart.gender + "(" + chart.yinyang + ",大限" + chart.dirText + ")");
    L.push("- 出生(國曆):" + chart.birthSolar.year + "/" + chart.birthSolar.month + "/" + chart.birthSolar.day + " " + chart.hourName + (chart.lateZi ? "(晚子時)" : ""));
    L.push("- 農曆:" + chart.lunarText + ";生肖:" + chart.zodiac);
    L.push("- 五行局:" + chart.bureauName + ";命主:" + chart.mingzhu + ";身主:" + chart.shenzhu);
    const ming = chart.cells[chart.mingIdx], shen = chart.cells[chart.shenIdx];
    L.push("- 命宮在 " + ming.stem + chartBranch(ming) + ";身宮落在「" + shen.name + "」");
    L.push("- 本命四化:" + chart.siHua.map((h) => h.star + h.hua).join("、"));
    const f = chart.flow;
    if (f && f.enabled) {
      const big = chart.cells[f.bigIdx];
      L.push("- 排盤日期:" + chart.flowDate.year + "/" + chart.flowDate.month + "/" + chart.flowDate.day + ",虛歲 " + f.age);
      L.push("- 目前大限:" + big.limit + " 歲,在「" + big.name + "」(" + big.stem + chartBranch(big) + ")");
      L.push("- 流年:" + f.year + "年,流年命宮落在本命「" + chart.cells[f.yearIdx].name + "」;小限落在「" + chart.cells[f.smallIdx].name + "」");
    }
    L.push("");
    L.push("## 十二宮(星曜(亮度)化X;亮度:廟旺得利平不得地陷;吉凶統計為程式依星曜與四化統計的 0~5 級,僅供參考)");
    const order = chart.cells.map((c, i) => i).sort((a, b) => nameRank(chart.cells[a].name) - nameRank(chart.cells[b].name));
    order.forEach((i) => {
      const c = chart.cells[i];
      const { main, others } = cellStars(c);
      const rp = reading && reading.palaces.find((p) => p.branch === c.branch);
      const marks = c.marks && c.marks.length ? "【" + c.marks.join("、") + "】" : "";
      L.push("### " + c.name + "(" + c.stem + chartBranch(c) + ")" + (c.isShen ? "〔身宮〕" : "") + marks + " 大限 " + c.limit);
      L.push("- 主星:" + (main.length ? main.join("、") : "空宮(借對宮:" + oppStars(chart, c) + ")"));
      L.push("- 輔雜曜:" + (others.length ? others.join("、") : "無"));
      if (rp) {
        const sf = rp.sf, G = (g) => g.name + "[" + groupStars(chart, Object.assign({ branchIdx: BR.indexOf(g.branch) }, g)).join(" ") + "]";
        L.push("- 三方四正:對宮 " + G(sf.opposite) + ";三合 " + sf.trines.map(G).join(";"));
        L.push("- 吉凶統計:吉 " + rp.score.goodLevel + "/5、凶 " + rp.score.badLevel + "/5");
      }
    });
    return L.join("\n");
  };

  const BR = "子丑寅卯辰巳午未申酉戌亥";
  function chartBranch(c) { return BR[c.branch]; }
  const NAMES = ["命宮", "兄弟宮", "夫妻宮", "子女宮", "財帛宮", "疾厄宮", "遷移宮", "交友宮", "官祿宮", "田宅宮", "福德宮", "父母宮"];
  function nameRank(n) { const i = NAMES.indexOf(n); return i < 0 ? 99 : i; }
  function oppStars(chart, c) {
    const o = chart.cells.find((x) => x.branch === (c.branch + 6) % 12);
    return o ? o.left.filter((s) => s.kind === "main").map(starText).join("、") || "無主星" : "";
  }

  /* 組出完整提示詞。opts: { mode, question, info } */
  AI.buildPrompt = function (chart, reading, opts) {
    opts = opts || {};
    const mode = AI.MODES.find((m) => m.id === opts.mode) || AI.MODES[0];
    const parts = [];
    parts.push(AI.chartToText(chart, reading));
    parts.push("");
    parts.push("## 使用者補充資料(使用者自述,未經查證)");
    parts.push((opts.info || "").trim() || "(未提供)");
    parts.push("");
    parts.push("## 分析任務:" + mode.label);
    parts.push(mode.ask);
    if ((opts.question || "").trim()) parts.push("使用者的問題:" + opts.question.trim());
    parts.push("");
    parts.push("請依系統指示作答:引用命盤依據、同時講優缺點與風險、不要只說好話、不吻合就直說。");
    return { system: SYSTEM, user: parts.join("\n") };
  };
})(typeof window !== "undefined" ? window : globalThis);

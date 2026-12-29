const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");

const {
  parseTimeInput,
  normalizeGender,
  normalizePalaceQuery,
  generateChart,
  getHoroscope,
  analyzePalace,
  compareCharts,
} = require("../src/core/engine.js");
const { renderChartSvg } = require("../src/core/svg-renderer.js");
const { dispatchTool, createMcpServer } = require("../src/mcp/server.js");
const { TOOLS } = require("../src/mcp/schemas.js");

test("时间、性别、宫位别名解析准确", () => {
  assert.equal(parseTimeInput("00:30"), 0); // 早子时
  assert.equal(parseTimeInput("01:00"), 1); // 丑时
  assert.equal(parseTimeInput("12:15"), 6); // 午时
  assert.equal(parseTimeInput("23:30"), 12); // 晚子时
  assert.equal(parseTimeInput("晚子时"), 12);
  assert.equal(parseTimeInput("早子时"), 0);
  assert.equal(parseTimeInput("午时"), 6);
  assert.equal(parseTimeInput(undefined, 9), 9);

  assert.equal(normalizeGender("male"), "男");
  assert.equal(normalizeGender("女"), "女");

  assert.equal(normalizePalaceQuery("夫妻宫"), "夫妻");
  assert.equal(normalizePalaceQuery("事业宫"), "官禄");
  assert.equal(normalizePalaceQuery("交友宫"), "仆役");
  assert.equal(normalizePalaceQuery("奴仆"), "仆役");
  assert.equal(normalizePalaceQuery("寅"), 0);
  assert.equal(normalizePalaceQuery("丑"), 11);
});

test("排盘核心规则验证：2000-08-16 寅时 男（十二宫逆布、五行局、紫府寅申对称、五虎遁）", () => {
  const chart = generateChart({
    name: "测试命例",
    gender: "male",
    birthDate: "2000-08-16",
    birthTime: "04:00", // 寅时 timeIndex=2
  });

  assert.equal(chart.basicInfo.gender, "男");
  assert.equal(chart.basicInfo.fiveElementsClass, "木三局");
  assert.equal(chart.palaces.length, 12);

  // 验证命宫在壬午，主星紫微庙
  const soul = chart.palaces.find((p) => p.name === "命宫");
  assert.ok(soul);
  assert.equal(soul.stemBranch, "壬午");
  assert.equal(soul.majorStars[0].name, "紫微");
  assert.equal(soul.majorStars[0].brightness, "庙");

  // 验证十二宫严格按逆时针排布（命宫 index=4 午 -> 兄弟 index=3 巳 -> 夫妻 index=2 辰...）
  const expectedOrder = [
    "命宫",
    "兄弟",
    "夫妻",
    "子女",
    "财帛",
    "疾厄",
    "迁移",
    "仆役",
    "官禄",
    "田宅",
    "福德",
    "父母",
  ];
  for (let i = 0; i < 12; i++) {
    const idx = (soul.index - i + 12) % 12;
    assert.equal(chart.palaces[idx].name, expectedOrder[i]);
  }

  // 验证紫微与天府关于寅申轴对称（寅=0 轴，紫微 index + 天府 index ≡ 0 mod 12）
  const ziweiPalace = chart.palaces.find((p) => p.majorStars.some((s) => s.name === "紫微"));
  const tianfuPalace = chart.palaces.find((p) => p.majorStars.some((s) => s.name === "天府"));
  assert.equal((ziweiPalace.index + tianfuPalace.index) % 12, 0);

  // 验证大限列表为 12 个且按阳男顺行递增
  assert.equal(chart.decadalList.length, 12);
  assert.deepEqual(chart.decadalList[0].ageRange, [3, 12]);
  assert.deepEqual(chart.decadalList[1].ageRange, [13, 22]);

  // 验证生年四化完整（按 禄、权、科、忌 顺序）
  assert.deepEqual(Object.keys(chart.birthMutagens), ["禄", "权", "科", "忌"]);

  // 验证每宫包含本宫自化与视同自化字段（钦天四化联动所需）
  for (const p of chart.palaces) {
    assert.ok(Array.isArray(p.selfMutagens));
    assert.ok(Array.isArray(p.oppositeMutagens));
  }
});

test("阳历与农历排盘一致性 & 晚子时配置差异", () => {
  // 2000-08-16 阳历 = 农历 2000-07-17
  const solarChart = generateChart({
    calendarType: "solar",
    birthDate: "2000-08-16",
    timeIndex: 2,
    gender: "男",
  });
  const lunarChart = generateChart({
    calendarType: "lunar",
    birthDate: "2000-07-17",
    timeIndex: 2,
    gender: "男",
  });

  assert.equal(solarChart.basicInfo.fiveElementsClass, lunarChart.basicInfo.fiveElementsClass);
  assert.equal(solarChart.basicInfo.soulPalace, lunarChart.basicInfo.soulPalace);
  assert.equal(solarChart.basicInfo.bodyPalace, lunarChart.basicInfo.bodyPalace);

  // 晚子时 forward vs current 配置应当生效
  const forwardLateZi = generateChart({
    birthDate: "1995-05-12",
    birthTime: "23:30",
    gender: "女",
    config: { dayDivide: "forward" },
  });
  const currentLateZi = generateChart({
    birthDate: "1995-05-12",
    birthTime: "23:30",
    gender: "女",
    config: { dayDivide: "current" },
  });
  assert.equal(forwardLateZi.basicInfo.config.dayDivide, "forward");
  assert.equal(currentLateZi.basicInfo.config.dayDivide, "current");
  assert.notDeepEqual(
    forwardLateZi.palaces.map((p) => p.majorStars.map((s) => s.name)),
    currentLateZi.palaces.map((p) => p.majorStars.map((s) => s.name)),
  );
});

test("流派配置（中州派 & 自定义四化表）生效且不污染后续默认排盘", () => {
  const customChart = generateChart({
    birthDate: "1990-05-15",
    birthTime: "12:00",
    gender: "男",
    config: {
      mutagens: {
        庚: ["太阳", "武曲", "天同", "天相"],
      },
    },
  });
  assert.equal(customChart.birthMutagens["科"].star, "天同");
  assert.equal(customChart.birthMutagens["忌"].star, "天相");

  // 后续默认调用不应被污染（庚干默认：阳武阴同）
  const defaultChart = generateChart({
    birthDate: "1990-05-15",
    birthTime: "12:00",
    gender: "男",
  });
  assert.equal(defaultChart.birthMutagens["科"].star, "太阴");
  assert.equal(defaultChart.birthMutagens["忌"].star, "天同");

  // 中州派地盘排法可正常生成
  const earthChart = generateChart({
    birthDate: "1990-05-15",
    birthTime: "12:00",
    gender: "男",
    astroType: "earth",
    config: { algorithm: "zhongzhou" },
  });
  assert.equal(earthChart.basicInfo.astroType, "earth");
  assert.equal(earthChart.basicInfo.config.algorithm, "zhongzhou");
});

test("运限盘（大限/小限/流年/流月/流日/流时）及 chartId 缓存复用", () => {
  const chart = generateChart({
    birthDate: "1990-05-15",
    birthTime: "12:00",
    gender: "男",
  });

  const h = getHoroscope({
    chartId: chart.chartId,
    targetDate: "2026-12-11",
    targetTime: "21:30",
    includeYearlyList: true,
    includeMonthlyList: true,
  });

  assert.equal(h.targetSolarDate, "2026-12-11");
  assert.ok(h.nominalAge > 30);
  assert.equal(h.decadal.mutagens.length, 4);
  assert.equal(h.yearly.mutagens.length, 4);
  assert.equal(h.monthly.mutagens.length, 4);
  assert.equal(h.daily.mutagens.length, 4);
  assert.equal(h.hourly.mutagens.length, 4);
  assert.equal(h.yearlyList.length, 10);
  assert.ok(h.monthlyList.length >= 12);
});

test("宫位分析：三方四正、夹宫、宫干飞星四化与流年宫位查询", () => {
  const detail = analyzePalace({
    birthDate: "1990-05-15",
    birthTime: "12:00",
    gender: "男",
    palaceName: "夫妻宫",
  });

  assert.equal(detail.targetPalace.name, "夫妻");
  assert.equal(detail.surroundedPalaces.opposite.index, (detail.targetPalace.index + 6) % 12);
  assert.equal(detail.flankingPalaces.previous.index, (detail.targetPalace.index + 11) % 12);
  assert.equal(detail.flankingPalaces.next.index, (detail.targetPalace.index + 1) % 12);
  assert.equal(detail.flyingMutagens.length, 4);
  assert.ok(detail.incomingMutagens.length > 0);

  // 按星曜查询
  const byStar = analyzePalace({
    birthDate: "1990-05-15",
    birthTime: "12:00",
    gender: "男",
    starName: "紫微",
  });
  assert.ok(byStar.targetPalace.majorStars.some((s) => s.name === "紫微"));

  // 查询流年官禄宫
  const yearlyCareer = analyzePalace({
    birthDate: "1990-05-15",
    birthTime: "12:00",
    gender: "男",
    palaceName: "事业宫",
    scope: "yearly",
    targetDate: "2026-12-11",
  });
  assert.equal(yearlyCareer.scope, "yearly");
  assert.equal(yearlyCareer.targetSolarDate, "2026-12-11");
});

test("双盘合盘对照（叠宫与互飞四化）", () => {
  const cmp = compareCharts({
    personA: { name: "甲", gender: "男", birthDate: "1990-05-15", birthTime: "12:00" },
    personB: { name: "乙", gender: "女", birthDate: "1992-08-20", birthTime: "08:30" },
  });

  assert.equal(cmp.palaceOverlays.length, 12);
  assert.equal(cmp.aToBFlying.length, 5);
  assert.equal(cmp.bToAFlying.length, 5);
  assert.ok(cmp.keyRelations.aPalacesInB["命宫"].landsInB);
  assert.ok(cmp.keyRelations.bPalacesInA["夫妻"].landsInA);
});

test("传统 4×4 SVG 命盘图渲染与文件导出", () => {
  const tmpFile = path.join(os.tmpdir(), `ziwei-test-${Date.now()}.svg`);
  try {
    const rendered = renderChartSvg({
      name: "测试盘",
      gender: "女",
      birthDate: "1995-05-12",
      birthTime: "14:30",
      targetDate: "2026-12-11",
      theme: "dark",
      outputPath: tmpFile,
    });

    assert.equal(rendered.theme, "dark");
    assert.equal(rendered.savedPath, tmpFile);
    assert.ok(fs.existsSync(tmpFile));
    const content = fs.readFileSync(tmpFile, "utf8");
    assert.ok(content.startsWith("<?xml version=\"1.0\""));
    assert.ok(content.includes("<svg "));
    assert.ok(content.includes("紫微斗数命盘"));
    assert.ok(content.includes("运限快照：2026-12-11"));
    for (const branch of ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"]) {
      assert.ok(content.includes(`data-branch="${branch}"`), `SVG 应包含地支 ${branch}`);
    }
    // 默认采用 ABCD 四化代码（A=禄 B=权 C=科 D=忌）
    assert.ok(content.includes("能量代码：A 禄 · B 权 · C 科 · D 忌"));
    // 默认渲染离心自化（向外箭头）与向心自化（指向对宫箭头）
    assert.ok(content.includes('data-mutagen-type="centrifugal"'));
    assert.ok(content.includes('data-mutagen-type="centripetal"'));
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test("默认 4×4 SVG 命盘：1968-11-29 丑时男（28px大号主辅与羊陀刑姚空劫、20px自化星、16px杂曜、ABCD能量、来因宫）", () => {
  const rendered = renderChartSvg({
    gender: "男",
    birthDate: "1968-11-29",
    birthTime: "丑时",
  });
  const svg = rendered.svg;

  // 红色主星与蓝色辅星（如 天马、文曲、禄存、左辅、右弼、文昌）均放大至 28px 粗体
  assert.ok(svg.includes('font-size="28" font-weight="700" fill="#b91c1c">紫微'));
  assert.ok(svg.includes('font-size="28" font-weight="700" fill="#1d4ed8">右弼</text>'));
  assert.ok(svg.includes('font-size="28" font-weight="700" fill="#1d4ed8">文昌<tspan'));
  assert.ok(svg.includes('font-size="28" font-weight="700" fill="#1d4ed8">天马</text>'));

  // 擎羊、陀罗、天刑、天姚、地空、地劫六星同步放大至 28px 粗体，且天刑/天姚不再重复出现在灰字杂曜区
  assert.ok(svg.includes('font-size="28" font-weight="700" fill="#7c3aed">擎羊<tspan'));
  assert.ok(svg.includes('font-size="28" font-weight="700" fill="#7c3aed">陀罗<tspan'));
  assert.ok(svg.includes('font-size="28" font-weight="700" fill="#7c3aed">天刑</text>'));
  assert.ok(svg.includes('font-size="28" font-weight="700" fill="#7c3aed">天姚</text>'));
  assert.ok(svg.includes('font-size="28" font-weight="700" fill="#7c3aed">地空</text>'));
  assert.ok(svg.includes('font-size="28" font-weight="700" fill="#7c3aed">地劫</text>'));
  assert.ok(!svg.includes("天才  天厨  天月  天刑"));
  assert.ok(!svg.includes("天姚  三台  天哭"));
  // 火星、铃星为 18px，第三层杂曜放大至 16px
  assert.ok(svg.includes('font-size="18" font-weight="600" fill="#7c3aed">火星<tspan'));
  assert.ok(svg.includes('font-size="18" font-weight="600" fill="#7c3aed">铃星<tspan'));
  assert.ok(svg.includes('font-size="16" font-weight="500" fill="#6b7280">'));

  // 生年四化采用 A/B/C/D 实心方标
  assert.ok(svg.includes(">A</text>"));
  assert.ok(svg.includes(">B</text>"));
  assert.ok(svg.includes(">C</text>"));
  assert.ok(svg.includes(">D</text>"));

  // 离心自化与向心自化（标注主星放大至 20px 粗体）
  assert.ok(svg.includes('data-mutagen-type="centrifugal" data-code="C" data-star="武曲"'));
  assert.ok(svg.includes('data-mutagen-type="centrifugal" data-code="D" data-star="文昌"'));
  assert.ok(svg.includes('data-mutagen-type="centripetal" data-code="D" data-star="廉贞"'));
  assert.ok(svg.includes('data-mutagen-type="centripetal" data-code="A" data-star="贪狼"'));
  assert.ok(svg.includes('font-size="20" font-weight="700" fill="#1d4ed8">武曲</text>'));

  // 空宫不显示“空宫”二字，且中宫显示来因宫及其所属宫位
  assert.ok(!svg.includes(">空宫</text>"));
  assert.ok(svg.includes("来因宫：戊午（财帛宫）"));
});

test("MCP Server 工具注册与调度正常", () => {
  const server = createMcpServer();
  assert.ok(server);
  assert.equal(TOOLS.length, 8);

  const res = dispatchTool("generate_chart", {
    gender: "男",
    birthDate: "2000-08-16",
    birthTime: "04:00",
    format: "markdown",
  });
  assert.ok(!res.isError);
  assert.ok(res.content[0].text.includes("木三局"));
  assert.ok(res.content[0].text.includes("紫微(庙)"));
});

test("CLI 独立命令运行正常", () => {
  const out = execFileSync(
    process.execPath,
    [
      path.resolve(__dirname, "../src/cli.js"),
      "chart",
      "--date",
      "2000-08-16",
      "--time",
      "04:00",
      "--gender",
      "男",
    ],
    { encoding: "utf8" },
  );
  assert.ok(out.includes("木三局"));
  assert.ok(out.includes("壬午"));
  assert.ok(out.includes("紫微(庙)"));
});

test("MCP Stdio 服务器端到端 JSON-RPC 通信（initialize + tools/list + tools/call）", async () => {
  const child = spawn(process.execPath, [path.resolve(__dirname, "../src/index.js")], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  const responses = new Map();
  let buffer = "";
  const waiters = new Map();

  child.stdout.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined) {
        responses.set(msg.id, msg);
        const resolve = waiters.get(msg.id);
        if (resolve) {
          waiters.delete(msg.id);
          resolve(msg);
        }
      }
    }
  });

  const sendRequest = (id, method, params = {}) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`RPC 超时: ${method}`)), 8000);
      waiters.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });

  try {
    const initRes = await sendRequest(1, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
    });
    assert.equal(initRes.result.serverInfo.name, "ziwei-doushu");
    assert.equal(initRes.result.serverInfo.version, "2.0.0");

    const listRes = await sendRequest(2, "tools/list", {});
    const toolNames = listRes.result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, [
      "generate_chart",
      "get_horoscope",
      "analyze_palace",
      "compare_charts",
      "render_chart_svg",
      "search_notes",
      "read_note",
      "save_analysis_note",
    ]);

    const callRes = await sendRequest(3, "tools/call", {
      name: "generate_chart",
      arguments: {
        gender: "男",
        birthDate: "2000-08-16",
        birthTime: "04:00",
      },
    });
    assert.ok(!callRes.result.isError);
    const parsed = JSON.parse(callRes.result.content[0].text);
    assert.equal(parsed.basicInfo.fiveElementsClass, "木三局");
    assert.equal(parsed.basicInfo.soulPalace, "壬午（命宫）");
  } finally {
    child.kill();
  }
});

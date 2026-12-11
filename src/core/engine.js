/**
 * 紫微斗数核心排盘与查盘引擎（基于 iztro）
 * 提供本命盘、运限盘（大限/小限/流年/流月/流日/流时）、三方四正、夹宫、飞星四化与双盘对照。
 */

const { astro, util } = require("iztro");
const crypto = require("crypto");

const MUTAGEN_LABELS = ["禄", "权", "科", "忌"];

const SHICHEN_LIST = [
  { index: 0, name: "早子时", aliases: ["早子", "早子时", "子时", "子"], range: "00:00~01:00" },
  { index: 1, name: "丑时", aliases: ["丑", "丑时"], range: "01:00~03:00" },
  { index: 2, name: "寅时", aliases: ["寅", "寅时"], range: "03:00~05:00" },
  { index: 3, name: "卯时", aliases: ["卯", "卯时"], range: "05:00~07:00" },
  { index: 4, name: "辰时", aliases: ["辰", "辰时"], range: "07:00~09:00" },
  { index: 5, name: "巳时", aliases: ["巳", "巳时"], range: "09:00~11:00" },
  { index: 6, name: "午时", aliases: ["午", "午时"], range: "11:00~13:00" },
  { index: 7, name: "未时", aliases: ["未", "未时"], range: "13:00~15:00" },
  { index: 8, name: "申时", aliases: ["申", "申时"], range: "15:00~17:00" },
  { index: 9, name: "酉时", aliases: ["酉", "酉时"], range: "17:00~19:00" },
  { index: 10, name: "戌时", aliases: ["戌", "戌时"], range: "19:00~21:00" },
  { index: 11, name: "亥时", aliases: ["亥", "亥时"], range: "21:00~23:00" },
  { index: 12, name: "晚子时", aliases: ["晚子", "晚子时", "夜子", "夜子时"], range: "23:00~00:00" },
];

const EARTHLY_BRANCHES_FROM_YIN = [
  "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥", "子", "丑",
];

const PALACE_NAME_ALIASES = {
  命: "命宫",
  命宫: "命宫",
  兄弟: "兄弟",
  兄弟宫: "兄弟",
  夫妻: "夫妻",
  夫妻宫: "夫妻",
  子女: "子女",
  子女宫: "子女",
  财: "财帛",
  财帛: "财帛",
  财帛宫: "财帛",
  疾厄: "疾厄",
  疾厄宫: "疾厄",
  迁移: "迁移",
  迁移宫: "迁移",
  仆役: "仆役",
  仆役宫: "仆役",
  奴仆: "仆役",
  奴仆宫: "仆役",
  交友: "仆役",
  交友宫: "仆役",
  官禄: "官禄",
  官禄宫: "官禄",
  事业: "官禄",
  事业宫: "官禄",
  田宅: "田宅",
  田宅宫: "田宅",
  福德: "福德",
  福德宫: "福德",
  父母: "父母",
  父母宫: "父母",
};

const STEM_PINYIN_MAP = {
  甲: "jia",
  乙: "yi",
  丙: "bing",
  丁: "ding",
  戊: "wu",
  己: "ji",
  庚: "geng",
  辛: "xin",
  壬: "ren",
  癸: "gui",
};

// 轻量内存缓存（最多保留 200 份，支持可选 chartId 复用）
const MAX_CACHE_SIZE = 200;
const chartCache = new Map();

function cacheChart(chartId, entry) {
  if (chartCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = chartCache.keys().next().value;
    chartCache.delete(oldestKey);
  }
  chartCache.set(chartId, entry);
}

/**
 * 解析日期字符串，返回标准化 YYYY-M-D
 */
function normalizeDateStr(dateStr, fieldName = "birthDate") {
  if (typeof dateStr !== "string" || !dateStr.trim()) {
    throw new Error(`${fieldName} 不能为空，格式应为 YYYY-MM-DD`);
  }
  const match = dateStr.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!match) {
    throw new Error(`${fieldName} 格式无效: "${dateStr}"，应为 YYYY-MM-DD`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error(`${fieldName} 日期超出合理范围: "${dateStr}"`);
  }
  return `${year}-${month}-${day}`;
}

/**
 * 解析时辰：支持 timeIndex(0~12)、"HH:mm" 时间串或中文时辰名
 */
function parseTimeInput(birthTime, timeIndex) {
  if (timeIndex !== undefined && timeIndex !== null && timeIndex !== "") {
    const idx = Number(timeIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx > 12) {
      throw new Error(`timeIndex 必须是 0~12 的整数（0=早子时, 12=晚子时），收到: ${timeIndex}`);
    }
    return idx;
  }

  if (typeof birthTime === "number" && Number.isInteger(birthTime)) {
    if (birthTime >= 0 && birthTime <= 12) return birthTime;
    throw new Error(`时间索引超出范围: ${birthTime}`);
  }

  if (typeof birthTime === "string" && birthTime.trim()) {
    const trimmed = birthTime.trim();

    // 匹配中文时辰名
    for (const item of SHICHEN_LIST) {
      if (item.aliases.includes(trimmed)) {
        return item.index;
      }
    }

    // 匹配 HH:mm 或 HH:mm:ss
    const timeMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (timeMatch) {
      const hour = Number(timeMatch[1]);
      const minute = Number(timeMatch[2]);
      if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
        throw new Error(`birthTime 超出有效时间范围 (00:00~23:59): "${birthTime}"`);
      }
      return util.timeToIndex(hour);
    }

    throw new Error(
      `无法解析出生时间 "${birthTime}"，请传入 "HH:mm"（如 "14:30"）、中文时辰（如 "午时"/"晚子时"）或 timeIndex (0~12)`,
    );
  }

  throw new Error("必须提供 birthTime（如 \"14:30\" 或 \"午时\"）或 timeIndex（0~12）");
}

/**
 * 标准化性别
 */
function normalizeGender(gender) {
  if (typeof gender !== "string") {
    throw new Error("gender 必须是 male/female 或 男/女");
  }
  const g = gender.trim().toLowerCase();
  if (["male", "m", "男"].includes(g)) return "男";
  if (["female", "f", "女"].includes(g)) return "女";
  throw new Error(`无效的性别参数: "${gender}"，请传 male/female 或 男/女`);
}

/**
 * 标准化宫位查询（支持索引 0~11、地支 寅~丑、宫位名及常见别名）
 */
function normalizePalaceQuery(query) {
  if (typeof query === "number" && Number.isInteger(query) && query >= 0 && query <= 11) {
    return query;
  }
  if (typeof query !== "string" || !query.trim()) {
    throw new Error("palaceName 不能为空");
  }
  const trimmed = query.trim();

  // 数字字符串
  if (/^\d+$/.test(trimmed)) {
    const idx = Number(trimmed);
    if (idx >= 0 && idx <= 11) return idx;
  }

  // 地支（寅=0 .. 丑=11）
  const branchClean = trimmed.endsWith("宫") && trimmed.length === 2 ? trimmed[0] : trimmed;
  const branchIdx = EARTHLY_BRANCHES_FROM_YIN.indexOf(branchClean);
  if (branchIdx !== -1) {
    return branchIdx;
  }

  // 宫名别名
  if (PALACE_NAME_ALIASES[trimmed]) {
    return PALACE_NAME_ALIASES[trimmed];
  }

  return trimmed;
}

/**
 * 清洗并规范化 iztro config
 */
function normalizeConfig(rawConfig) {
  if (!rawConfig || typeof rawConfig !== "object") return undefined;
  const config = {};

  if (rawConfig.algorithm) {
    if (!["default", "zhongzhou"].includes(rawConfig.algorithm)) {
      throw new Error(`无效的 algorithm: ${rawConfig.algorithm}（可选 default | zhongzhou）`);
    }
    config.algorithm = rawConfig.algorithm;
  }
  if (rawConfig.yearDivide) {
    if (!["normal", "exact"].includes(rawConfig.yearDivide)) {
      throw new Error(`无效的 yearDivide: ${rawConfig.yearDivide}（可选 normal | exact）`);
    }
    config.yearDivide = rawConfig.yearDivide;
  }
  if (rawConfig.horoscopeDivide) {
    if (!["normal", "exact"].includes(rawConfig.horoscopeDivide)) {
      throw new Error(`无效的 horoscopeDivide: ${rawConfig.horoscopeDivide}（可选 normal | exact）`);
    }
    config.horoscopeDivide = rawConfig.horoscopeDivide;
  }
  if (rawConfig.ageDivide) {
    if (!["normal", "birthday"].includes(rawConfig.ageDivide)) {
      throw new Error(`无效的 ageDivide: ${rawConfig.ageDivide}（可选 normal | birthday）`);
    }
    config.ageDivide = rawConfig.ageDivide;
  }
  if (rawConfig.dayDivide) {
    if (!["current", "forward"].includes(rawConfig.dayDivide)) {
      throw new Error(`无效的 dayDivide: ${rawConfig.dayDivide}（可选 current | forward）`);
    }
    config.dayDivide = rawConfig.dayDivide;
  }
  if (rawConfig.mutagens && typeof rawConfig.mutagens === "object") {
    config.mutagens = rawConfig.mutagens;
  }
  if (rawConfig.brightness && typeof rawConfig.brightness === "object") {
    config.brightness = rawConfig.brightness;
  }

  return Object.keys(config).length > 0 ? config : undefined;
}

/**
 * 获取某天干对应的四化星名 [禄, 权, 科, 忌]，尊重自定义 config.mutagens
 */
function getStemMutagenStars(stem, config) {
  if (config && config.mutagens) {
    if (Array.isArray(config.mutagens[stem]) && config.mutagens[stem].length === 4) {
      return config.mutagens[stem];
    }
    const pinyin = STEM_PINYIN_MAP[stem];
    if (pinyin) {
      const candidates = [pinyin, `${pinyin}Heavenly`];
      for (const key of candidates) {
        if (Array.isArray(config.mutagens[key]) && config.mutagens[key].length === 4) {
          return config.mutagens[key];
        }
      }
    }
  }
  return util.getMutagensByHeavenlyStem(stem);
}

/**
 * 简化星曜对象，去除冗余字段
 */
function formatStar(star) {
  const out = {
    name: star.name,
    type: star.type,
  };
  if (star.brightness) out.brightness = star.brightness;
  if (star.mutagen) out.mutagen = star.mutagen;
  return out;
}

/**
 * 计算某宫宫干飞星四化落入目标星盘的位置
 */
function computeFlyingMutagens(sourcePalace, targetAstrolabe, config) {
  const stem = sourcePalace.heavenlyStem;
  const stars = getStemMutagenStars(stem, config);
  const isSameChart = sourcePalace.astrolabe && sourcePalace.astrolabe() === targetAstrolabe;

  return MUTAGEN_LABELS.map((mutagen, idx) => {
    const starName = stars[idx];
    let targetPalace = null;
    if (starName) {
      try {
        targetPalace = targetAstrolabe.star(starName).palace();
      } catch (_err) {
        targetPalace = null;
      }
    }

    const isSelfMutagen = Boolean(
      isSameChart && targetPalace && targetPalace.index === sourcePalace.index,
    );
    const isOppositeMutagen = Boolean(
      isSameChart && targetPalace && targetPalace.index === (sourcePalace.index + 6) % 12,
    );

    return {
      mutagen,
      star: starName || "",
      targetPalace: targetPalace ? targetPalace.name : null,
      targetStemBranch: targetPalace
        ? `${targetPalace.heavenlyStem}${targetPalace.earthlyBranch}`
        : null,
      targetIndex: targetPalace ? targetPalace.index : null,
      isSelfMutagen,
      isOppositeMutagen,
    };
  });
}

/**
 * 序列化单个宫位
 */
function serializePalace(astrolabe, palaceIndex, config) {
  const palace = astrolabe.palace(palaceIndex);
  if (!palace) return null;

  const flying = computeFlyingMutagens(palace, astrolabe, config);
  const selfMutagens = flying
    .filter((item) => item.isSelfMutagen)
    .map((item) => ({ mutagen: item.mutagen, star: item.star }));
  const oppositeMutagens = flying
    .filter((item) => item.isOppositeMutagen)
    .map((item) => ({
      mutagen: item.mutagen,
      star: item.star,
      targetPalace: item.targetPalace,
    }));

  return {
    index: palace.index,
    name: palace.name,
    heavenlyStem: palace.heavenlyStem,
    earthlyBranch: palace.earthlyBranch,
    stemBranch: `${palace.heavenlyStem}${palace.earthlyBranch}`,
    isBodyPalace: palace.isBodyPalace,
    isOriginalPalace: palace.isOriginalPalace,
    isEmpty: palace.isEmpty(),
    majorStars: palace.majorStars.map(formatStar),
    minorStars: palace.minorStars.map(formatStar),
    adjectiveStars: palace.adjectiveStars.map(formatStar),
    changsheng12: palace.changsheng12,
    boshi12: palace.boshi12,
    jiangqian12: palace.jiangqian12,
    suiqian12: palace.suiqian12,
    decadal: {
      range: palace.decadal.range,
      heavenlyStem: palace.decadal.heavenlyStem,
      earthlyBranch: palace.decadal.earthlyBranch,
      stemBranch: `${palace.decadal.heavenlyStem}${palace.decadal.earthlyBranch}`,
    },
    ages: palace.ages,
    selfMutagens,
    oppositeMutagens,
  };
}

/**
 * 从星盘中提取生年四化分布
 */
function extractBirthMutagens(astrolabe) {
  const found = {};
  for (let i = 0; i < 12; i++) {
    const p = astrolabe.palace(i);
    for (const star of [...p.majorStars, ...p.minorStars]) {
      if (star.mutagen) {
        found[star.mutagen] = {
          mutagen: star.mutagen,
          star: star.name,
          brightness: star.brightness || "",
          palace: p.name,
          stemBranch: `${p.heavenlyStem}${p.earthlyBranch}`,
          palaceIndex: p.index,
        };
      }
    }
  }
  const ordered = {};
  for (const label of MUTAGEN_LABELS) {
    if (found[label]) ordered[label] = found[label];
  }
  return ordered;
}

/**
 * 根据输入或 chartId 构建 / 获取星盘上下文
 */
function resolveAstrolabeContext(input) {
  if (!input || typeof input !== "object") {
    throw new Error("输入参数不能为空");
  }

  // 如果只传了 chartId，从内存缓存取
  if (input.chartId && !input.birthDate) {
    const cached = chartCache.get(input.chartId);
    if (!cached) {
      throw new Error(
        `未找到缓存命盘 chartId="${input.chartId}"（服务可能已重启），请直接传入 birthDate、birthTime/timeIndex 和 gender`,
      );
    }
    return cached;
  }

  const calendarType = input.calendarType || "solar";
  if (!["solar", "lunar"].includes(calendarType)) {
    throw new Error(`无效的 calendarType: "${calendarType}"，可选 solar | lunar`);
  }

  const dateStr = normalizeDateStr(input.birthDate, "birthDate");
  const timeIndex = parseTimeInput(input.birthTime, input.timeIndex);
  const gender = normalizeGender(input.gender);
  const isLeapMonth = Boolean(input.isLeapMonth);
  const fixLeap = input.fixLeap === undefined ? true : Boolean(input.fixLeap);
  const language = input.language || "zh-CN";
  const config = normalizeConfig(input.config);
  const astroType = input.astroType || "heaven";

  if (!["heaven", "earth", "human"].includes(astroType)) {
    throw new Error(`无效的 astroType: "${astroType}"（可选 heaven | earth | human）`);
  }

  const option = {
    type: calendarType,
    dateStr,
    timeIndex,
    gender,
    isLeapMonth,
    fixLeap,
    language,
    astroType,
  };
  if (config) {
    option.config = config;
  }

  const astrolabe = astro.withOptions(option);

  // 生成稳定的确定性 chartId（相同生辰与配置对应同一 ID）
  const fingerprint = JSON.stringify({
    name: input.name || "",
    calendarType,
    dateStr,
    timeIndex,
    gender,
    isLeapMonth,
    fixLeap,
    language,
    astroType,
    config: config || {},
  });
  const chartId = crypto.createHash("sha256").update(fingerprint).digest("hex").slice(0, 12);

  const context = {
    chartId,
    name: input.name || "",
    inputOption: option,
    config: config || {},
    astrolabe,
  };
  cacheChart(chartId, context);
  return context;
}

/**
 * 1. 生成完整本命盘
 */
function generateChart(input) {
  const ctx = resolveAstrolabeContext(input);
  const { astrolabe, chartId, name, config, inputOption } = ctx;

  const palaces = [];
  for (let i = 0; i < 12; i++) {
    palaces.push(serializePalace(astrolabe, i, config));
  }

  const soulPalace = palaces.find((p) => p.name === "命宫") || palaces[0];
  const bodyPalace = palaces.find((p) => p.isBodyPalace) || null;
  const originalPalace = palaces.find((p) => p.isOriginalPalace) || null;
  const birthMutagens = extractBirthMutagens(astrolabe);

  const basicInfo = {
    name: name || "未命名",
    gender: astrolabe.gender,
    solarDate: astrolabe.solarDate,
    lunarDate: astrolabe.lunarDate,
    fourPillars: astrolabe.chineseDate,
    time: astrolabe.time,
    timeRange: astrolabe.timeRange,
    zodiac: astrolabe.zodiac,
    sign: astrolabe.sign,
    fiveElementsClass: astrolabe.fiveElementsClass,
    soulStar: astrolabe.soul,
    bodyStar: astrolabe.body,
    soulPalace: soulPalace ? `${soulPalace.stemBranch}（${soulPalace.name}）` : "",
    bodyPalace: bodyPalace ? `${bodyPalace.stemBranch}（${bodyPalace.name}）` : "",
    originalPalace: originalPalace ? `${originalPalace.stemBranch}（${originalPalace.name}）` : "",
    astroType: inputOption.astroType,
    config: {
      algorithm: config.algorithm || "default",
      yearDivide: config.yearDivide || "normal",
      horoscopeDivide: config.horoscopeDivide || "normal",
      ageDivide: config.ageDivide || "normal",
      dayDivide: config.dayDivide || "forward",
      fixLeap: inputOption.fixLeap,
    },
  };

  const includeDecadalList = input.includeDecadalList !== false;
  let decadalList;
  if (includeDecadalList) {
    decadalList = astrolabe.decadalList().map((d, order) => ({
      order: order + 1,
      palaceIndex: d.index,
      originPalace: d.palaceName,
      stemBranch: `${d.heavenlyStem}${d.earthlyBranch}`,
      ageRange: d.ageRange,
      yearRange: d.yearRange,
      mutagens: MUTAGEN_LABELS.map((m, idx) => ({
        mutagen: m,
        star: d.mutagen[idx] || "",
      })),
    }));
  }

  return {
    chartId,
    basicInfo,
    birthMutagens,
    palaces,
    ...(decadalList ? { decadalList } : {}),
  };
}

/**
 * 格式化单个运限层（大限/小限/流年/流月/流日/流时）
 */
function formatHoroscopeLayer(astrolabe, item) {
  if (!item) return null;
  const originPalace = astrolabe.palace(item.index);

  // 叠宫映射：本运限十二宫 -> 对应本命宫位与地支
  const palaceMapping = (item.palaceNames || []).map((layerPalaceName, idx) => {
    const p = astrolabe.palace(idx);
    return {
      palaceIndex: idx,
      layerPalace: layerPalaceName,
      originPalace: p ? p.name : "",
      stemBranch: p ? `${p.heavenlyStem}${p.earthlyBranch}` : "",
    };
  });

  // 运限四化落宫
  const mutagens = MUTAGEN_LABELS.map((mutagen, idx) => {
    const starName = item.mutagen && item.mutagen[idx] ? item.mutagen[idx] : "";
    let starPalace = null;
    if (starName) {
      try {
        starPalace = astrolabe.star(starName).palace();
      } catch (_err) {
        starPalace = null;
      }
    }
    const layerPalace =
      starPalace && item.palaceNames ? item.palaceNames[starPalace.index] : null;
    return {
      mutagen,
      star: starName,
      originPalace: starPalace ? starPalace.name : null,
      layerPalace,
      stemBranch: starPalace ? `${starPalace.heavenlyStem}${starPalace.earthlyBranch}` : null,
    };
  });

  // 流曜分布（只保留有流曜的宫位）
  const flowStars = [];
  if (Array.isArray(item.stars)) {
    item.stars.forEach((starArr, idx) => {
      if (Array.isArray(starArr) && starArr.length > 0) {
        const p = astrolabe.palace(idx);
        flowStars.push({
          palaceIndex: idx,
          originPalace: p ? p.name : "",
          layerPalace: item.palaceNames ? item.palaceNames[idx] : "",
          stemBranch: p ? `${p.heavenlyStem}${p.earthlyBranch}` : "",
          stars: starArr.map((s) => s.name),
        });
      }
    });
  }

  return {
    name: item.name,
    palaceIndex: item.index,
    heavenlyStem: item.heavenlyStem,
    earthlyBranch: item.earthlyBranch,
    stemBranch: `${item.heavenlyStem}${item.earthlyBranch}`,
    originPalace: originPalace ? originPalace.name : "",
    mutagens,
    flowStars,
    palaceMapping,
  };
}

/**
 * 2. 获取运限盘（大限/小限/流年/流月/流日/流时）
 */
function getHoroscope(input) {
  const ctx = resolveAstrolabeContext(input);
  const { astrolabe, chartId } = ctx;

  let targetDateStr;
  if (input.targetDate) {
    targetDateStr = normalizeDateStr(input.targetDate, "targetDate");
  } else {
    const now = new Date();
    targetDateStr = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  }

  let targetTimeIndex;
  if (input.targetTime !== undefined || input.targetTimeIndex !== undefined) {
    targetTimeIndex = parseTimeInput(input.targetTime, input.targetTimeIndex);
  }

  const h = astrolabe.horoscope(targetDateStr, targetTimeIndex);

  const decadal = formatHoroscopeLayer(astrolabe, h.decadal);
  const age = {
    ...formatHoroscopeLayer(astrolabe, h.age),
    nominalAge: h.age.nominalAge,
  };
  const yearly = {
    ...formatHoroscopeLayer(astrolabe, h.yearly),
    yearlyDecStar: h.yearly.yearlyDecStar,
  };
  const monthly = formatHoroscopeLayer(astrolabe, h.monthly);
  const daily = formatHoroscopeLayer(astrolabe, h.daily);
  const hourly = formatHoroscopeLayer(astrolabe, h.hourly);

  const result = {
    chartId,
    targetSolarDate: h.solarDate,
    targetLunarDate: h.lunarDate,
    nominalAge: h.age.nominalAge,
    decadal,
    age,
    yearly,
    monthly,
    daily,
    hourly,
  };

  if (input.includeYearlyList) {
    const decadalOrder = astrolabe
      .decadalList()
      .findIndex((d) => d.index === h.decadal.index);
    if (decadalOrder >= 0) {
      result.yearlyList = astrolabe.yearlyList(decadalOrder).map((y) => {
        const op = astrolabe.palace(y.index);
        return {
          year: y.year,
          age: y.age,
          stemBranch: `${y.heavenlyStem}${y.earthlyBranch}`,
          originPalace: op ? op.name : "",
          mutagens: MUTAGEN_LABELS.map((m, i) => `${m}:${y.mutagen[i] || ""}`),
        };
      });
    }
  }

  if (input.includeMonthlyList) {
    const targetYear = Number(targetDateStr.split("-")[0]);
    result.monthlyList = astrolabe.monthlyList(targetYear).map((m) => {
      const op = astrolabe.palace(m.index);
      return {
        month: m.month,
        isLeapMonth: m.isLeapMonth,
        part: m.part,
        dayRange: m.dayRange,
        stemBranch: `${m.heavenlyStem}${m.earthlyBranch}`,
        originPalace: op ? op.name : "",
        mutagens: MUTAGEN_LABELS.map((lb, i) => `${lb}:${m.mutagen[i] || ""}`),
      };
    });
  }

  return result;
}

/**
 * 3. 宫位深度分析：三方四正、夹宫、空宫借星、本宫飞星四化与他宫飞入四化
 */
function analyzePalace(input) {
  const ctx = resolveAstrolabeContext(input);
  const { astrolabe, chartId, config } = ctx;

  const scope = input.scope || "origin";
  if (!["origin", "decadal", "yearly", "monthly", "daily", "hourly"].includes(scope)) {
    throw new Error(`无效的 scope: "${scope}"`);
  }

  let targetPalace;
  let horoscopeCtx = null;

  if (scope !== "origin") {
    const targetDateStr = input.targetDate
      ? normalizeDateStr(input.targetDate, "targetDate")
      : (() => {
          const now = new Date();
          return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
        })();
    const targetTimeIndex =
      input.targetTime !== undefined || input.targetTimeIndex !== undefined
        ? parseTimeInput(input.targetTime, input.targetTimeIndex)
        : undefined;
    horoscopeCtx = astrolabe.horoscope(targetDateStr, targetTimeIndex);

    const normalizedName = normalizePalaceQuery(input.palaceName || "命宫");
    if (typeof normalizedName !== "string") {
      throw new Error("查询运限宫位时请传入宫位名称（如 命宫、夫妻、财帛、官禄）");
    }
    targetPalace = horoscopeCtx.palace(normalizedName, scope);
    if (!targetPalace) {
      throw new Error(`在 ${scope} 运限中未找到宫位: "${input.palaceName}"`);
    }
  } else if (input.starName) {
    const starObj = astrolabe.star(input.starName.trim());
    targetPalace = starObj ? starObj.palace() : null;
    if (!targetPalace) {
      throw new Error(`未在星盘中找到星曜: "${input.starName}"`);
    }
  } else {
    const query = normalizePalaceQuery(input.palaceName !== undefined ? input.palaceName : "命宫");
    targetPalace = astrolabe.palace(query);
    if (!targetPalace) {
      throw new Error(`未找到宫位: "${input.palaceName}"`);
    }
  }

  // 确保 targetPalace 绑定了 astrolabe
  const boundTarget = astrolabe.palace(targetPalace.index);
  const surrounded = astrolabe.surroundedPalaces(boundTarget.index);
  const flanking = astrolabe.flankingPalaces(boundTarget.index);

  const targetData = serializePalace(astrolabe, boundTarget.index, config);
  const oppositeData = serializePalace(astrolabe, surrounded.opposite.index, config);
  const wealthData = serializePalace(astrolabe, surrounded.wealth.index, config);
  const careerData = serializePalace(astrolabe, surrounded.career.index, config);
  const prevData = serializePalace(astrolabe, flanking.previous.index, config);
  const nextData = serializePalace(astrolabe, flanking.next.index, config);

  // 空宫借对宫主星提示
  const borrowedOppositeMajorStars = targetData.isEmpty ? oppositeData.majorStars : [];

  // 三方四正汇总星曜与生年四化
  const fourPalaces = [targetData, oppositeData, wealthData, careerData];
  const surroundedSummary = {
    majorStars: fourPalaces.flatMap((p) =>
      p.majorStars.map((s) => ({ ...s, palace: p.name, stemBranch: p.stemBranch })),
    ),
    minorStars: fourPalaces.flatMap((p) =>
      p.minorStars.map((s) => ({ ...s, palace: p.name, stemBranch: p.stemBranch })),
    ),
    birthMutagens: fourPalaces.flatMap((p) =>
      [...p.majorStars, ...p.minorStars]
        .filter((s) => s.mutagen)
        .map((s) => ({
          mutagen: s.mutagen,
          star: s.name,
          palace: p.name,
          stemBranch: p.stemBranch,
        })),
    ),
  };

  // 本宫宫干飞星四化
  const flyingMutagens = computeFlyingMutagens(boundTarget, astrolabe, config);

  // 他宫宫干飞入本宫的四化
  const incomingMutagens = [];
  for (let i = 0; i < 12; i++) {
    if (i === boundTarget.index) continue;
    const otherPalace = astrolabe.palace(i);
    const otherFlying = computeFlyingMutagens(otherPalace, astrolabe, config);
    for (const item of otherFlying) {
      if (item.targetIndex === boundTarget.index) {
        incomingMutagens.push({
          fromPalace: otherPalace.name,
          fromStemBranch: `${otherPalace.heavenlyStem}${otherPalace.earthlyBranch}`,
          mutagen: item.mutagen,
          star: item.star,
          isFromOpposite: i === (boundTarget.index + 6) % 12,
        });
      }
    }
  }

  return {
    chartId,
    scope,
    ...(horoscopeCtx ? { targetSolarDate: horoscopeCtx.solarDate } : {}),
    ...(input.starName ? { queriedStar: input.starName } : {}),
    targetPalace: targetData,
    borrowedOppositeMajorStars,
    surroundedPalaces: {
      target: targetData,
      opposite: oppositeData,
      wealth: wealthData,
      career: careerData,
    },
    surroundedSummary,
    flankingPalaces: {
      previous: prevData,
      next: nextData,
    },
    flyingMutagens,
    incomingMutagens,
  };
}

/**
 * 4. 双盘合盘对照（精准叠宫与互飞四化，无假打分）
 */
function compareCharts(input) {
  if (!input || !input.personA || !input.personB) {
    throw new Error("必须同时提供 personA 和 personB 的出生信息");
  }

  const sharedConfig = input.config;
  const ctxA = resolveAstrolabeContext({
    ...input.personA,
    config: input.personA.config || sharedConfig,
  });
  const ctxB = resolveAstrolabeContext({
    ...input.personB,
    config: input.personB.config || sharedConfig,
  });

  const astroA = ctxA.astrolabe;
  const astroB = ctxB.astrolabe;
  const nameA = ctxA.name || "甲方";
  const nameB = ctxB.name || "乙方";

  // 同地支十二宫叠宫对照
  const palaceOverlays = [];
  for (let i = 0; i < 12; i++) {
    const pA = astroA.palace(i);
    const pB = astroB.palace(i);
    palaceOverlays.push({
      index: i,
      earthlyBranch: pA.earthlyBranch,
      personA: {
        palace: pA.name,
        stemBranch: `${pA.heavenlyStem}${pA.earthlyBranch}`,
        isBodyPalace: pA.isBodyPalace,
        majorStars: pA.majorStars.map(formatStar),
        minorStars: pA.minorStars.map(formatStar),
      },
      personB: {
        palace: pB.name,
        stemBranch: `${pB.heavenlyStem}${pB.earthlyBranch}`,
        isBodyPalace: pB.isBodyPalace,
        majorStars: pB.majorStars.map(formatStar),
        minorStars: pB.minorStars.map(formatStar),
      },
    });
  }

  // 关键宫位互落关系
  const keyPalaceNames = ["命宫", "夫妻", "财帛", "官禄", "福德", "子女"];
  const keyRelations = {
    aPalacesInB: {},
    bPalacesInA: {},
  };
  for (const pName of keyPalaceNames) {
    const pA = astroA.palace(pName);
    const counterpartB = astroB.palace(pA.index);
    keyRelations.aPalacesInB[pName] = {
      branch: pA.earthlyBranch,
      landsInB: counterpartB.name,
      bMajorStars: counterpartB.majorStars.map((s) => s.name),
    };

    const pB = astroB.palace(pName);
    const counterpartA = astroA.palace(pB.index);
    keyRelations.bPalacesInA[pName] = {
      branch: pB.earthlyBranch,
      landsInA: counterpartA.name,
      aMajorStars: counterpartA.majorStars.map((s) => s.name),
    };
  }

  // 核心宫位宫干互飞四化
  const flyPalaces = ["命宫", "夫妻", "财帛", "官禄", "福德"];
  const aToBFlying = flyPalaces.map((pName) => {
    const src = astroA.palace(pName);
    return {
      sourcePalace: src.name,
      sourceStemBranch: `${src.heavenlyStem}${src.earthlyBranch}`,
      fliesIntoB: computeFlyingMutagens(src, astroB, ctxA.config),
    };
  });

  const bToAFlying = flyPalaces.map((pName) => {
    const src = astroB.palace(pName);
    return {
      sourcePalace: src.name,
      sourceStemBranch: `${src.heavenlyStem}${src.earthlyBranch}`,
      fliesIntoA: computeFlyingMutagens(src, astroA, ctxB.config),
    };
  });

  const buildBrief = (ctx) => {
    const a = ctx.astrolabe;
    const soul = a.palace("命宫");
    const body = a.palaces.find((p) => p.isBodyPalace);
    return {
      chartId: ctx.chartId,
      name: ctx.name || "未命名",
      gender: a.gender,
      solarDate: a.solarDate,
      lunarDate: a.lunarDate,
      fourPillars: a.chineseDate,
      fiveElementsClass: a.fiveElementsClass,
      soulPalace: `${soul.heavenlyStem}${soul.earthlyBranch}（主星：${soul.majorStars.map((s) => s.name).join("、") || "空宫"}）`,
      bodyPalace: body ? `${body.heavenlyStem}${body.earthlyBranch}（${body.name}）` : "",
      birthMutagens: extractBirthMutagens(a),
    };
  };

  return {
    personA: { label: nameA, ...buildBrief(ctxA) },
    personB: { label: nameB, ...buildBrief(ctxB) },
    keyRelations,
    palaceOverlays,
    aToBFlying,
    bToAFlying,
  };
}

module.exports = {
  MUTAGEN_LABELS,
  SHICHEN_LIST,
  EARTHLY_BRANCHES_FROM_YIN,
  normalizeDateStr,
  parseTimeInput,
  normalizeGender,
  normalizePalaceQuery,
  normalizeConfig,
  getStemMutagenStars,
  resolveAstrolabeContext,
  generateChart,
  getHoroscope,
  analyzePalace,
  compareCharts,
};

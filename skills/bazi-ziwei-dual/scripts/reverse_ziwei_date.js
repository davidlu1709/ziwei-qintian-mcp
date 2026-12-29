#!/usr/bin/env node
'use strict';

/**
 * 紫微斗数命盘反推农历出生年月日时工具（零心算）
 * 配套技能：bazi-ziwei-dual
 *
 * 规则来源：
 *   1. Obsidian laiziwb/五行局与紫微星落宫_笔记图片转表格.md
 *      - 表1：五行局速查（生年干 × 本命宫）
 *      - 表2：紫微表（五行局 × 农历生日 → 紫微星落宫）
 *      - 文昌文曲（时系星）：子时戌上起文昌，逆到生时；辰上起文曲，顺到生时
 *      - 左辅右弼（月系星）：正月起于辰顺逢生月左辅；正月戌宫寻逆至生月右弼
 *   2. 钦天四化标准十天干四化曜表（qintian-sihua/references/ten-gans-four-transform.md）
 *   3. 六十甲子定出生年：以当下年度干支（如 2026 = 丙午）往前推 100 年（默认 1926–2026）
 *   4. 可选交叉校验：命宫/身宫与(生月,生时)联动校验、大限顺逆与性别/年干阴阳校验、
 *      lunar-javascript 校验农历大小月（排除不存在的三十日）并换算阳历参考日期
 *
 * 用法示例：
 *   # 从生年四化 + 关键宫位反推（仅知天干）
 *   node reverse_ziwei_date.js --sihua 禄:廉贞,权:破军,科:武曲,忌:太阳 \
 *     --ming 亥 --ziwei 申 --zuofu 辰 --youbi 戌 --wenchang 寅 --wenqu 子 --ref-year 2026
 *
 *   # 已知完整年干支 + 命身宫 + 紫微 + 文昌文曲 + 左辅右弼
 *   node reverse_ziwei_date.js --year-gz 癸卯 --ming 酉 --shen 卯 --bureau 水二局 \
 *     --ziwei 丑 --zuofu 辰 --wenchang 丑 --gender 男 --ref-year 2026
 *
 *   # 已知大限顺逆（顺/逆）+ 性别，可额外校验年干阴阳
 *   node reverse_ziwei_date.js --sihua 禄:太阳,权:武曲,科:太阴,忌:天同 \
 *     --ming 寅 --ziwei 未 --wenqu 申 --zuofu 申 --gender 男 --decadal-dir 顺 --json
 */

const path = require('path');

// 可选加载 lunar-javascript（仅用于校验农历大小月与换算阳历，缺失时仍可纯数学运行）
let Lunar = null;
let LunarMonth = null;
for (const mod of [
  'lunar-javascript',
  path.resolve(__dirname, '../../../node_modules/lunar-javascript'),
  path.resolve(__dirname, '../../node_modules/lunar-javascript'),
  '/Users/davidlu/Desktop/ziwei/node_modules/lunar-javascript',
]) {
  try {
    const loaded = require(mod);
    Lunar = loaded.Lunar;
    LunarMonth = loaded.LunarMonth;
    break;
  } catch (_) {
    // try next
  }
}

// ===== 基础常量 =====
const GANS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const ZHIS = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const HOUR_NAMES = ['子时', '丑时', '寅时', '卯时', '辰时', '巳时', '午时', '未时', '申时', '酉时', '戌时', '亥时'];
const HOUR_RANGES = [
  '23:00-01:00(早/晚子)', '01:00-03:00', '03:00-05:00', '05:00-07:00',
  '07:00-09:00', '09:00-11:00', '11:00-13:00', '13:00-15:00',
  '15:00-17:00', '17:00-19:00', '19:00-21:00', '21:00-23:00',
];
const MONTH_NAMES = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '腊月'];

// 钦天四化（飞星派）标准十天干四化曜表：禄、权、科、忌
const SIHUA_TABLE = {
  甲: ['廉贞', '破军', '武曲', '太阳'],
  乙: ['天机', '天梁', '紫微', '太阴'],
  丙: ['天同', '天机', '文昌', '廉贞'],
  丁: ['太阴', '天同', '天机', '巨门'],
  戊: ['贪狼', '太阴', '右弼', '天机'],
  己: ['武曲', '贪狼', '天梁', '文曲'],
  庚: ['太阳', '武曲', '太阴', '天同'],
  辛: ['巨门', '太阳', '文曲', '文昌'],
  壬: ['天梁', '紫微', '左辅', '武曲'],
  癸: ['破军', '巨门', '太阴', '贪狼'],
};

// 表 1：五行局速查（生年干组 × 本命宫地支对）
// 组索引：Math.floor(branchIdx / 2) => 0:子丑, 1:寅卯, 2:辰巳, 3:午未, 4:申酉, 5:戌亥
const BUREAU_TABLE = {
  甲: ['水二局', '火六局', '木三局', '土五局', '金四局', '火六局'],
  己: ['水二局', '火六局', '木三局', '土五局', '金四局', '火六局'],
  乙: ['火六局', '土五局', '金四局', '木三局', '水二局', '土五局'],
  庚: ['火六局', '土五局', '金四局', '木三局', '水二局', '土五局'],
  丙: ['土五局', '木三局', '水二局', '金四局', '火六局', '木三局'],
  辛: ['土五局', '木三局', '水二局', '金四局', '火六局', '木三局'],
  丁: ['木三局', '金四局', '火六局', '水二局', '土五局', '金四局'],
  壬: ['木三局', '金四局', '火六局', '水二局', '土五局', '金四局'],
  戊: ['金四局', '水二局', '土五局', '火六局', '木三局', '水二局'],
  癸: ['金四局', '水二局', '土五局', '火六局', '木三局', '水二局'],
};

// 表 2：紫微星落宫表（五行局 × 初一~三十）— 与 Obsidian laiziwb 笔记逐格一致
const ZIWEI_TABLE = {
  水二局: [
    '丑', '寅', '寅', '卯', '卯', '辰', '辰', '巳', '巳', '午',
    '午', '未', '未', '申', '申', '酉', '酉', '戌', '戌', '亥',
    '亥', '子', '子', '丑', '丑', '寅', '寅', '卯', '卯', '辰',
  ],
  木三局: [
    '辰', '丑', '寅', '巳', '寅', '卯', '午', '卯', '辰', '未',
    '辰', '巳', '申', '巳', '午', '酉', '午', '未', '戌', '未',
    '申', '亥', '申', '酉', '子', '酉', '戌', '丑', '戌', '亥',
  ],
  金四局: [
    '亥', '辰', '丑', '寅', '子', '巳', '寅', '卯', '丑', '午',
    '卯', '辰', '寅', '未', '辰', '巳', '卯', '申', '巳', '午',
    '辰', '酉', '午', '未', '巳', '戌', '未', '申', '午', '亥',
  ],
  土五局: [
    '午', '亥', '辰', '丑', '寅', '未', '子', '巳', '寅', '卯',
    '申', '丑', '午', '卯', '辰', '酉', '寅', '未', '辰', '巳',
    '戌', '卯', '申', '巳', '午', '亥', '辰', '酉', '午', '未',
  ],
  火六局: [
    '酉', '午', '亥', '辰', '丑', '寅', '戌', '未', '子', '巳',
    '寅', '卯', '亥', '申', '丑', '午', '卯', '辰', '子', '酉',
    '寅', '未', '辰', '巳', '丑', '戌', '卯', '申', '巳', '午',
  ],
};

// ===== 辅助函数 =====
function mod12(n) {
  return ((n % 12) + 12) % 12;
}

function yearToGanZhi(year) {
  // 公元 4 年为甲子年
  const offset = (((year - 4) % 60) + 60) % 60;
  return {
    gan: GANS[offset % 10],
    zhi: ZHIS[offset % 12],
    gz: GANS[offset % 10] + ZHIS[offset % 12],
    ganIdx: offset % 10,
    zhiIdx: offset % 12,
  };
}

function normalizeBranch(input) {
  if (!input) return null;
  const s = String(input).trim();
  for (const z of ZHIS) {
    if (s.includes(z)) return z;
  }
  return null;
}

function normalizeBureau(input) {
  if (!input) return null;
  const s = String(input).trim();
  if (s.includes('二') || s.includes('2') || s.includes('水')) return '水二局';
  if (s.includes('三') || s.includes('3') || s.includes('木')) return '木三局';
  if (s.includes('四') || s.includes('4') || s.includes('金')) return '金四局';
  if (s.includes('五') || s.includes('5') || s.includes('土')) return '土五局';
  if (s.includes('六') || s.includes('6') || s.includes('火')) return '火六局';
  return null;
}

function normalizeStarName(raw) {
  if (!raw) return null;
  return String(raw).trim()
    .replace(/化[禄权科忌]$/, '')
    .replace(/[ABCD禄权科忌]$/i, '')
    .replace(/星$/, '')
    .trim();
}

function parseSihuaArg(raw) {
  // 支持 "禄:廉贞,权:破军,科:武曲,忌:太阳" 或 "廉贞,破军,武曲,太阳" 或 "A廉贞 B破军 C武曲 D太阳"
  const out = {};
  if (!raw) return out;
  const s = String(raw).trim();
  if (s.includes(':') || s.includes('：')) {
    const parts = s.split(/[,，;\s]+/).filter(Boolean);
    for (const part of parts) {
      const m = part.match(/^([禄权科忌ABCDabcd])[:：](.+)$/);
      if (!m) continue;
      const keyMap = { A: '禄', B: '权', C: '科', D: '忌', 禄: '禄', 权: '权', 科: '科', 忌: '忌' };
      const k = keyMap[m[1].toUpperCase()] || m[1];
      out[k] = normalizeStarName(m[2]);
    }
    return out;
  }
  const parts = s.split(/[,，、;\s]+/).filter(Boolean);
  if (parts.length === 4) {
    out['禄'] = normalizeStarName(parts[0]);
    out['权'] = normalizeStarName(parts[1]);
    out['科'] = normalizeStarName(parts[2]);
    out['忌'] = normalizeStarName(parts[3]);
  }
  return out;
}

function parseArgs(argv) {
  const args = {
    refYear: new Date().getFullYear(),
    lookback: 100,
    json: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case '--sihua': args.sihua = next(); break;
      case '--lu': args.lu = next(); break;
      case '--quan': args.quan = next(); break;
      case '--ke': args.ke = next(); break;
      case '--ji': args.ji = next(); break;
      case '--year-gan': args.yearGan = next(); break;
      case '--year-zhi': args.yearZhi = next(); break;
      case '--year-gz': args.yearGz = next(); break;
      case '--ming': args.ming = next(); break;
      case '--shen': args.shen = next(); break;
      case '--bureau': args.bureau = next(); break;
      case '--ziwei': args.ziwei = next(); break;
      case '--zuofu': args.zuofu = next(); break;
      case '--youbi': args.youbi = next(); break;
      case '--wenchang': args.wenchang = next(); break;
      case '--wenqu': args.wenqu = next(); break;
      case '--gender': args.gender = next(); break;
      case '--decadal-dir': args.decadalDir = next(); break;
      case '--ref-year': args.refYear = Number(next()); break;
      case '--lookback': args.lookback = Number(next()); break;
      case '--json': args.json = true; break;
      case '--help':
      case '-h':
        args.help = true;
        break;
      default:
        break;
    }
  }
  return args;
}

function reverseZiweiDate(input = {}) {
  const warnings = [];
  const deductions = [];

  const refYear = Number(input.refYear) || new Date().getFullYear();
  const lookback = Number(input.lookback) || 100;
  const startYear = refYear - lookback;
  const refGZ = yearToGanZhi(refYear);

  // 1. 解析生年四化 → 候选生年干
  const sihuaMap = parseSihuaArg(input.sihua);
  if (input.lu) sihuaMap['禄'] = normalizeStarName(input.lu);
  if (input.quan) sihuaMap['权'] = normalizeStarName(input.quan);
  if (input.ke) sihuaMap['科'] = normalizeStarName(input.ke);
  if (input.ji) sihuaMap['忌'] = normalizeStarName(input.ji);

  let explicitGan = input.yearGan ? String(input.yearGan).trim() : null;
  let explicitZhi = input.yearZhi ? String(input.yearZhi).trim() : null;
  if (input.yearGz) {
    const gz = String(input.yearGz).trim();
    if (gz.length >= 2) {
      if (GANS.includes(gz[0])) explicitGan = gz[0];
      if (ZHIS.includes(gz[1])) explicitZhi = gz[1];
    }
  }

  let candidateGans = [...GANS];
  const hasSihua = Object.keys(sihuaMap).length > 0;
  if (hasSihua) {
    const sihuaIndex = { 禄: 0, 权: 1, 科: 2, 忌: 3 };
    const sihuaMatched = GANS.filter((gan) => {
      const row = SIHUA_TABLE[gan];
      return Object.entries(sihuaMap).every(([k, star]) => row[sihuaIndex[k]] === star);
    });
    if (sihuaMatched.length === 0) {
      warnings.push(
        `生年四化 (${JSON.stringify(sihuaMap)}) 未命中钦天四化标准十天干表，请核对识图或流派差异（如三合派庚/壬/丙等）。`,
      );
    } else {
      candidateGans = sihuaMatched;
      deductions.push(`生年四化 → 生年天干候选: ${sihuaMatched.join('、')}`);
    }
  }

  if (explicitGan && GANS.includes(explicitGan)) {
    const intersected = candidateGans.filter((g) => g === explicitGan);
    if (intersected.length === 0) {
      warnings.push(`指定生年干「${explicitGan}」与生年四化反推结果（${candidateGans.join('、')}）冲突，已保留四化与指定干差异提示。`);
    } else {
      candidateGans = intersected;
      deductions.push(`指定生年干 → 锁定天干: ${explicitGan}`);
    }
  }

  // 可选：性别 + 大限顺逆 过滤年干阴阳（阳男阴女顺，阴男阳女逆）
  const gender = input.gender ? String(input.gender).trim() : null;
  const decadalDir = input.decadalDir ? String(input.decadalDir).trim() : null;
  if (gender && decadalDir) {
    const isMale = gender === '男' || gender.toLowerCase() === 'male';
    const isForward = decadalDir.includes('顺');
    const needYang = isMale === isForward; // 阳男顺、阴男逆、阳女逆、阴女顺
    const parityFiltered = candidateGans.filter((g) => (GANS.indexOf(g) % 2 === 0) === needYang);
    if (parityFiltered.length > 0) {
      candidateGans = parityFiltered;
      deductions.push(`性别(${isMale ? '男' : '女'}) + 大限(${isForward ? '顺' : '逆'}) → 年干须为${needYang ? '阳' : '阴'}干`);
    } else {
      warnings.push(`性别与大限顺逆要求年干为${needYang ? '阳' : '阴'}干，但当前候选天干（${candidateGans.join('、')}）不满足。`);
    }
  }

  // 2. 六十甲子反推候选出生年 [refYear - lookback, refYear]
  const candidateYears = [];
  for (let y = startYear; y <= refYear; y++) {
    const gz = yearToGanZhi(y);
    if (!candidateGans.includes(gz.gan)) continue;
    if (explicitZhi && ZHIS.includes(explicitZhi) && gz.zhi !== explicitZhi) continue;
    candidateYears.push({
      year: y,
      ganZhi: gz.gz,
      gan: gz.gan,
      zhi: gz.zhi,
      approxAge: refYear - y,
    });
  }
  deductions.push(
    `六十甲子基准：${refYear}年（${refGZ.gz}年）往前推 ${lookback} 年（${startYear}–${refYear}），命中 ${candidateYears.length} 个候选年份`,
  );

  // 3. 时系星反推生时（文昌、文曲）
  const wenchang = normalizeBranch(input.wenchang);
  const wenqu = normalizeBranch(input.wenqu);
  let hoursFromStars = null;

  if (wenchang) {
    const h = mod12(ZHIS.indexOf('戌') - ZHIS.indexOf(wenchang));
    hoursFromStars = [h];
    deductions.push(`文昌在${wenchang}（子时戌上逆行）→ ${HOUR_NAMES[h]} ${HOUR_RANGES[h]}`);
  }
  if (wenqu) {
    const h = mod12(ZHIS.indexOf(wenqu) - ZHIS.indexOf('辰'));
    deductions.push(`文曲在${wenqu}（辰上起子顺行）→ ${HOUR_NAMES[h]} ${HOUR_RANGES[h]}`);
    if (hoursFromStars === null) {
      hoursFromStars = [h];
    } else if (!hoursFromStars.includes(h)) {
      warnings.push(
        `文昌在${wenchang}(→${HOUR_NAMES[hoursFromStars[0]]}) 与 文曲在${wenqu}(→${HOUR_NAMES[h]}) 不一致，请核对命盘图片！`,
      );
      hoursFromStars = Array.from(new Set([...hoursFromStars, h]));
    }
  }

  // 4. 月系星反推生月（左辅、右弼）
  const zuofu = normalizeBranch(input.zuofu);
  const youbi = normalizeBranch(input.youbi);
  let monthsFromStars = null;

  if (zuofu) {
    const m = mod12(ZHIS.indexOf(zuofu) - ZHIS.indexOf('辰')) + 1;
    monthsFromStars = [m];
    deductions.push(`左辅在${zuofu}（正月起辰顺行）→ 农历${MONTH_NAMES[m - 1]}(${m}月)`);
  }
  if (youbi) {
    const m = mod12(ZHIS.indexOf('戌') - ZHIS.indexOf(youbi)) + 1;
    deductions.push(`右弼在${youbi}（正月起戌逆行）→ 农历${MONTH_NAMES[m - 1]}(${m}月)`);
    if (monthsFromStars === null) {
      monthsFromStars = [m];
    } else if (!monthsFromStars.includes(m)) {
      warnings.push(
        `左辅在${zuofu}(→农历${monthsFromStars[0]}月) 与 右弼在${youbi}(→农历${m}月) 不一致，请核对命盘图片！`,
      );
      monthsFromStars = Array.from(new Set([...monthsFromStars, m]));
    }
  }

  // 5. 命宫 / 身宫交叉校验（标准：命 = 寅+(月-1)-时；身 = 寅+(月-1)+时）
  const ming = normalizeBranch(input.ming);
  const shen = normalizeBranch(input.shen);
  const yinIdx = ZHIS.indexOf('寅');

  let candidateMonthHours = [];
  const monthPool = monthsFromStars || [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const hourPool = hoursFromStars || [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  for (const m of monthPool) {
    for (const h of hourPool) {
      const calcMing = ZHIS[mod12(yinIdx + (m - 1) - h)];
      const calcShen = ZHIS[mod12(yinIdx + (m - 1) + h)];
      if (ming && calcMing !== ming) continue;
      if (shen && calcShen !== shen) continue;
      candidateMonthHours.push({
        month: m,
        monthName: MONTH_NAMES[m - 1],
        hourIdx: h,
        hourName: HOUR_NAMES[h],
        hourRange: HOUR_RANGES[h],
        ming: calcMing,
        shen: calcShen,
      });
    }
  }

  if (candidateMonthHours.length === 0 && (ming || shen)) {
    warnings.push(
      `命宫(${ming || '未提供'})/身宫(${shen || '未提供'}) 与左辅右弼/文昌文曲反推的月时无法同时匹配，请检查是否有闰月修正或识图错误（如错看宫位地支）。`,
    );
    // 退回分别给出星曜推导结果，方便排查
    for (const m of monthPool) {
      for (const h of hourPool) {
        candidateMonthHours.push({
          month: m,
          monthName: MONTH_NAMES[m - 1],
          hourIdx: h,
          hourName: HOUR_NAMES[h],
          hourRange: HOUR_RANGES[h],
          ming: ZHIS[mod12(yinIdx + (m - 1) - h)],
          shen: ZHIS[mod12(yinIdx + (m - 1) + h)],
          mismatchWithMingShen: true,
        });
      }
    }
  } else if (ming || shen) {
    deductions.push(
      `命宫(${ming || '未填'})/身宫(${shen || '未填'}) 交叉校验通过，收敛至 ${candidateMonthHours.length} 组(生月,生时)`,
    );
  }

  // 6. 五行局判定（表 1：生年干 × 本命宫）
  const explicitBureau = normalizeBureau(input.bureau);
  if (explicitBureau && ming) {
    const pairIdx = Math.floor(ZHIS.indexOf(ming) / 2);
    const bureauMatchedGans = candidateGans.filter((gan) => BUREAU_TABLE[gan][pairIdx] === explicitBureau);
    if (bureauMatchedGans.length > 0 && bureauMatchedGans.length < candidateGans.length) {
      candidateGans = bureauMatchedGans;
      // 同步收敛候选年份
      for (let i = candidateYears.length - 1; i >= 0; i--) {
        if (!candidateGans.includes(candidateYears[i].gan)) candidateYears.splice(i, 1);
      }
      deductions.push(`表1逆查（命宫${ming} + ${explicitBureau}）→ 收敛生年干：${candidateGans.join('、')}`);
    } else if (bureauMatchedGans.length === 0) {
      warnings.push(
        `表1校验：当前候选年干（${candidateGans.join('、')}）+ 命宫「${ming}」均无法得到 ${explicitBureau}，请核对识图！`,
      );
    }
  }
  const bureauByGan = {};
  for (const gan of candidateGans) {
    if (ming) {
      const pairIdx = Math.floor(ZHIS.indexOf(ming) / 2);
      bureauByGan[gan] = BUREAU_TABLE[gan][pairIdx];
    } else if (explicitBureau) {
      bureauByGan[gan] = explicitBureau;
    }
  }

  // 7. 紫微星落宫 + 五行局反推农历生日（表 2）
  const ziwei = normalizeBranch(input.ziwei);
  const daysByGan = {};
  if (ziwei) {
    for (const gan of candidateGans) {
      const bureau = explicitBureau || bureauByGan[gan];
      if (!bureau) continue;
      const row = ZIWEI_TABLE[bureau];
      const days = [];
      row.forEach((branch, idx) => {
        if (branch === ziwei) days.push(idx + 1);
      });
      daysByGan[gan] = { bureau, days };
      deductions.push(
        `年干「${gan}」→ ${bureau}，紫微在${ziwei} → 候选农历生日：${days.map((d) => `${d}日`).join('、')}`,
      );
    }
  } else {
    warnings.push('未提供紫微星落宫（--ziwei），无法反推具体农历生日（初一~三十）。');
  }

  // 8. 组装完整候选组合，并用 lunar-javascript 校验大小月 + 给出阳历参考日期
  const validCombinations = [];
  const filteredOutDays = [];
  const MAX_DETAILED = 120;

  for (const yObj of candidateYears) {
    const dayEntry = daysByGan[yObj.gan];
    const days = dayEntry ? dayEntry.days : [null];
    const bureau = dayEntry ? dayEntry.bureau : bureauByGan[yObj.gan] || explicitBureau || null;

    for (const mh of candidateMonthHours) {
      for (const day of days) {
        let solarDate = null;
        let lunarDayValid = true;

        if (Lunar && LunarMonth && day !== null) {
          try {
            const lm = LunarMonth.fromYm(yObj.year, mh.month);
            const dayCount = lm.getDayCount();
            if (day > dayCount) {
              lunarDayValid = false;
              filteredOutDays.push(`${yObj.year}(${yObj.ganZhi})农历${mh.month}月仅${dayCount}天，排除${day}日`);
            } else {
              const lunarObj = Lunar.fromYmd(yObj.year, mh.month, day);
              solarDate = lunarObj.getSolar().toYmd();
            }
          } catch (_) {
            // ignore validation errors
          }
        }

        if (!lunarDayValid) continue;
        if (validCombinations.length < MAX_DETAILED) {
          validCombinations.push({
            year: yObj.year,
            ganZhi: yObj.ganZhi,
            approxAge: yObj.approxAge,
            bureau,
            lunarMonth: mh.month,
            lunarMonthName: mh.monthName,
            lunarDay: day,
            lunarDateText: day !== null
              ? `${yObj.year}(${yObj.ganZhi})年 ${mh.monthName}${day}日 ${mh.hourName}`
              : `${yObj.year}(${yObj.ganZhi})年 ${mh.monthName} (日待定) ${mh.hourName}`,
            hourIdx: mh.hourIdx,
            hourName: mh.hourName,
            hourRange: mh.hourRange,
            solarDateRef: solarDate,
            ming: mh.ming,
            shen: mh.shen,
            mismatchWithMingShen: Boolean(mh.mismatchWithMingShen),
          });
        }
      }
    }
  }

  return {
    referenceYear: refYear,
    referenceGanZhi: refGZ.gz,
    searchWindow: `${startYear}–${refYear}（往前推${lookback}年）`,
    inputs: {
      sihua: hasSihua ? sihuaMap : null,
      explicitGan,
      explicitZhi,
      ming,
      shen,
      bureau: explicitBureau,
      ziwei,
      zuofu,
      youbi,
      wenchang,
      wenqu,
      gender,
      decadalDir,
    },
    candidateGans,
    candidateYears,
    candidateMonthHours,
    daysByGan,
    lunarCalendarValidated: Boolean(Lunar && LunarMonth),
    totalCombinations: validCombinations.length,
    truncatedAt: validCombinations.length >= MAX_DETAILED ? MAX_DETAILED : null,
    filteredOutInvalidLunarDays: filteredOutDays.slice(0, 20),
    combinations: validCombinations,
    deductions,
    warnings,
  };
}

function formatMarkdown(res) {
  const lines = [];
  lines.push(`## 紫微命盘反推农历出生日期`);
  lines.push(`- **基准年份**：${res.referenceYear}年（${res.referenceGanZhi}年），检索窗口：**${res.searchWindow}**`);
  lines.push(`- **候选年干**：${res.candidateGans.join('、') || '无'}`);
  lines.push(
    `- **候选年份（${res.candidateYears.length}个）**：${res.candidateYears.map((y) => `${y.year}(${y.ganZhi}，约${y.approxAge}岁)`).join('、') || '无'}`,
  );
  lines.push('');

  lines.push('### 推导链');
  for (const d of res.deductions) {
    lines.push(`- ${d}`);
  }
  lines.push('');

  if (res.warnings.length > 0) {
    lines.push('### 校验提示 / 需复核项');
    for (const w of res.warnings) {
      lines.push(`- ⚠️ ${w}`);
    }
    lines.push('');
  }

  lines.push(`### 候选农历生辰（共 ${res.totalCombinations}${res.truncatedAt ? '+' : ''} 组${res.lunarCalendarValidated ? '，已校验农历大小月并附阳历参考' : ''}）`);
  lines.push('| 农历生辰 | 五行局 | 时辰区间 | 对应阳历参考 | 命/身宫 |');
  lines.push('|---|---|---|---|---|');
  for (const c of res.combinations) {
    lines.push(
      `| ${c.lunarDateText} | ${c.bureau || '-'} | ${c.hourRange} | ${c.solarDateRef || '-'} | ${c.ming}/${c.shen} |`,
    );
  }

  if (res.filteredOutInvalidLunarDays.length > 0) {
    lines.push('');
    lines.push(`> 已自动排除不存在的农历小月三十日：${res.filteredOutInvalidLunarDays.join('；')}`);
  }

  return lines.join('\n');
}

if (require.main === module) {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(
      '用法: node reverse_ziwei_date.js [--sihua 禄:X,权:Y,科:Z,忌:W] [--year-gz 丙午] ' +
        '[--ming 地支] [--shen 地支] [--bureau 水二局] [--ziwei 地支] ' +
        '[--zuofu 地支] [--youbi 地支] [--wenchang 地支] [--wenqu 地支] ' +
        '[--gender 男|女] [--decadal-dir 顺|逆] [--ref-year 2026] [--lookback 100] [--json]',
    );
    process.exit(0);
  }
  const result = reverseZiweiDate(args);
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatMarkdown(result));
  }
}

module.exports = {
  reverseZiweiDate,
  yearToGanZhi,
  SIHUA_TABLE,
  BUREAU_TABLE,
  ZIWEI_TABLE,
};

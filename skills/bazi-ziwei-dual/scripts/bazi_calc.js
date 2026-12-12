#!/usr/bin/env node
'use strict';

/**
 * 精准八字排盘与岁运刑冲合化扫描工具（基于 lunar-javascript）
 * 配套技能：bazi-ziwei-dual（八字 × 钦天四化紫微斗数双轨互证解盘器）
 *
 * 用法示例：
 *   node bazi_calc.js --date 1963-02-17 --time 18:23 --gender 男
 *   node bazi_calc.js --date 1963-02-17 --time 18:23 --gender 男 --target 2026-11-12 --years 2024,2026,2027,2028
 *   node bazi_calc.js --date 1963-02-17 --time 18:23 --gender 男 --verify
 *   node bazi_calc.js --date 1963-01-24 --time 18:23 --gender 男 --lunar --json
 */

const path = require('path');
const fs = require('fs');

function loadLunarJs() {
  const candidates = [
    'lunar-javascript',
    path.resolve(__dirname, '../../../node_modules/lunar-javascript'),
    path.resolve(__dirname, '../../node_modules/lunar-javascript'),
    '/Users/davidlu/Desktop/ziwei/node_modules/lunar-javascript',
  ];
  for (const mod of candidates) {
    try {
      return require(mod);
    } catch (_) {
      // try next candidate
    }
  }
  console.error(
    JSON.stringify({
      error: '无法加载 lunar-javascript，请在项目根目录安装或检查 node_modules 路径。',
    })
  );
  process.exit(1);
}

const { Solar, Lunar } = loadLunarJs();

// ===== 基础五行与干支常量 =====
const GAN_ELEMENT = {
  甲: '木', 乙: '木', 丙: '火', 丁: '火', 戊: '土',
  己: '土', 庚: '金', 辛: '金', 壬: '水', 癸: '水',
};
const GAN_YINYANG = {
  甲: '阳', 乙: '阴', 丙: '阳', 丁: '阴', 戊: '阳',
  己: '阴', 庚: '阳', 辛: '阴', 壬: '阳', 癸: '阴',
};
const ZHI_ELEMENT = {
  子: '水', 丑: '土', 寅: '木', 卯: '木', 辰: '土', 巳: '火',
  午: '火', 未: '土', 申: '金', 酉: '金', 戌: '土', 亥: '水',
};
const ZHI_ORDER = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const GAN_ORDER = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];

// 禄神与刃位
const LU_MAP = {
  甲: '寅', 乙: '卯', 丙: '巳', 丁: '午', 戊: '巳',
  己: '午', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子',
};
const YANG_REN_MAP = {
  甲: '卯', 乙: '寅', 丙: '午', 丁: '巳', 戊: '午',
  己: '巳', 庚: '酉', 辛: '申', 壬: '子', 癸: '亥',
};

// 四墓库标准五行（三合局定墓库）
const TOMB_ELEMENT = {
  辰: '水', // 申子辰合水
  未: '木', // 亥卯未合木
  戌: '火', // 寅午戌合火
  丑: '金', // 巳酉丑合金
};

// 十神计算
const SHENG = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
const KE = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' };

function getShiShen(dayGan, targetGan) {
  if (!dayGan || !targetGan) return '';
  const de = GAN_ELEMENT[dayGan];
  const te = GAN_ELEMENT[targetGan];
  const sameYY = GAN_YINYANG[dayGan] === GAN_YINYANG[targetGan];
  if (de === te) return sameYY ? '比肩' : '劫财';
  if (SHENG[de] === te) return sameYY ? '食神' : '伤官';
  if (KE[de] === te) return sameYY ? '偏财' : '正财';
  if (KE[te] === de) return sameYY ? '七杀' : '正官';
  if (SHENG[te] === de) return sameYY ? '偏印' : '正印';
  return '';
}

function getFourTombsForDayMaster(dayGan) {
  const de = GAN_ELEMENT[dayGan];
  const roleOfElement = (el) => {
    if (el === de) return '本命比劫库(日主自身之库)';
    if (KE[de] === el) return '财库';
    if (KE[el] === de) return '官杀库';
    if (SHENG[el] === de) return '印库';
    if (SHENG[de] === el) return '食伤库';
    return '';
  };
  const result = {};
  for (const [zhi, el] of Object.entries(TOMB_ELEMENT)) {
    result[zhi] = {
      branch: zhi,
      fiveElementTomb: `${el}库`,
      tenGodRole: roleOfElement(el),
      note:
        zhi === '丑' || zhi === '辰'
          ? '湿土（晦火生金/蓄水）'
          : '燥土（脆金助火/需防合木或合火）',
    };
  }
  if (de === '土') {
    result['辰'].extra = '土亦有水土同库于辰之说';
    result['戌'].extra = '土亦有火土同库于戌之说';
  }
  return result;
}

// 干支刑冲合害关系扫描
const GAN_HE = [
  ['甲', '己', '甲己合土'],
  ['乙', '庚', '乙庚合金'],
  ['丙', '辛', '丙辛合水(克合)'],
  ['丁', '壬', '丁壬合木'],
  ['戊', '癸', '戊癸合火'],
];
const ZHI_CHONG = [
  ['子', '午', '子午冲'],
  ['丑', '未', '丑未冲'],
  ['寅', '申', '寅申冲'],
  ['卯', '酉', '卯酉冲'],
  ['辰', '戌', '辰戌冲'],
  ['巳', '亥', '巳亥冲'],
];
const ZHI_LIUHE = [
  ['子', '丑', '子丑合土'],
  ['寅', '亥', '寅亥合木'],
  ['卯', '戌', '卯戌合火'],
  ['辰', '酉', '辰酉合金'],
  ['巳', '申', '巳申合水'],
  ['午', '未', '午未合火土'],
];
const ZHI_SANHE = [
  { group: ['申', '子', '辰'], name: '申子辰三合水局', halfName: '水局' },
  { group: ['亥', '卯', '未'], name: '亥卯未三合木局', halfName: '木局' },
  { group: ['寅', '午', '戌'], name: '寅午戌三合火局', halfName: '火局' },
  { group: ['巳', '酉', '丑'], name: '巳酉丑三合金局', halfName: '金局' },
];
const ZHI_SANHUI = [
  { group: ['寅', '卯', '辰'], name: '寅卯辰三会木局' },
  { group: ['巳', '午', '未'], name: '巳午未三会火局' },
  { group: ['申', '酉', '戌'], name: '申酉戌三会金局' },
  { group: ['亥', '子', '丑'], name: '亥子丑三会水局' },
];
const ZHI_HAI = [
  ['子', '未', '子未穿害'],
  ['丑', '午', '丑午穿害'],
  ['寅', '巳', '寅巳穿刑'],
  ['卯', '辰', '卯辰穿害'],
  ['申', '亥', '申亥穿害'],
  ['酉', '戌', '酉戌穿害'],
];

function analyzeInteractions(gans, zhis, dayGan) {
  const res = {
    ganHe: [],
    zhiChong: [],
    zhiLiuHe: [],
    zhiSanHe: [],
    zhiSanHui: [],
    zhiHai: [],
    specialFlags: [],
  };

  const ganSet = new Set(gans);
  const zhiSet = new Set(zhis);

  for (const [a, b, label] of GAN_HE) {
    if (ganSet.has(a) && ganSet.has(b)) {
      const involveDay = a === dayGan || b === dayGan;
      res.ganHe.push(involveDay ? `${label}（合日主）` : label);
    }
  }
  for (const [a, b, label] of ZHI_CHONG) {
    if (zhiSet.has(a) && zhiSet.has(b)) res.zhiChong.push(label);
  }
  for (const [a, b, label] of ZHI_LIUHE) {
    if (zhiSet.has(a) && zhiSet.has(b)) res.zhiLiuHe.push(label);
  }
  for (const [a, b, label] of ZHI_HAI) {
    if (zhiSet.has(a) && zhiSet.has(b)) res.zhiHai.push(label);
  }
  for (const item of ZHI_SANHE) {
    const matched = item.group.filter((z) => zhiSet.has(z));
    if (matched.length === 3) {
      res.zhiSanHe.push(item.name);
    } else if (matched.length === 2 && matched.includes(item.group[1])) {
      res.zhiSanHe.push(`${matched.join('')}半合${item.halfName}`);
    } else if (matched.length === 2 && matched.includes(item.group[0]) && matched.includes(item.group[2])) {
      res.zhiSanHe.push(`${matched.join('')}拱${item.halfName}`);
    }
  }
  for (const item of ZHI_SANHUI) {
    const matched = item.group.filter((z) => zhiSet.has(z));
    if (matched.length === 3) res.zhiSanHui.push(item.name);
  }

  // 检查官杀混杂
  const tenGods = gans.map((g) => getShiShen(dayGan, g));
  if (tenGods.includes('正官') && tenGods.includes('七杀')) {
    res.specialFlags.push('天干官杀混杂');
  }
  return res;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--lunar') {
      args.lunar = true;
    } else if (k === '--leap') {
      args.leap = true;
    } else if (k === '--json') {
      args.json = true;
    } else if (k === '--verify') {
      args.verify = true;
    } else if (k === '--sect1') {
      args.sect = 1; // 晚子时日柱算次日
    } else if (k.startsWith('--')) {
      args[k.slice(2)] = argv[++i];
    }
  }
  return args;
}

function parseTime(timeStr) {
  if (!timeStr) return { hour: 12, minute: 0 };
  const branchHours = {
    早子: 0, 子: 0, 丑: 2, 寅: 4, 卯: 6, 辰: 8, 巳: 10,
    午: 12, 未: 14, 申: 16, 酉: 18, 戌: 20, 亥: 22, 晚子: 23,
  };
  const clean = timeStr.replace(/时$/, '');
  if (branchHours[clean] !== undefined) {
    return { hour: branchHours[clean], minute: 0 };
  }
  const m = timeStr.match(/^(\d{1,2}):(\d{1,2})$/);
  if (m) {
    return { hour: Number(m[1]), minute: Number(m[2]) };
  }
  throw new Error(`无法解析时间格式: ${timeStr}（请使用 HH:mm 或中文时辰如 酉时）`);
}

function buildSolar(dateStr, timeStr, isLunar, isLeap) {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    throw new Error(`日期格式错误: ${dateStr}（应为 YYYY-MM-DD）`);
  }
  const [y, m, d] = parts;
  const { hour, minute } = parseTime(timeStr);
  if (isLunar) {
    const lunar = Lunar.fromYmdHms(y, isLeap ? -m : m, d, hour, minute, 0);
    return lunar.getSolar();
  }
  return Solar.fromYmdHms(y, m, d, hour, minute, 0);
}

function computeChart(solar, genderStr, opts = {}) {
  const isMale = genderStr === '男' || genderStr === 'male' || genderStr === '1';
  const lunar = solar.getLunar();
  const ec = lunar.getEightChar();
  if (opts.sect === 1) ec.setSect(1); // 1: 23点后算次日日柱; 默认2: 当日日柱

  const dayGan = ec.getDayGan();
  const pillars = [
    {
      name: '年柱',
      ganZhi: ec.getYear(),
      gan: ec.getYearGan(),
      zhi: ec.getYearZhi(),
      shiShenGan: ec.getYearShiShenGan(),
      hideGan: ec.getYearHideGan(),
      shiShenZhi: ec.getYearShiShenZhi(),
      diShi: ec.getYearDiShi(),
      naYin: ec.getYearNaYin(),
      xunKong: ec.getYearXunKong(),
    },
    {
      name: '月柱',
      ganZhi: ec.getMonth(),
      gan: ec.getMonthGan(),
      zhi: ec.getMonthZhi(),
      shiShenGan: ec.getMonthShiShenGan(),
      hideGan: ec.getMonthHideGan(),
      shiShenZhi: ec.getMonthShiShenZhi(),
      diShi: ec.getMonthDiShi(),
      naYin: ec.getMonthNaYin(),
      xunKong: ec.getMonthXunKong(),
    },
    {
      name: '日柱',
      ganZhi: ec.getDay(),
      gan: ec.getDayGan(),
      zhi: ec.getDayZhi(),
      shiShenGan: isMale ? '元男(日主)' : '元女(日主)',
      hideGan: ec.getDayHideGan(),
      shiShenZhi: ec.getDayShiShenZhi(),
      diShi: ec.getDayDiShi(),
      naYin: ec.getDayNaYin(),
      xunKong: ec.getDayXunKong(),
    },
    {
      name: '时柱',
      ganZhi: ec.getTime(),
      gan: ec.getTimeGan(),
      zhi: ec.getTimeZhi(),
      shiShenGan: ec.getTimeShiShenGan(),
      hideGan: ec.getTimeHideGan(),
      shiShenZhi: ec.getTimeShiShenZhi(),
      diShi: ec.getTimeDiShi(),
      naYin: ec.getTimeNaYin(),
      xunKong: ec.getTimeXunKong(),
    },
  ];

  // 检查禄神、羊刃与四墓库在原局的落点
  const luZhi = LU_MAP[dayGan];
  const renZhi = YANG_REN_MAP[dayGan];
  const allZhis = pillars.map((p) => p.zhi);
  const allGans = pillars.map((p) => p.gan);
  const fourTombs = getFourTombsForDayMaster(dayGan);
  const natalTombsPresent = allZhis
    .filter((z) => TOMB_ELEMENT[z])
    .map((z) => `${z}(${fourTombs[z].fiveElementTomb}/${fourTombs[z].tenGodRole})`);

  // 五行统计（天干 + 地支本气）
  const elementCount = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
  allGans.forEach((g) => (elementCount[GAN_ELEMENT[g]] += 1));
  allZhis.forEach((z) => (elementCount[ZHI_ELEMENT[z]] += 1));

  // 大运（sect=2 使用精确到小时分钟折算起运）
  const yun = ec.getYun(isMale ? 1 : 0, 2);
  const startSolar = yun.getStartSolar();
  const daYunList = yun
    .getDaYun(10)
    .filter((dy) => dy.getIndex() > 0)
    .map((dy) => {
      const gz = dy.getGanZhi();
      const g = gz[0];
      const z = gz[1];
      const dyZhiHide = Lunar.fromYmd(2000, 1, 1); // placeholder not needed
      void dyZhiHide;
      const inDayKong = ec.getDayXunKong().includes(z);
      const tombInfo = TOMB_ELEMENT[z] ? `${fourTombs[z].fiveElementTomb}·${fourTombs[z].tenGodRole}` : null;
      return {
        index: dy.getIndex(),
        ganZhi: gz,
        startYear: dy.getStartYear(),
        endYear: dy.getEndYear(),
        startAge: dy.getStartAge(),
        endAge: dy.getEndAge(),
        ganShiShen: getShiShen(dayGan, g),
        zhiElement: ZHI_ELEMENT[z],
        isDayKongWang: inDayKong,
        tombInfo,
      };
    });

  const natalInteractions = analyzeInteractions(allGans, allZhis, dayGan);

  // 分析指定流年 / 目标日期
  const yearAnalyses = [];
  const targetYears = new Set();
  if (opts.targetDate) {
    const ty = Number(opts.targetDate.split('-')[0]);
    if (!Number.isNaN(ty)) targetYears.add(ty);
  }
  if (opts.years) {
    opts.years.split(',').forEach((s) => {
      const y = Number(s.trim());
      if (!Number.isNaN(y)) targetYears.add(y);
    });
  }

  for (const year of Array.from(targetYears).sort((a, b) => a - b)) {
    // 取当年公历 6 月 15 日定流年干支（避开立春边界歧义，如需具体日期单独看 targetDate）
    let refSolar = Solar.fromYmdHms(year, 6, 15, 12, 0, 0);
    if (opts.targetDate && Number(opts.targetDate.split('-')[0]) === year) {
      const [ty, tm, td] = opts.targetDate.split('-').map(Number);
      refSolar = Solar.fromYmdHms(ty, tm, td, 12, 0, 0);
    }
    const refLunar = refSolar.getLunar();
    const lnGanZhi = refLunar.getYearInGanZhiExact(); // 严格按立春换流年
    const lnGan = lnGanZhi[0];
    const lnZhi = lnGanZhi[1];

    // 匹配当时所处大运（严格精确到交运月）
    const switchMonth = startSolar.getMonth();
    const switchDay = startSolar.getDay();
    let activeDaYun = null;
    for (const dy of daYunList) {
      const afterStart =
        year > dy.startYear ||
        (year === dy.startYear &&
          (refSolar.getMonth() > switchMonth ||
            (refSolar.getMonth() === switchMonth && refSolar.getDay() >= switchDay)));
      const beforeNext =
        year < dy.startYear + 10 ||
        (year === dy.startYear + 10 &&
          (refSolar.getMonth() < switchMonth ||
            (refSolar.getMonth() === switchMonth && refSolar.getDay() < switchDay)));
      if (afterStart && beforeNext) {
        activeDaYun = dy;
        break;
      }
    }

    const combGans = [...allGans, ...(activeDaYun ? [activeDaYun.ganZhi[0]] : []), lnGan];
    const combZhis = [...allZhis, ...(activeDaYun ? [activeDaYun.ganZhi[1]] : []), lnZhi];
    const inter = analyzeInteractions(combGans, combZhis, dayGan);

    const alerts = [];
    if (activeDaYun && activeDaYun.ganZhi === lnGanZhi) {
      alerts.push(`岁运并临（大运${activeDaYun.ganZhi}＋流年${lnGanZhi}）`);
    }
    if (activeDaYun && year === activeDaYun.endYear) {
      alerts.push(`大运尾年/交脱大运前夕（将于${activeDaYun.startYear + 10}年${switchMonth}月换运）`);
    }
    if (activeDaYun && year === activeDaYun.startYear) {
      alerts.push(`换运首年（${year}年${switchMonth}月${switchDay}日正式交入${activeDaYun.ganZhi}运）`);
    }
    if (ec.getDayXunKong().includes(lnZhi)) {
      alerts.push(`流年地支${lnZhi}落日柱空亡(${ec.getDayXunKong()})`);
    }
    if (inter.specialFlags.length) alerts.push(...inter.specialFlags);

    yearAnalyses.push({
      year,
      refDate: refSolar.toYmd(),
      liunian: lnGanZhi,
      liunianGanShiShen: getShiShen(dayGan, lnGan),
      liunianZhiElement: ZHI_ELEMENT[lnZhi],
      liunianTomb: TOMB_ELEMENT[lnZhi]
        ? `${fourTombs[lnZhi].fiveElementTomb}·${fourTombs[lnZhi].tenGodRole}`
        : null,
      activeDaYun: activeDaYun ? `${activeDaYun.ganZhi} (${activeDaYun.startYear}-${activeDaYun.endYear})` : '童限/起运前',
      alerts,
      interactions: inter,
    });
  }

  return {
    input: {
      solar: `${solar.toYmd()} ${String(solar.getHour()).padStart(2, '0')}:${String(solar.getMinute()).padStart(2, '0')}`,
      lunar: `${lunar.getYearInChinese()}年${lunar.getMonthInChinese()}月${lunar.getDayInChinese()} ${lunar.getTimeZhi()}时`,
      gender: isMale ? '男' : '女',
      prevJieQi: `${lunar.getPrevJie().getName()} (${lunar.getPrevJie().getSolar().toYmdHms()})`,
      nextJieQi: `${lunar.getNextJie().getName()} (${lunar.getNextJie().getSolar().toYmdHms()})`,
    },
    dayMaster: {
      gan: dayGan,
      element: GAN_ELEMENT[dayGan],
      yinYang: GAN_YINYANG[dayGan],
      luBranch: luZhi,
      hasLuInNatal: allZhis.includes(luZhi),
      yangRenBranch: renZhi,
      hasYangRenInNatal: allZhis.includes(renZhi),
      dayXunKong: ec.getDayXunKong(),
    },
    pillars,
    elementCount,
    fourTombs,
    natalTombsPresent,
    natalInteractions,
    yun: {
      forward: yun.isForward(),
      direction: yun.isForward() ? '顺行' : '逆行',
      startOffset: `${yun.getStartYear()}年${yun.getStartMonth()}月${yun.getStartDay()}日`,
      startSolar: startSolar.toYmd(),
      switchMonthNote: `每逢交运年公历 ${startSolar.getMonth()} 月 ${startSolar.getDay()} 日前后换大运`,
      daYunList,
    },
    yearAnalyses,
  };
}

function formatMarkdown(chart) {
  const lines = [];
  lines.push(`# 八字精准排盘（${chart.input.gender} · ${chart.input.solar}）`);
  lines.push('');
  lines.push(`- **阳历**：${chart.input.solar} ｜ **农历**：${chart.input.lunar}`);
  lines.push(`- **节气**：前节 ${chart.input.prevJieQi} ｜ 后节 ${chart.input.nextJieQi}`);
  lines.push(
    `- **日主**：**${chart.dayMaster.gan}**（${chart.dayMaster.yinYang}${chart.dayMaster.element}）｜ 禄神：**${chart.dayMaster.luBranch}**（原局${chart.dayMaster.hasLuInNatal ? '有禄✓' : '无禄'}）｜ 羊刃：**${chart.dayMaster.yangRenBranch}**（原局${chart.dayMaster.hasYangRenInNatal ? '有刃' : '无刃'}）｜ 日空：**${chart.dayMaster.dayXunKong}**`
  );
  lines.push(
    `- **五行计数（干＋支本气）**：木 ${chart.elementCount.木} / 火 ${chart.elementCount.火} / 土 ${chart.elementCount.土} / 金 ${chart.elementCount.金} / 水 ${chart.elementCount.水}`
  );
  lines.push('');
  lines.push('## 四柱明细');
  lines.push('| 柱位 | 干支 | 天干十神 | 地支藏干 | 藏干十神 | 十二长生 | 纳音 | 旬空 |');
  lines.push('| :--- | :---: | :---: | :--- | :--- | :---: | :---: | :---: |');
  for (const p of chart.pillars) {
    lines.push(
      `| ${p.name} | **${p.ganZhi}** | ${p.shiShenGan} | ${p.hideGan.join('、')} | ${p.shiShenZhi.join('、')} | ${p.diShi} | ${p.naYin} | ${p.xunKong} |`
    );
  }
  lines.push('');
  lines.push('## 四墓库对照（精准区分日主本命库 vs 十神库）');
  for (const k of ['丑', '未', '辰', '戌']) {
    const t = chart.fourTombs[k];
    lines.push(`- **${t.branch}**（${t.fiveElementTomb}）→ **${t.tenGodRole}** ｜ ${t.note}${t.extra ? `（${t.extra}）` : ''}`);
  }
  lines.push(
    `- **原局所见墓库**：${chart.natalTombsPresent.length ? chart.natalTombsPresent.join('、') : '原局无四墓库（辰戌丑未皆不见）'}`
  );
  lines.push('');
  const ni = chart.natalInteractions;
  lines.push('## 原局刑冲合害扫描');
  lines.push(`- 天干合：${ni.ganHe.join('、') || '无'}`);
  lines.push(`- 地支冲：${ni.zhiChong.join('、') || '无'}`);
  lines.push(`- 地支六合：${ni.zhiLiuHe.join('、') || '无'}`);
  lines.push(`- 三合/半合：${ni.zhiSanHe.join('、') || '无'}`);
  lines.push(`- 穿害/刑：${ni.zhiHai.join('、') || '无'}`);
  if (ni.specialFlags.length) lines.push(`- 特殊标记：${ni.specialFlags.join('、')}`);
  lines.push('');
  lines.push(`## 大运序列（${chart.yun.direction} · 起运 ${chart.yun.startOffset} · ${chart.yun.switchMonthNote}）`);
  lines.push('| 步数 | 大运 | 起止年份 | 虚岁 | 干十神 | 支五行 | 墓库属性 | 落日空亡 |');
  lines.push('| :---: | :---: | :---: | :---: | :---: | :---: | :--- | :---: |');
  for (const dy of chart.yun.daYunList) {
    lines.push(
      `| ${dy.index} | **${dy.ganZhi}** | ${dy.startYear}–${dy.endYear} | ${dy.startAge}–${dy.endAge} | ${dy.ganShiShen} | ${dy.zhiElement} | ${dy.tombInfo || '—'} | ${dy.isDayKongWang ? '⚠ 空亡' : '—'} |`
    );
  }

  if (chart.yearAnalyses.length) {
    lines.push('');
    lines.push('## 指定年份岁运扫描');
    for (const ya of chart.yearAnalyses) {
      lines.push(`### ${ya.year} 年（参考日 ${ya.refDate}）：流年 **${ya.liunian}**（${ya.liunianGanShiShen}/${ya.liunianZhiElement}）｜大运 **${ya.activeDaYun}**`);
      if (ya.liunianTomb) lines.push(`- 流年地支墓库：${ya.liunianTomb}`);
      if (ya.alerts.length) lines.push(`- **重点警示**：${ya.alerts.join('；')}`);
      const it = ya.interactions;
      const summary = [
        it.ganHe.length ? `干合[${it.ganHe.join(',')}]` : null,
        it.zhiChong.length ? `支冲[${it.zhiChong.join(',')}]` : null,
        it.zhiSanHe.length ? `合局[${it.zhiSanHe.join(',')}]` : null,
        it.zhiLiuHe.length ? `六合[${it.zhiLiuHe.join(',')}]` : null,
        it.zhiHai.length ? `穿害[${it.zhiHai.join(',')}]` : null,
      ]
        .filter(Boolean)
        .join(' ｜ ');
      lines.push(`- 岁运原局交互：${summary || '平稳无剧烈刑冲'}`);
    }
  }
  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.date || !args.gender) {
    console.error('用法: node bazi_calc.js --date YYYY-MM-DD --time HH:mm --gender 男|女 [--lunar] [--leap] [--target YYYY-MM-DD] [--years 2024,2026,2027] [--verify] [--json]');
    process.exit(1);
  }

  const baseSolar = buildSolar(args.date, args.time || '12:00', Boolean(args.lunar), Boolean(args.leap));

  if (args.verify) {
    // 前一时辰(-2h)、本时辰(0)、后一时辰(+2h) 三盘对比
    const shifts = [
      { label: '前一时辰(-2h)', deltaMin: -120 },
      { label: '本时辰(主盘)', deltaMin: 0 },
      { label: '后一时辰(+2h)', deltaMin: 120 },
    ];
    const results = shifts.map(({ label, deltaMin }) => {
      const dt = new Date(
        baseSolar.getYear(),
        baseSolar.getMonth() - 1,
        baseSolar.getDay(),
        baseSolar.getHour(),
        baseSolar.getMinute() + deltaMin,
        0
      );
      const s = Solar.fromYmdHms(
        dt.getFullYear(),
        dt.getMonth() + 1,
        dt.getDate(),
        dt.getHours(),
        dt.getMinutes(),
        0
      );
      const c = computeChart(s, args.gender, {
        targetDate: args.target,
        years: args.years,
        sect: args.sect,
      });
      return { label, chart: c };
    });

    if (args.json) {
      console.log(JSON.stringify(results, null, 2));
      return;
    }

    console.log('# 八字相邻三时辰对照（用于与紫微斗数同步定盘验盘）\n');
    console.log('| 候选盘 | 阳历时间 | 四柱 | 时干十神 | 时支藏干 | 日主有禄 | 原局冲合 |');
    console.log('| :--- | :---: | :---: | :---: | :--- | :---: | :--- |');
    for (const { label, chart } of results) {
      const sz = chart.pillars.map((p) => p.ganZhi).join(' ');
      const tp = chart.pillars[3];
      const ch = [...chart.natalInteractions.zhiChong, ...chart.natalInteractions.zhiSanHe].join('、') || '无';
      console.log(
        `| **${label}** | ${chart.input.solar} | \`${sz}\` | ${tp.shiShenGan} | ${tp.hideGan.join('/')} | ${chart.dayMaster.hasLuInNatal ? '✓' : '—'} | ${ch} |`
      );
    }
    console.log('\n---\n');
    console.log(formatMarkdown(results[1].chart));
    return;
  }

  const chart = computeChart(baseSolar, args.gender, {
    targetDate: args.target,
    years: args.years,
    sect: args.sect,
  });

  if (args.json) {
    console.log(JSON.stringify(chart, null, 2));
  } else {
    console.log(formatMarkdown(chart));
  }
}

main();

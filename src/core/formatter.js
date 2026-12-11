/**
 * 紫微斗数文本 / Markdown 格式化器（用于 CLI 与人类可读摘要）
 */

function fmtStar(s) {
  let text = s.name;
  if (s.brightness) text += `(${s.brightness})`;
  if (s.mutagen) text += `[化${s.mutagen}]`;
  return text;
}

function fmtStarList(stars) {
  if (!stars || stars.length === 0) return "无";
  return stars.map(fmtStar).join("、");
}

/**
 * 将 generateChart 结果格式化为易读 Markdown
 */
function formatChartMarkdown(chart) {
  const b = chart.basicInfo;
  const lines = [];

  lines.push(`# 紫微斗数命盘 — ${b.name}（${b.gender}）`);
  lines.push("");
  lines.push("## 基本信息");
  lines.push(`- 阳历：${b.solarDate} ${b.time}（${b.timeRange}）`);
  lines.push(`- 农历：${b.lunarDate}`);
  lines.push(`- 四柱：${b.fourPillars}`);
  lines.push(`- 五行局：${b.fiveElementsClass} | 生肖：${b.zodiac} | 星座：${b.sign}`);
  lines.push(`- 命宫：${b.soulPalace} | 身宫：${b.bodyPalace} | 来因宫：${b.originalPalace || "无"}`);
  lines.push(`- 命主：${b.soulStar} | 身主：${b.bodyStar}`);

  const mutText = ["禄", "权", "科", "忌"]
    .map((m) => {
      const item = chart.birthMutagens[m];
      return item ? `化${m}:${item.star}(${item.palace}/${item.stemBranch})` : null;
    })
    .filter(Boolean)
    .join(" | ");
  if (mutText) {
    lines.push(`- 生年四化：${mutText}`);
  }
  lines.push(
    `- 排盘配置：算法=${b.config.algorithm}，盘式=${b.astroType}，换年=${b.config.yearDivide}，晚子时=${b.config.dayDivide}，闰月修正=${b.config.fixLeap}`,
  );
  lines.push("");
  lines.push("## 十二宫星曜分布");
  lines.push("| 宫位 | 干支 | 大限 | 主星 | 辅/煞星 | 杂曜 | 十二神(长生/博士/将前/岁前) | 自化 / 视同自化 |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");

  for (const p of chart.palaces) {
    const tags = [];
    if (p.isBodyPalace) tags.push("身");
    if (p.isOriginalPalace) tags.push("来因");
    const palaceLabel = tags.length ? `${p.name}[${tags.join("/")}]` : p.name;
    const decadal = `${p.decadal.range[0]}-${p.decadal.range[1]}`;
    const major = p.majorStars.length ? fmtStarList(p.majorStars) : "空宫";
    const minor = fmtStarList(p.minorStars);
    const adj = p.adjectiveStars.length ? p.adjectiveStars.map((s) => s.name).join("、") : "无";
    const gods = `${p.changsheng12}/${p.boshi12}/${p.jiangqian12}/${p.suiqian12}`;
    const mutParts = [
      ...(p.selfMutagens || []).map((m) => `自化${m.mutagen}(${m.star})`),
      ...(p.oppositeMutagens || []).map((m) => `视同自化${m.mutagen}(${m.star})`),
    ];
    const selfM = mutParts.length ? mutParts.join("、") : "-";
    lines.push(
      `| ${palaceLabel} | ${p.stemBranch} | ${decadal} | ${major} | ${minor} | ${adj} | ${gods} | ${selfM} |`,
    );
  }

  if (chart.decadalList && chart.decadalList.length > 0) {
    lines.push("");
    lines.push("## 十二大限排布");
    for (const d of chart.decadalList) {
      const mStr = d.mutagens.map((m) => `${m.mutagen}:${m.star}`).join(" ");
      lines.push(
        `- 第${d.order}大限 ${d.ageRange[0]}~${d.ageRange[1]}岁 (${d.yearRange[0]}~${d.yearRange[1]}年)：${d.stemBranch} 叠本命【${d.originPalace}】 | 四化：${mStr}`,
      );
    }
  }

  return lines.join("\n");
}

/**
 * 将 getHoroscope 结果格式化为易读 Markdown
 */
function formatHoroscopeMarkdown(h) {
  const lines = [];
  lines.push(`# 紫微斗数运限盘 — ${h.targetSolarDate}（农历 ${h.targetLunarDate}，虚岁 ${h.nominalAge} 岁）`);
  lines.push("");

  const layers = [
    ["大限", h.decadal],
    ["小限", h.age],
    ["流年", h.yearly],
    ["流月", h.monthly],
    ["流日", h.daily],
    ["流时", h.hourly],
  ];

  for (const [label, layer] of layers) {
    if (!layer) continue;
    const mStr = layer.mutagens
      .map((m) => `化${m.mutagen}:${m.star}(本命${m.originPalace || "?"}/${label}${m.layerPalace || "?"})`)
      .join(" | ");
    lines.push(`## ${label}：${layer.stemBranch}（叠本命【${layer.originPalace}】）`);
    if (mStr) lines.push(`- ${label}四化：${mStr}`);
    if (layer.flowStars && layer.flowStars.length > 0) {
      const fs = layer.flowStars
        .map((f) => `${f.originPalace}(${f.stemBranch}): ${f.stars.join("、")}`)
        .join("；");
      lines.push(`- ${label}流曜：${fs}`);
    }
    lines.push("");
  }

  if (h.yearlyList && h.yearlyList.length > 0) {
    lines.push("## 本大限流年一览");
    for (const y of h.yearlyList) {
      lines.push(
        `- ${y.year}年（${y.age}岁）：${y.stemBranch} 叠本命【${y.originPalace}】 | ${y.mutagens.join(" ")}`,
      );
    }
    lines.push("");
  }

  if (h.monthlyList && h.monthlyList.length > 0) {
    lines.push("## 本流年流月一览");
    for (const m of h.monthlyList) {
      const leap = m.isLeapMonth ? `闰${m.month}月(${m.part})` : `${m.month}月`;
      lines.push(
        `- 农历${leap}（${m.dayRange[0]}~${m.dayRange[1]}日）：${m.stemBranch} 叠本命【${m.originPalace}】 | ${m.mutagens.join(" ")}`,
      );
    }
  }

  return lines.join("\n");
}

/**
 * 将 analyzePalace 结果格式化为易读 Markdown
 */
function formatPalaceMarkdown(detail) {
  const t = detail.targetPalace;
  const s = detail.surroundedPalaces;
  const f = detail.flankingPalaces;
  const lines = [];

  lines.push(`# 宫位详解：${t.name}（${t.stemBranch}）`);
  lines.push("");
  lines.push(`- 主星：${t.majorStars.length ? fmtStarList(t.majorStars) : "空宫（借对宫：" + fmtStarList(detail.borrowedOppositeMajorStars) + "）"}`);
  lines.push(`- 辅/煞星：${fmtStarList(t.minorStars)}`);
  lines.push(`- 杂曜：${t.adjectiveStars.length ? t.adjectiveStars.map((x) => x.name).join("、") : "无"}`);
  lines.push(`- 大限：${t.decadal.range[0]}~${t.decadal.range[1]} 岁`);
  lines.push("");

  lines.push("## 三方四正");
  for (const [role, p] of [
    ["本宫", s.target],
    ["对宫", s.opposite],
    ["财帛位(三合)", s.wealth],
    ["官禄位(三合)", s.career],
  ]) {
    lines.push(
      `- ${role}【${p.name} ${p.stemBranch}】：主星[${p.majorStars.length ? fmtStarList(p.majorStars) : "空宫"}] | 辅煞[${fmtStarList(p.minorStars)}]`,
    );
  }
  lines.push("");

  lines.push("## 夹宫");
  lines.push(`- 前一宫【${f.previous.name} ${f.previous.stemBranch}】：主星[${fmtStarList(f.previous.majorStars)}] | 辅煞[${fmtStarList(f.previous.minorStars)}]`);
  lines.push(`- 后一宫【${f.next.name} ${f.next.stemBranch}】：主星[${fmtStarList(f.next.majorStars)}] | 辅煞[${fmtStarList(f.next.minorStars)}]`);
  lines.push("");

  lines.push(`## 本宫宫干飞星四化（${t.heavenlyStem}干）`);
  for (const item of detail.flyingMutagens) {
    const note = item.isSelfMutagen
      ? " [自化]"
      : item.isOppositeMutagen
        ? " [射出对宫]"
        : "";
    lines.push(
      `- 化${item.mutagen} → ${item.star} → 飞入【${item.targetPalace || "?"} ${item.targetStemBranch || ""}】${note}`,
    );
  }

  if (detail.incomingMutagens.length > 0) {
    lines.push("");
    lines.push("## 他宫飞入本宫的四化");
    for (const inc of detail.incomingMutagens) {
      const opp = inc.isFromOpposite ? " [对宫飞入]" : "";
      lines.push(
        `- 【${inc.fromPalace} ${inc.fromStemBranch}】化${inc.mutagen}（${inc.star}）飞入本宫${opp}`,
      );
    }
  }

  return lines.join("\n");
}

module.exports = {
  fmtStar,
  fmtStarList,
  formatChartMarkdown,
  formatHoroscopeMarkdown,
  formatPalaceMarkdown,
};

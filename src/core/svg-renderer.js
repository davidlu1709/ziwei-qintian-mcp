/**
 * 传统 4×4 方格紫微斗数命盘 SVG 渲染器（基于真实 iztro 数据）
 *
 * 标准十二宫地支方位（寅宫起左下，顺时针绕盘）：
 *   [巳 3] [午 4] [未 5] [申 6]
 *   [辰 2] [   中 宫   ] [酉 7]
 *   [卯 1] [   信 息   ] [戌 8]
 *   [寅 0] [丑11] [子10] [亥 9]
 */

const fs = require("fs");
const path = require("path");
const { generateChart, getHoroscope } = require("./engine.js");

const GRID_POSITIONS = {
  3: { col: 0, row: 0 }, // 巳
  4: { col: 1, row: 0 }, // 午
  5: { col: 2, row: 0 }, // 未
  6: { col: 3, row: 0 }, // 申
  7: { col: 3, row: 1 }, // 酉
  8: { col: 3, row: 2 }, // 戌
  9: { col: 3, row: 3 }, // 亥
  10: { col: 2, row: 3 }, // 子
  11: { col: 1, row: 3 }, // 丑
  0: { col: 0, row: 3 }, // 寅
  1: { col: 0, row: 2 }, // 卯
  2: { col: 0, row: 1 }, // 辰
};

const MUTAGEN_CODE = {
  禄: "A",
  权: "B",
  科: "C",
  忌: "D",
};

// 需要与主星/蓝星同号（14px 粗体）显示的煞星与刑姚二星
const ENLARGED_TOUGH_STARS = new Set(["擎羊", "陀罗", "陀羅", "地空", "地劫", "天刑", "天姚"]);
// 从杂曜区提级至辅煞区同号显示的星曜
const PROMOTED_ADJ_STARS = new Set(["天刑", "天姚"]);

/**
 * 十二宫自化箭头布局槽位与离心（向外）单位向量
 * 向心（视同自化）向量则根据本宫到对宫的几何连线精确计算
 */
const PALACE_ARROW_SLOTS = {
  0: { outSlot: "BL", outVec: { ux: -0.707, uy: 0.707 }, inSlot: "TR" }, // 寅: 离心↙, 向心↗(申)
  1: { outSlot: "BL", outVec: { ux: -1, uy: 0 }, inSlot: "TR" }, // 卯: 离心←, 向心↗(酉)
  2: { outSlot: "BL", outVec: { ux: -1, uy: 0 }, inSlot: "BR" }, // 辰: 离心←, 向心↘(戌)
  3: { outSlot: "TR", outVec: { ux: 0, uy: -1 }, inSlot: "BR" }, // 巳: 离心↑, 向心↘(亥)
  4: { outSlot: "TR", outVec: { ux: 0, uy: -1 }, inSlot: "BR" }, // 午: 离心↑, 向心↘(子)
  5: { outSlot: "TR", outVec: { ux: 0, uy: -1 }, inSlot: "BL" }, // 未: 离心↑, 向心↙(丑)
  6: { outSlot: "TR", outVec: { ux: 0.707, uy: -0.707 }, inSlot: "BL" }, // 申: 离心↗, 向心↙(寅)
  7: { outSlot: "TR", outVec: { ux: 1, uy: 0 }, inSlot: "BL" }, // 酉: 离心→, 向心↙(卯)
  8: { outSlot: "BR", outVec: { ux: 1, uy: 0 }, inSlot: "BL" }, // 戌: 离心→, 向心↖(辰)
  9: { outSlot: "BR", outVec: { ux: 0.707, uy: 0.707 }, inSlot: "TR" }, // 亥: 离心↘, 向心↖(巳)
  10: { outSlot: "BR", outVec: { ux: 0, uy: 1 }, inSlot: "TR" }, // 子: 离心↓, 向心↖(午)
  11: { outSlot: "BR", outVec: { ux: 0, uy: 1 }, inSlot: "TR" }, // 丑: 离心↓, 向心↗(未)
};

const THEMES = {
  classic: {
    bg: "#f8f4ec",
    cellBg: "#fffdf8",
    centerBg: "#f5efe2",
    soulBg: "#fff5f2",
    border: "#8c6d46",
    innerBorder: "#d8cbb3",
    title: "#3d2817",
    text: "#2c241b",
    muted: "#7a6a58",
    majorStar: "#b91c1c",
    softStar: "#1d4ed8",
    toughStar: "#7c3aed",
    adjStar: "#6b7280",
    palaceName: "#1f2937",
    stemBranch: "#92400e",
    decadal: "#0f766e",
    bodyBadgeBg: "#b45309",
    originBadgeBg: "#0f766e",
    horoscopeBadgeBg: "#2563eb",
    mutagenColors: {
      禄: { bg: "#15803d", fg: "#ffffff", accent: "#15803d" },
      权: { bg: "#b91c1c", fg: "#ffffff", accent: "#b91c1c" },
      科: { bg: "#1d4ed8", fg: "#ffffff", accent: "#1d4ed8" },
      忌: { bg: "#7e22ce", fg: "#ffffff", accent: "#7e22ce" },
    },
  },
  paper: {
    bg: "#ffffff",
    cellBg: "#ffffff",
    centerBg: "#f9fafb",
    soulBg: "#fef2f2",
    border: "#374151",
    innerBorder: "#e5e7eb",
    title: "#111827",
    text: "#1f2937",
    muted: "#6b7280",
    majorStar: "#dc2626",
    softStar: "#2563eb",
    toughStar: "#7c3aed",
    adjStar: "#6b7280",
    palaceName: "#111827",
    stemBranch: "#374151",
    decadal: "#047857",
    bodyBadgeBg: "#d97706",
    originBadgeBg: "#0d9488",
    horoscopeBadgeBg: "#2563eb",
    mutagenColors: {
      禄: { bg: "#16a34a", fg: "#ffffff", accent: "#16a34a" },
      权: { bg: "#dc2626", fg: "#ffffff", accent: "#dc2626" },
      科: { bg: "#2563eb", fg: "#ffffff", accent: "#2563eb" },
      忌: { bg: "#9333ea", fg: "#ffffff", accent: "#9333ea" },
    },
  },
  dark: {
    bg: "#0f172a",
    cellBg: "#1e293b",
    centerBg: "#172033",
    soulBg: "#2b1d24",
    border: "#64748b",
    innerBorder: "#334155",
    title: "#f8fafc",
    text: "#e2e8f0",
    muted: "#94a3b8",
    majorStar: "#f87171",
    softStar: "#60a5fa",
    toughStar: "#c084fc",
    adjStar: "#94a3b8",
    palaceName: "#f1f5f9",
    stemBranch: "#fbbf24",
    decadal: "#34d399",
    bodyBadgeBg: "#d97706",
    originBadgeBg: "#0d9488",
    horoscopeBadgeBg: "#3b82f6",
    mutagenColors: {
      禄: { bg: "#16a34a", fg: "#ffffff", accent: "#4ade80" },
      权: { bg: "#dc2626", fg: "#ffffff", accent: "#f87171" },
      科: { bg: "#2563eb", fg: "#ffffff", accent: "#60a5fa" },
      忌: { bg: "#9333ea", fg: "#ffffff", accent: "#c084fc" },
    },
  },
};

function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getMutagenCode(mutagen) {
  return MUTAGEN_CODE[mutagen] || mutagen || "";
}

function renderMutagenBadge(x, y, mutagen, theme, size = 22) {
  const palette = theme.mutagenColors[mutagen] || { bg: "#4b5563", fg: "#ffffff", accent: "#4b5563" };
  const code = getMutagenCode(mutagen);
  const fontSize = Math.round(size * 0.66 * 10) / 10;
  return [
    `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="4" fill="${palette.bg}" />`,
    `<text x="${x + size / 2}" y="${y + size * 0.74}" text-anchor="middle" font-size="${fontSize}" font-weight="700" fill="${palette.fg}">${escapeXml(code)}</text>`,
  ].join("");
}

function renderArrowSvg(cx, cy, ux, uy, color, length = 26) {
  const half = length / 2;
  const tailX = cx - ux * half;
  const tailY = cy - uy * half;
  const tipX = cx + ux * half;
  const tipY = cy + uy * half;
  const headLen = 9;
  const headHalfW = 5;
  const baseX = tipX - ux * headLen;
  const baseY = tipY - uy * headLen;
  const px = -uy;
  const py = ux;
  const w1x = baseX + px * headHalfW;
  const w1y = baseY + py * headHalfW;
  const w2x = baseX - px * headHalfW;
  const w2y = baseY - py * headHalfW;
  const fmt = (n) => Number(n.toFixed(1));
  return [
    `<line x1="${fmt(tailX)}" y1="${fmt(tailY)}" x2="${fmt(baseX)}" y2="${fmt(baseY)}" stroke="${color}" stroke-width="2.8" stroke-linecap="round" />`,
    `<polygon points="${fmt(tipX)},${fmt(tipY)} ${fmt(w1x)},${fmt(w1y)} ${fmt(w2x)},${fmt(w2y)}" fill="${color}" />`,
  ].join("");
}

function computeInwardVector(palaceIndex, cellW, cellH) {
  const pos = GRID_POSITIONS[palaceIndex];
  const opp = GRID_POSITIONS[(palaceIndex + 6) % 12];
  const dx = (opp.col - pos.col) * cellW;
  const dy = (opp.row - pos.row) * cellH;
  const dist = Math.hypot(dx, dy) || 1;
  return { ux: dx / dist, uy: dy / dist };
}

/**
 * 渲染单条离心/向心自化标注（向量箭头 + ABCD圆标 + 20px大号星名）
 */
function renderTransformItem(
  item,
  kind,
  slot,
  idx,
  total,
  x,
  y,
  cellW,
  footerY,
  vec,
  theme,
  cellBg,
  trTopOffset = 0,
) {
  const palette = theme.mutagenColors[item.mutagen] || {
    bg: "#4b5563",
    fg: "#ffffff",
    accent: "#4b5563",
  };
  const accent = palette.accent || palette.bg;
  const code = getMutagenCode(item.mutagen);
  const starText = escapeXml(item.star || "");
  const circleR = 12.5;
  const arrowLen = 26;

  let cy;
  if (slot === "TR") {
    cy = y + 25 + trTopOffset + idx * 32;
  } else {
    const startY = footerY - 20 - (total - 1) * 32;
    cy = startY + idx * 32;
  }

  let ax;
  let bx;
  let sx;
  let starAnchor;

  if (slot === "BL") {
    // 左对齐：箭头在最左指向外侧/对宫，后接 ABCD 圆标与 20px 星名
    const leftX = x + 10;
    ax = leftX + arrowLen / 2;
    bx = ax + arrowLen / 2 + 5 + circleR;
    sx = bx + circleR + 5;
    starAnchor = "start";
  } else {
    // TR / BR 右对齐
    const rightX = x + cellW - 8;
    if (vec.ux < -0.25) {
      // 箭头朝左/左上：箭头在左，圆标居中，星名靠右
      sx = rightX;
      starAnchor = "end";
      const starW = (item.star ? item.star.length : 0) * 20;
      bx = rightX - starW - 5 - circleR;
      ax = bx - circleR - 5 - arrowLen / 2;
    } else {
      // 箭头朝右/上/下/右上/右下：星名在左，圆标居中，箭头在最右直指边界/对宫
      ax = rightX - arrowLen / 2;
      bx = ax - arrowLen / 2 - 5 - circleR;
      sx = bx - circleR - 5;
      starAnchor = "end";
    }
  }

  const arrowSvg = renderArrowSvg(ax, cy, vec.ux, vec.uy, accent, arrowLen);
  const circleSvg = [
    `<circle cx="${bx}" cy="${cy}" r="${circleR}" fill="${cellBg}" stroke="${accent}" stroke-width="2" />`,
    `<text x="${bx}" y="${cy + 5.2}" text-anchor="middle" font-size="15" font-weight="700" fill="${accent}">${escapeXml(code)}</text>`,
  ].join("");
  const labelSvg = starText
    ? `<text x="${sx}" y="${cy + 7}" text-anchor="${starAnchor}" font-size="20" font-weight="700" fill="${accent}">${starText}</text>`
    : "";

  return `<g data-mutagen-type="${kind}" data-code="${escapeXml(code)}" data-star="${starText}">${arrowSvg}${circleSvg}${labelSvg}</g>`;
}

function renderBadge(x, y, label, bgColor) {
  const width = Math.max(26, label.length * 13 + 10);
  return {
    width,
    svg: [
      `<rect x="${x}" y="${y}" width="${width}" height="20" rx="4" fill="${bgColor}" />`,
      `<text x="${x + width / 2}" y="${y + 14.5}" text-anchor="middle" font-size="12" font-weight="600" fill="#ffffff">${escapeXml(label)}</text>`,
    ].join(""),
  };
}

function renderStarText(x, y, star, fontSize, fontWeight, color) {
  const brightSize = fontSize >= 24 ? 13 : 11;
  const brightPart = star.brightness
    ? `<tspan font-size="${brightSize}" font-weight="600" dx="1">${escapeXml(star.brightness)}</tspan>`
    : "";
  return `<text x="${x}" y="${y}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${color}">${escapeXml(star.name)}${brightPart}</text>`;
}

function measureStarWidth(star, fontSize) {
  const brightSize = fontSize >= 24 ? 13 : 11;
  return star.name.length * fontSize + (star.brightness ? star.brightness.length * brightSize + 2 : 0);
}

function renderPalaceCell(palace, x, y, cellW, cellH, theme, horoscopeMarks) {
  const isSoul = palace.name === "命宫";
  const bg = isSoul ? theme.soulBg : theme.cellBg;
  const footerY = y + cellH - 40;
  const parts = [];

  const selfList = Array.isArray(palace.selfMutagens) ? palace.selfMutagens : [];
  const oppList = Array.isArray(palace.oppositeMutagens) ? palace.oppositeMutagens : [];
  const slotInfo = PALACE_ARROW_SLOTS[palace.index];
  const inVec = computeInwardVector(palace.index, cellW, cellH);

  const hasTR =
    (slotInfo.outSlot === "TR" && selfList.length > 0) ||
    (slotInfo.inSlot === "TR" && oppList.length > 0);
  const blCount =
    (slotInfo.outSlot === "BL" ? selfList.length : 0) +
    (slotInfo.inSlot === "BL" ? oppList.length : 0);
  const hasBL = blCount > 0;
  const trLeftLimit = x + cellW - 114;

  parts.push(
    `<g data-palace="${escapeXml(palace.name)}" data-branch="${escapeXml(palace.earthlyBranch)}">`,
  );
  parts.push(
    `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" fill="${bg}" stroke="${theme.border}" stroke-width="${isSoul ? 2.4 : 1.3}" />`,
  );

  // 1. 顶部：红色主星（28px 粗体 + 13px 亮度）+ 生年四化 ABCD 实心方标（空宫留白）
  let cursorX = x + 10;
  const majorY = y + 34;

  if (palace.majorStars.length > 0) {
    for (const star of palace.majorStars) {
      parts.push(renderStarText(cursorX, majorY, star, 28, 700, theme.majorStar));
      const labelWidth = measureStarWidth(star, 28);
      if (star.mutagen) {
        parts.push(renderMutagenBadge(cursorX + labelWidth + 4, majorY - 22, star.mutagen, theme, 22));
        cursorX += labelWidth + 32;
      } else {
        cursorX += labelWidth + 10;
      }
    }
  }

  // 若主星行宽度侵入右上自化槽，则右上自化槽自动下移避让
  const trTopOffset = hasTR && cursorX > trLeftLimit ? 30 : 0;

  // 2. 辅星、煞星与提级杂曜（天刑、天姚）：
  //    蓝色辅星及擎羊/陀罗/天刑/天姚/地空/地劫统一 28px 粗体（与红色主星同号），火铃 18px
  const promotedAdjStars = palace.adjectiveStars
    .filter((s) => PROMOTED_ADJ_STARS.has(s.name))
    .map((s) => ({ ...s, type: "tough" }));
  const minorDisplayStars = [...palace.minorStars, ...promotedAdjStars];

  const minorMaxX = hasTR ? trLeftLimit - 4 : x + cellW - 8;
  const minorStartY = y + 70;
  let mX = x + 10;
  let mY = minorStartY;
  let rowHasLargeStar = false;

  for (const star of minorDisplayStars) {
    const isTough = star.type === "tough";
    const isLarge = !isTough || ENLARGED_TOUGH_STARS.has(star.name);
    const color = isTough ? theme.toughStar : theme.softStar;
    const fontSize = isLarge ? 28 : 18;
    const fontWeight = isLarge ? 700 : 600;
    const labelW = measureStarWidth(star, fontSize);
    const itemW = labelW + (star.mutagen ? 28 : 8);

    if (mX > x + 10 && mX + itemW > minorMaxX) {
      mX = x + 10;
      mY += rowHasLargeStar ? 34 : 24;
      rowHasLargeStar = false;
    }
    if (isLarge) rowHasLargeStar = true;

    parts.push(renderStarText(mX, mY, star, fontSize, fontWeight, color));
    if (star.mutagen) {
      parts.push(
        renderMutagenBadge(
          mX + labelW + 4,
          mY - (isLarge ? 22 : 16),
          star.mutagen,
          theme,
          isLarge ? 22 : 18,
        ),
      );
    }
    mX += itemW + 6;
  }

  // 3. 身宫 / 来因 / 运限标记位置预计算（避免与左下自化箭头重叠）
  const hasBadges =
    palace.isBodyPalace ||
    palace.isOriginalPalace ||
    (horoscopeMarks && horoscopeMarks.length > 0);
  const badgeY = hasBL ? footerY - 26 - blCount * 32 - 6 : footerY - 26;

  // 4. 第三层小星曜（杂曜，同步放大至 16px，排除已提级显示的天刑/天姚）
  const adjStartY = minorDisplayStars.length > 0 ? mY + 26 : y + 96;
  const adjBottomLimit = hasBadges
    ? badgeY - 10
    : hasBL
      ? footerY - blCount * 32 - 12
      : footerY - 14;
  const adjNames = palace.adjectiveStars
    .filter((s) => !PROMOTED_ADJ_STARS.has(s.name))
    .map((s) => s.name);
  if (adjNames.length > 0) {
    const maxPerRow = hasTR && adjStartY < y + 95 ? 3 : 4;
    for (let row = 0; row < 3; row++) {
      const slice = adjNames.slice(row * maxPerRow, (row + 1) * maxPerRow);
      if (slice.length === 0) break;
      const lineY = adjStartY + row * 21;
      if (lineY > adjBottomLimit) break;
      parts.push(
        `<text x="${x + 10}" y="${lineY}" font-size="16" font-weight="500" fill="${theme.adjStar}">${escapeXml(slice.join("  "))}</text>`,
      );
    }
  }

  // 5. 身宫 / 来因 / 运限叠加标记
  let badgeX = x + 10;
  if (palace.isBodyPalace) {
    const b = renderBadge(badgeX, badgeY, "身宫", theme.bodyBadgeBg);
    parts.push(b.svg);
    badgeX += b.width + 5;
  }
  if (palace.isOriginalPalace) {
    const b = renderBadge(badgeX, badgeY, "来因", theme.originBadgeBg);
    parts.push(b.svg);
    badgeX += b.width + 5;
  }
  if (horoscopeMarks && horoscopeMarks.length > 0) {
    for (const mark of horoscopeMarks) {
      const b = renderBadge(badgeX, badgeY, mark, theme.horoscopeBadgeBg);
      parts.push(b.svg);
      badgeX += b.width + 5;
    }
  }

  // 6. 离心自化（向外箭头）与向心自化（向内指向对宫箭头）
  selfList.forEach((item, idx) => {
    parts.push(
      renderTransformItem(
        item,
        "centrifugal",
        slotInfo.outSlot,
        idx,
        selfList.length,
        x,
        y,
        cellW,
        footerY,
        slotInfo.outVec,
        theme,
        bg,
        slotInfo.outSlot === "TR" ? trTopOffset : 0,
      ),
    );
  });
  oppList.forEach((item, idx) => {
    parts.push(
      renderTransformItem(
        item,
        "centripetal",
        slotInfo.inSlot,
        idx,
        oppList.length,
        x,
        y,
        cellW,
        footerY,
        inVec,
        theme,
        bg,
        slotInfo.inSlot === "TR" ? trTopOffset : 0,
      ),
    );
  });

  // 7. 底部分割线与宫位底栏
  parts.push(
    `<line x1="${x + 6}" y1="${footerY}" x2="${x + cellW - 6}" y2="${footerY}" stroke="${theme.innerBorder}" stroke-width="1" />`,
  );

  // 左下：长生 / 博士 / 将前 / 岁前
  parts.push(
    `<text x="${x + 8}" y="${y + cellH - 22}" font-size="11.5" fill="${theme.muted}">${escapeXml(palace.changsheng12)} · ${escapeXml(palace.boshi12)}</text>`,
  );
  parts.push(
    `<text x="${x + 8}" y="${y + cellH - 7}" font-size="11" fill="${theme.muted}">${escapeXml(palace.jiangqian12)} · ${escapeXml(palace.suiqian12)}</text>`,
  );

  // 中下：宫名 + 大限岁数
  const centerX = x + cellW / 2 + 8;
  parts.push(
    `<text x="${centerX}" y="${y + cellH - 20}" text-anchor="middle" font-size="16" font-weight="700" fill="${theme.palaceName}">${escapeXml(palace.name)}</text>`,
  );
  parts.push(
    `<text x="${centerX}" y="${y + cellH - 6}" text-anchor="middle" font-size="12" font-weight="600" fill="${theme.decadal}">${palace.decadal.range[0]}-${palace.decadal.range[1]}岁</text>`,
  );

  // 右下：宫干支
  parts.push(
    `<text x="${x + cellW - 10}" y="${y + cellH - 14}" text-anchor="end" font-size="17" font-weight="700" fill="${theme.stemBranch}">${escapeXml(palace.stemBranch)}</text>`,
  );

  parts.push("</g>");
  return parts.join("\n");
}

function renderCenterPanel(chart, horoscope, x, y, w, h, theme) {
  const b = chart.basicInfo;
  const cx = x + w / 2;
  const parts = [];

  parts.push(`<g data-section="center-info">`);
  parts.push(
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${theme.centerBg}" stroke="${theme.border}" stroke-width="1.6" />`,
  );

  let curY = y + 42;
  parts.push(
    `<text x="${cx}" y="${curY}" text-anchor="middle" font-size="26" font-weight="700" fill="${theme.title}">紫微斗数命盘</text>`,
  );

  curY += 30;
  parts.push(
    `<text x="${cx}" y="${curY}" text-anchor="middle" font-size="16" font-weight="600" fill="${theme.stemBranch}">${escapeXml(b.name)} · ${escapeXml(b.gender)} · ${escapeXml(b.fiveElementsClass)}</text>`,
  );

  curY += 16;
  parts.push(
    `<line x1="${x + 32}" y1="${curY}" x2="${x + w - 32}" y2="${curY}" stroke="${theme.innerBorder}" stroke-width="1" />`,
  );

  const originPalaceObj = chart.palaces.find((p) => p.isOriginalPalace);
  const originLabel = originPalaceObj
    ? `${originPalaceObj.stemBranch}（${originPalaceObj.name.endsWith("宫") ? originPalaceObj.name : `${originPalaceObj.name}宫`}）`
    : b.originalPalace || "—";

  const infoLines = [
    { text: `阳历：${b.solarDate} ${b.time}（${b.timeRange}）` },
    { text: `农历：${b.lunarDate}` },
    { text: `四柱：${b.fourPillars}` },
    { text: `命宫：${b.soulPalace}   身宫：${b.bodyPalace}` },
    { text: `来因宫：${originLabel}`, color: theme.originBadgeBg, weight: 700 },
    { text: `命主：${b.soulStar}   身主：${b.bodyStar}   生肖：${b.zodiac}   星座：${b.sign}` },
    {
      text: `配置：${b.config.algorithm === "zhongzhou" ? "中州派" : "全书默认"} · 盘式:${b.astroType} · 换年:${b.config.yearDivide}`,
    },
  ];

  curY += 28;
  for (const line of infoLines) {
    const fill = line.color || theme.text;
    const weightAttr = line.weight ? ` font-weight="${line.weight}"` : "";
    parts.push(
      `<text x="${x + 32}" y="${curY}" font-size="15"${weightAttr} fill="${fill}">${escapeXml(line.text)}</text>`,
    );
    curY += 26;
  }

  // 生年四化行（ABCD 能量标识）
  curY += 8;
  parts.push(
    `<text x="${x + 32}" y="${curY}" font-size="15" font-weight="700" fill="${theme.title}">生年四化：</text>`,
  );
  let mx = x + 114;
  for (const m of ["禄", "权", "科", "忌"]) {
    const item = chart.birthMutagens[m];
    if (!item) continue;
    parts.push(renderMutagenBadge(mx, curY - 16, m, theme, 22));
    parts.push(
      `<text x="${mx + 27}" y="${curY}" font-size="15" font-weight="600" fill="${theme.text}">${escapeXml(item.star)}</text>`,
    );
    mx += 92;
  }

  // 四化能量与自化箭头图例
  curY += 28;
  parts.push(
    `<text x="${x + 32}" y="${curY}" font-size="12.5" fill="${theme.muted}">能量代码：A 禄 · B 权 · C 科 · D 忌（实心方标=生年，圆标+箭头=自化）</text>`,
  );
  curY += 20;
  parts.push(
    `<text x="${x + 32}" y="${curY}" font-size="12.5" fill="${theme.muted}">自化箭头：向外箭头=离心自化（本宫） · 向内指向对宫=向心自化（视同）</text>`,
  );

  // 可选运限叠加信息
  if (horoscope) {
    curY += 20;
    parts.push(
      `<line x1="${x + 32}" y1="${curY}" x2="${x + w - 32}" y2="${curY}" stroke="${theme.innerBorder}" stroke-width="1" />`,
    );
    curY += 26;
    parts.push(
      `<text x="${x + 32}" y="${curY}" font-size="15" font-weight="700" fill="${theme.horoscopeBadgeBg}">运限快照：${escapeXml(horoscope.targetSolarDate)}（虚岁 ${horoscope.nominalAge} 岁）</text>`,
    );
    curY += 24;
    const dMut = horoscope.decadal.mutagens
      .map((m) => `${getMutagenCode(m.mutagen)}:${m.star}`)
      .join(" ");
    parts.push(
      `<text x="${x + 32}" y="${curY}" font-size="13.5" fill="${theme.text}">大限：${escapeXml(horoscope.decadal.stemBranch)} 叠${escapeXml(horoscope.decadal.originPalace)} | ${escapeXml(dMut)}</text>`,
    );
    curY += 22;
    const yMut = horoscope.yearly.mutagens
      .map((m) => `${getMutagenCode(m.mutagen)}:${m.star}`)
      .join(" ");
    parts.push(
      `<text x="${x + 32}" y="${curY}" font-size="13.5" fill="${theme.text}">流年：${escapeXml(horoscope.yearly.stemBranch)} 叠${escapeXml(horoscope.yearly.originPalace)} | ${escapeXml(yMut)}</text>`,
    );
    curY += 22;
    parts.push(
      `<text x="${x + 32}" y="${curY}" font-size="13" fill="${theme.muted}">小限：${escapeXml(horoscope.age.stemBranch)} 叠${escapeXml(horoscope.age.originPalace)} · 流月：${escapeXml(horoscope.monthly.stemBranch)} 叠${escapeXml(horoscope.monthly.originPalace)}</text>`,
    );
  }

  parts.push(
    `<text x="${cx}" y="${y + h - 16}" text-anchor="middle" font-size="12" fill="${theme.muted}">Powered by iztro · Ziwei Doushu MCP</text>`,
  );

  parts.push("</g>");
  return parts.join("\n");
}

/**
 * 渲染完整 4×4 紫微命盘 SVG
 */
function renderChartSvg(input) {
  const themeName = input.theme && THEMES[input.theme] ? input.theme : "classic";
  const theme = THEMES[themeName];

  const chart = generateChart({ ...input, includeDecadalList: false });
  const horoscope = input.targetDate ? getHoroscope(input) : null;

  const pad = 16;
  const cellW = 304;
  const cellH = 264;
  const totalW = pad * 2 + cellW * 4;
  const totalH = pad * 2 + cellH * 4;

  // 收集运限落宫标记
  const marksByIndex = {};
  if (horoscope) {
    const addMark = (idx, label) => {
      if (!marksByIndex[idx]) marksByIndex[idx] = [];
      marksByIndex[idx].push(label);
    };
    addMark(horoscope.decadal.palaceIndex, "大限");
    addMark(horoscope.yearly.palaceIndex, "流年");
    addMark(horoscope.age.palaceIndex, "小限");
  }

  const cellsSvg = chart.palaces
    .map((p) => {
      const pos = GRID_POSITIONS[p.index];
      const cx = pad + pos.col * cellW;
      const cy = pad + pos.row * cellH;
      return renderPalaceCell(p, cx, cy, cellW, cellH, theme, marksByIndex[p.index]);
    })
    .join("\n");

  const centerSvg = renderCenterPanel(
    chart,
    horoscope,
    pad + cellW,
    pad + cellH,
    cellW * 2,
    cellH * 2,
    theme,
  );

  const svg = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" font-family="PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC, sans-serif">`,
    `<rect x="0" y="0" width="${totalW}" height="${totalH}" fill="${theme.bg}" />`,
    cellsSvg,
    centerSvg,
    `</svg>`,
  ].join("\n");

  let savedPath = null;
  if (input.outputPath) {
    const resolved = path.resolve(input.outputPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, svg, "utf8");
    savedPath = resolved;
  }

  return {
    chartId: chart.chartId,
    theme: themeName,
    width: totalW,
    height: totalH,
    ...(savedPath ? { savedPath } : {}),
    svg,
  };
}

module.exports = {
  THEMES,
  GRID_POSITIONS,
  MUTAGEN_CODE,
  PALACE_ARROW_SLOTS,
  renderChartSvg,
};

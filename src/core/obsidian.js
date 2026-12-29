/**
 * Obsidian baziwei 知识库读写模块（零外部依赖）
 *
 * 安全原则：
 * 1. 所有路径解析均严格限制在 vaultRoot 目录内，防止路径穿越。
 * 2. 永不修改或覆盖已有笔记：saveAnalysisNote 仅使用 wx 独占创建新文件，重名自动追加序号。
 * 3. 检索自动跳过 .obsidian / .trash / _assets 等非笔记目录。
 */

const fs = require("fs");
const path = require("path");

const DEFAULT_VAULT_PATH = "/Users/davidlu/Desktop/baziwei/baziwei";
const SKIP_DIRS = new Set([".obsidian", ".trash", "_assets", ".git", "node_modules"]);

const DEFAULT_OUTPUT_FOLDER = "双轨解盘";
const DEFAULT_SVG_ASSET_FOLDER = "_assets/双轨解盘";

function getVaultRoot(customRoot) {
  const root = customRoot || process.env.OBSIDIAN_VAULT_PATH || DEFAULT_VAULT_PATH;
  return path.resolve(root);
}

function assertVaultExists(vaultRoot) {
  let stat;
  try {
    stat = fs.statSync(vaultRoot);
  } catch {
    throw new Error(`Obsidian 仓库目录不存在: ${vaultRoot}（可通过 OBSIDIAN_VAULT_PATH 环境变量指定）`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`Obsidian 仓库路径不是目录: ${vaultRoot}`);
  }
}

/**
 * 将相对路径安全解析到 vaultRoot 内
 */
function resolveInsideVault(vaultRoot, relativePath) {
  const cleaned = String(relativePath || "").trim().replace(/\\/g, "/");
  if (!cleaned) {
    throw new Error("路径不能为空");
  }
  const normalized = path.posix.normalize(cleaned).replace(/^\/+/, "");
  const resolved = path.resolve(vaultRoot, normalized);
  const rootPrefix = vaultRoot.endsWith(path.sep) ? vaultRoot : vaultRoot + path.sep;
  if (resolved !== vaultRoot && !resolved.startsWith(rootPrefix)) {
    throw new Error(`非法路径，禁止访问仓库外部: ${relativePath}`);
  }
  return resolved;
}

/**
 * 轻量解析 YAML frontmatter（不引入第三方 YAML 库）
 */
function parseFrontmatter(raw) {
  if (!raw.startsWith("---")) {
    return { frontmatter: {}, body: raw };
  }
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatter: {}, body: raw };
  }
  const yamlBlock = match[1];
  const body = match[2];
  const frontmatter = {};
  let currentKey = null;

  for (const line of yamlBlock.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    // 列表项
    if (/^-\s+/.test(trimmed) && currentKey) {
      const val = trimmed.replace(/^-\s+/, "").replace(/^["']|["']$/g, "");
      if (!Array.isArray(frontmatter[currentKey])) {
        frontmatter[currentKey] = [];
      }
      frontmatter[currentKey].push(val);
      continue;
    }

    const kvMatch = line.match(/^([^:#]+):\s*(.*)$/);
    if (kvMatch) {
      const key = kvMatch[1].trim();
      const value = kvMatch[2].trim();
      currentKey = key;
      if (value === "") {
        frontmatter[key] = [];
      } else if (value.startsWith("[") && value.endsWith("]")) {
        frontmatter[key] = value
          .slice(1, -1)
          .split(",")
          .map((s) => s.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
      } else {
        frontmatter[key] = value.replace(/^["']|["']$/g, "");
      }
    }
  }

  return { frontmatter, body };
}

/**
 * 根据相对路径判断分类与流派标签
 */
function classifyNote(relPath) {
  const p = relPath.replace(/\\/g, "/");
  let category = "其他";
  if (p.startsWith("八字/")) category = "八字";
  else if (p.startsWith("紫微斗数/")) category = "紫微斗数";
  else if (p.startsWith("风水/")) category = "风水";
  else if (p.startsWith("双轨解盘/")) category = "双轨解盘";

  let lineage = "通用";
  let lineageRank = 3; // 数字越小优先级越高

  if (
    p.includes("钦天门蔡明宏老师") ||
    p.includes("钦天门陈小飞老师") ||
    p.includes("钦天") ||
    p.includes("欽天") ||
    p.startsWith("紫微斗数/四化/")
  ) {
    lineage = "钦天四化";
    lineageRank = 1;
  } else if (p.startsWith("双轨解盘/")) {
    lineage = "双轨解盘";
    lineageRank = 1;
  } else if (p.startsWith("八字/")) {
    lineage = p.includes("自测命例") ? "八字命例" : "八字";
    lineageRank = 1;
  } else if (p.startsWith("风水/")) {
    lineage = "玄空飞星";
    lineageRank = 1;
  } else if (p.includes("四化飞星梁若瑜老师") || p.includes("飞星———网络")) {
    lineage = "飞星派(补充)";
    lineageRank = 2;
  } else if (p.includes("中州派老易笔记")) {
    lineage = "中州派(补充)";
    lineageRank = 2;
  } else if (p.includes("文墨天机时空的逻辑讲座笔记")) {
    lineage = "文墨讲座(补充)";
    lineageRank = 2;
  } else if (p.includes("斗数人生") || p.includes("案例摘录")) {
    lineage = "命例库";
    lineageRank = 2;
  }

  return { category, lineage, lineageRank };
}

/**
 * 递归列出仓库内所有 Markdown 笔记相对路径
 */
function listMarkdownFiles(vaultRoot, dir = vaultRoot, results = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      listMarkdownFiles(vaultRoot, path.join(dir, entry.name), results);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      const fullPath = path.join(dir, entry.name);
      const relPath = path.relative(vaultRoot, fullPath).replace(/\\/g, "/");
      results.push({ fullPath, relPath });
    }
  }
  return results;
}

/**
 * 生成关键词命中位置周围的摘要
 */
function extractSnippet(body, terms, maxLen = 220) {
  const flat = body.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const lower = flat.toLowerCase();

  let firstIdx = -1;
  for (const term of terms) {
    const idx = lower.indexOf(term.toLowerCase());
    if (idx !== -1 && (firstIdx === -1 || idx < firstIdx)) {
      firstIdx = idx;
    }
  }

  if (firstIdx === -1) {
    return flat.slice(0, maxLen) + (flat.length > maxLen ? "…" : "");
  }

  const start = Math.max(0, firstIdx - 60);
  const end = Math.min(flat.length, start + maxLen);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < flat.length ? "…" : "";
  return prefix + flat.slice(start, end) + suffix;
}

function toWikiLink(relPath) {
  return `[[${relPath.replace(/\.md$/i, "")}]]`;
}

/**
 * 按关键词/分类/流派检索 Obsidian 笔记
 */
function searchNotes(options = {}) {
  const {
    query = "",
    category = "all",
    subfolder = "",
    lineage = "",
    prioritizeQintian = true,
    limit = 10,
    vaultPath,
  } = options;

  const vaultRoot = getVaultRoot(vaultPath);
  assertVaultExists(vaultRoot);

  const clampedLimit = Math.min(Math.max(Number(limit) || 10, 1), 30);
  const terms = String(query || "")
    .trim()
    .split(/[\s,，、;；]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (terms.length === 0 && !subfolder && !lineage && category === "all") {
    throw new Error("请至少提供 query、category、subfolder 或 lineage 中的一项筛选条件");
  }

  const files = listMarkdownFiles(vaultRoot);
  const matches = [];
  const subfolderLower = String(subfolder || "").trim().toLowerCase();
  const lineageLower = String(lineage || "").trim().toLowerCase();

  for (const file of files) {
    const info = classifyNote(file.relPath);
    if (category && category !== "all" && info.category !== category) continue;
    if (subfolderLower && !file.relPath.toLowerCase().includes(subfolderLower)) continue;
    if (lineageLower && !info.lineage.toLowerCase().includes(lineageLower)) continue;

    const raw = fs.readFileSync(file.fullPath, "utf8");
    const { frontmatter, body } = parseFrontmatter(raw);
    const title = String(
      frontmatter.title || path.basename(file.relPath, path.extname(file.relPath)),
    );
    const tags = Array.isArray(frontmatter.tags)
      ? frontmatter.tags
      : frontmatter.tags
        ? [String(frontmatter.tags)]
        : [];

    let score = 0;
    let matchedTerms = 0;
    const titleLower = title.toLowerCase();
    const pathLower = file.relPath.toLowerCase();
    const bodyLower = body.toLowerCase();
    const tagsLower = tags.join(" ").toLowerCase();

    if (terms.length > 0) {
      for (const term of terms) {
        const tl = term.toLowerCase();
        let termScore = 0;
        if (titleLower === tl) termScore += 30;
        else if (titleLower.includes(tl)) termScore += 16;

        if (pathLower.includes(tl)) termScore += 8;
        if (tagsLower.includes(tl)) termScore += 6;

        // 统计正文命中次数（封顶 10 次避免超长文档刷分）
        let count = 0;
        let idx = 0;
        while (count < 10 && (idx = bodyLower.indexOf(tl, idx)) !== -1) {
          count += 1;
          idx += tl.length;
        }
        if (count > 0) termScore += 3 + count * 1.5;

        if (termScore > 0) {
          matchedTerms += 1;
          score += termScore;
        }
      }

      if (matchedTerms === 0) continue;
      // 多关键词全部命中给予加成
      if (terms.length > 1 && matchedTerms === terms.length) {
        score += 12;
      }
    } else {
      // 无关键词纯筛选
      score = 10;
    }

    // 默认流派优先级：钦天四化（及八字/风水/双轨解盘）优先于补充流派
    if (prioritizeQintian) {
      if (info.lineageRank === 1) score += 6;
      else if (info.lineageRank === 2) score += 2;
    }

    matches.push({
      title,
      relativePath: file.relPath,
      wikiLink: toWikiLink(file.relPath),
      category: info.category,
      lineage: info.lineage,
      lineageRank: info.lineageRank,
      tags,
      score: Math.round(score * 10) / 10,
      matchedTerms,
      totalTerms: terms.length,
      snippet: extractSnippet(body, terms),
    });
  }

  matches.sort((a, b) => {
    if (b.matchedTerms !== a.matchedTerms) return b.matchedTerms - a.matchedTerms;
    if (b.score !== a.score) return b.score - a.score;
    return a.lineageRank - b.lineageRank;
  });

  return {
    vaultPath: vaultRoot,
    totalScanned: files.length,
    totalMatched: matches.length,
    prioritizeQintian,
    results: matches.slice(0, clampedLimit),
  };
}

/**
 * 读取单篇笔记完整内容（支持相对路径或 [[wikilink]] 形式）
 */
function readNote(options = {}) {
  const { relativePath, maxChars = 12000, vaultPath } = options;
  const vaultRoot = getVaultRoot(vaultPath);
  assertVaultExists(vaultRoot);

  let target = String(relativePath || "").trim();
  // 兼容 [[...]] 双向链接输入
  target = target.replace(/^\[\[/, "").replace(/\]\]$/, "").split("|")[0].trim();
  if (!target) {
    throw new Error("请提供 relativePath");
  }
  if (!target.toLowerCase().endsWith(".md")) {
    target += ".md";
  }

  const fullPath = resolveInsideVault(vaultRoot, target);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`未找到笔记: ${target}`);
  }
  const stat = fs.statSync(fullPath);
  if (!stat.isFile()) {
    throw new Error(`目标不是文件: ${target}`);
  }

  const raw = fs.readFileSync(fullPath, "utf8");
  const { frontmatter, body } = parseFrontmatter(raw);
  const relPath = path.relative(vaultRoot, fullPath).replace(/\\/g, "/");
  const info = classifyNote(relPath);
  const title = String(frontmatter.title || path.basename(relPath, ".md"));
  const safeMax = Math.max(500, Math.min(Number(maxChars) || 12000, 50000));
  const truncated = body.length > safeMax;

  return {
    title,
    relativePath: relPath,
    wikiLink: toWikiLink(relPath),
    category: info.category,
    lineage: info.lineage,
    frontmatter,
    totalChars: body.length,
    truncated,
    content: truncated ? body.slice(0, safeMax) + "\n\n…（内容过长，已截断；可增大 maxChars 读取全文）" : body,
  };
}

/**
 * 清理文件名中的非法字符
 */
function sanitizeFileName(name) {
  return String(name || "")
    .trim()
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .slice(0, 120) || "未命名解盘";
}

/**
 * 以独占创建模式（wx）写入新文件；若重名则自动追加 -2、-3…，确保绝不覆盖已有文件
 */
function writeNewFileExclusive(dir, baseName, ext, content) {
  fs.mkdirSync(dir, { recursive: true });
  const safeBase = sanitizeFileName(baseName);
  let candidate = path.join(dir, `${safeBase}${ext}`);
  let suffix = 2;

  while (true) {
    try {
      fs.writeFileSync(candidate, content, { encoding: "utf8", flag: "wx" });
      return candidate;
    } catch (err) {
      if (err && err.code === "EEXIST") {
        candidate = path.join(dir, `${safeBase}-${suffix}${ext}`);
        suffix += 1;
        if (suffix > 999) {
          throw new Error(`同名文件过多，无法创建: ${safeBase}${ext}`);
        }
        continue;
      }
      throw err;
    }
  }
}

/**
 * 仅新增写入双轨解盘报告与可选 SVG 命盘图（严格禁止修改或覆盖已有笔记）
 */
function saveAnalysisNote(options = {}) {
  const {
    title,
    content,
    folder = DEFAULT_OUTPUT_FOLDER,
    tags = [],
    svgContent,
    svgSourcePath,
    references = [],
    vaultPath,
  } = options;

  if (!title || !String(title).trim()) {
    throw new Error("请提供报告标题 title");
  }
  if (!content || !String(content).trim()) {
    throw new Error("请提供报告正文 content");
  }

  const vaultRoot = getVaultRoot(vaultPath);
  assertVaultExists(vaultRoot);

  const safeFolder = String(folder || DEFAULT_OUTPUT_FOLDER).trim().replace(/^\/+|\/+$/g, "");
  const targetDir = resolveInsideVault(vaultRoot, safeFolder);

  // 可选：保存 SVG 命盘到 _assets/双轨解盘/
  let rawSvg = svgContent ? String(svgContent) : null;
  if (!rawSvg && svgSourcePath) {
    const absSrc = path.resolve(String(svgSourcePath));
    if (!fs.existsSync(absSrc)) {
      throw new Error(`SVG 源文件不存在: ${svgSourcePath}`);
    }
    rawSvg = fs.readFileSync(absSrc, "utf8");
  }

  let savedSvgPath = null;
  let relativeSvgPath = null;
  if (rawSvg) {
    const svgDir = resolveInsideVault(vaultRoot, DEFAULT_SVG_ASSET_FOLDER);
    savedSvgPath = writeNewFileExclusive(svgDir, title, ".svg", rawSvg);
    relativeSvgPath = path.relative(vaultRoot, savedSvgPath).replace(/\\/g, "/");
  }

  // 组装 YAML frontmatter
  const mergedTags = Array.from(
    new Set(["双轨解盘", "bazi-ziwei-dual", ...(Array.isArray(tags) ? tags : [])].filter(Boolean)),
  );
  const createdAt = new Date().toISOString().slice(0, 19).replace("T", " ");
  const cleanTitle = String(title).trim();

  const frontmatterLines = [
    "---",
    `title: "${cleanTitle.replace(/"/g, '\\"')}"`,
    `created: "${createdAt}"`,
    `source: bazi-ziwei-dual`,
    `lineage_default: 钦天四化`,
    "tags:",
    ...mergedTags.map((t) => `  - ${t}`),
    "---",
    "",
  ];

  const sections = [frontmatterLines.join("\n")];

  if (relativeSvgPath) {
    sections.push(`## 命盘图\n\n![[${relativeSvgPath}]]\n`);
  }

  sections.push(String(content).trim() + "\n");

  if (Array.isArray(references) && references.length > 0) {
    const refLines = references
      .map((r) => String(r || "").trim())
      .filter(Boolean)
      .map((r) => {
        const link = r.startsWith("[[") ? r : toWikiLink(r);
        return `- ${link}`;
      });
    if (refLines.length > 0) {
      sections.push(`\n## 参考笔记\n\n${refLines.join("\n")}\n`);
    }
  }

  const finalMarkdown = sections.join("\n");
  const savedNotePath = writeNewFileExclusive(targetDir, cleanTitle, ".md", finalMarkdown);
  const relativeNotePath = path.relative(vaultRoot, savedNotePath).replace(/\\/g, "/");

  return {
    vaultPath: vaultRoot,
    folder: safeFolder,
    savedNotePath,
    relativeNotePath,
    wikiLink: toWikiLink(relativeNotePath),
    savedSvgPath,
    relativeSvgPath,
  };
}

module.exports = {
  DEFAULT_VAULT_PATH,
  DEFAULT_OUTPUT_FOLDER,
  DEFAULT_SVG_ASSET_FOLDER,
  getVaultRoot,
  parseFrontmatter,
  classifyNote,
  searchNotes,
  readNote,
  saveAnalysisNote,
};

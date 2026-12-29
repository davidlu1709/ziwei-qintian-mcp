const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  searchNotes,
  readNote,
  saveAnalysisNote,
  parseFrontmatter,
  classifyNote,
} = require("../src/core/obsidian.js");
const { dispatchTool } = require("../src/mcp/server.js");

function createTempVault() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "baziwei-test-"));
  const write = (rel, content) => {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  };

  write(
    "紫微斗数/钦天门蔡明宏老师/自化忌精讲.md",
    "---\ntitle: 自化忌精讲\ntags:\n  - 钦天四化\n  - 自化\n---\n\n本宫离心自化忌与对宫向心自化忌是时间应数关键，兼看飞宫。",
  );
  write(
    "紫微斗数/中州派老易笔记/自化与飞星补充.md",
    "---\ntitle: 自化与飞星补充\ntags:\n  - 中州派\n---\n\n中州派补充讨论自化忌与三方四正的交互关系。",
  );
  write(
    "八字/八字学习笔记.md",
    "---\ntitle: 八字学习笔记\ntags: [八字, 财库]\n---\n\n辰为水库，未为木库，戌为火库，丑为金库。",
  );
  write(
    "风水/玄空飞星入门.md",
    "---\ntitle: 玄空飞星入门\n---\n\n九宫飞星排盘与当旺生星。",
  );
  // 应被跳过
  write(".obsidian/workspace.json", "{}");
  write("_assets/ignore.md", "自化忌 应该被忽略");

  return dir;
}

test("parseFrontmatter parses YAML scalars and lists", () => {
  const parsed = parseFrontmatter(
    '---\ntitle: "测试标题"\ntags:\n  - 标签A\n  - 标签B\n---\n\n正文内容',
  );
  assert.equal(parsed.frontmatter.title, "测试标题");
  assert.deepEqual(parsed.frontmatter.tags, ["标签A", "标签B"]);
  assert.equal(parsed.body.trim(), "正文内容");
});

test("classifyNote labels 钦天四化 as rank 1 and 中州派 as rank 2", () => {
  const qt = classifyNote("紫微斗数/钦天门蔡明宏老师/笔记.md");
  const zz = classifyNote("紫微斗数/中州派老易笔记/笔记.md");
  const fsNote = classifyNote("风水/玄空飞星.md");
  assert.equal(qt.lineage, "钦天四化");
  assert.equal(qt.lineageRank, 1);
  assert.equal(zz.lineage, "中州派(补充)");
  assert.equal(zz.lineageRank, 2);
  assert.equal(fsNote.category, "风水");
});

test("searchNotes prioritizes 钦天四化 notes and skips _assets/.obsidian", () => {
  const vaultPath = createTempVault();
  try {
    const res = searchNotes({ query: "自化忌", vaultPath });
    assert.equal(res.totalScanned, 4);
    assert.equal(res.totalMatched, 2);
    assert.equal(res.results[0].lineage, "钦天四化");
    assert.equal(res.results[1].lineage, "中州派(补充)");
  } finally {
    fs.rmSync(vaultPath, { recursive: true, force: true });
  }
});

test("readNote supports wikilink format and blocks path traversal", () => {
  const vaultPath = createTempVault();
  try {
    const note = readNote({ relativePath: "[[八字/八字学习笔记]]", vaultPath });
    assert.equal(note.title, "八字学习笔记");
    assert.match(note.content, /辰为水库/);

    assert.throws(
      () => readNote({ relativePath: "../../etc/passwd", vaultPath }),
      /非法路径|未找到/,
    );
  } finally {
    fs.rmSync(vaultPath, { recursive: true, force: true });
  }
});

test("saveAnalysisNote creates new note + SVG and NEVER overwrites existing files", () => {
  const vaultPath = createTempVault();
  try {
    const originalNotePath = path.join(vaultPath, "八字/八字学习笔记.md");
    const originalBefore = fs.readFileSync(originalNotePath, "utf8");

    const first = saveAnalysisNote({
      title: "张三 2026 双轨解盘",
      content: "### 核心结论\n\n双轨强共振。",
      svgContent: "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
      references: ["紫微斗数/钦天门蔡明宏老师/自化忌精讲.md"],
      tags: ["测试"],
      vaultPath,
    });

    assert.equal(fs.existsSync(first.savedNotePath), true);
    assert.equal(fs.existsSync(first.savedSvgPath), true);
    const savedMd = fs.readFileSync(first.savedNotePath, "utf8");
    assert.match(savedMd, /!\[\[_assets\/双轨解盘\//);
    assert.match(savedMd, /\[\[紫微斗数\/钦天门蔡明宏老师\/自化忌精讲\]\]/);
    assert.match(savedMd, /lineage_default: 钦天四化/);

    // 同名再次保存应自动追加 -2，绝不覆盖第一次结果
    const second = saveAnalysisNote({
      title: "张三 2026 双轨解盘",
      content: "第二次版本",
      vaultPath,
    });
    assert.notEqual(second.savedNotePath, first.savedNotePath);
    assert.match(second.relativeNotePath, /-2\.md$/);

    // 验证已有原笔记完全未被修改
    assert.equal(fs.readFileSync(originalNotePath, "utf8"), originalBefore);

    // 尝试向已有原笔记同名保存也绝不覆盖
    const noOverwrite = saveAnalysisNote({
      title: "八字学习笔记",
      content: "新解盘",
      folder: "八字",
      vaultPath,
    });
    assert.match(noOverwrite.relativeNotePath, /八字学习笔记-2\.md$/);
    assert.equal(fs.readFileSync(originalNotePath, "utf8"), originalBefore);
  } finally {
    fs.rmSync(vaultPath, { recursive: true, force: true });
  }
});

test("MCP dispatchTool wires search_notes and read_note", () => {
  const vaultPath = createTempVault();
  const prev = process.env.OBSIDIAN_VAULT_PATH;
  process.env.OBSIDIAN_VAULT_PATH = vaultPath;
  try {
    const searchRes = dispatchTool("search_notes", { query: "玄空", category: "风水" });
    const parsedSearch = JSON.parse(searchRes.content[0].text);
    assert.equal(parsedSearch.totalMatched, 1);

    const readRes = dispatchTool("read_note", {
      relativePath: parsedSearch.results[0].relativePath,
    });
    const parsedRead = JSON.parse(readRes.content[0].text);
    assert.match(parsedRead.content, /九宫飞星/);
  } finally {
    if (prev === undefined) delete process.env.OBSIDIAN_VAULT_PATH;
    else process.env.OBSIDIAN_VAULT_PATH = prev;
    fs.rmSync(vaultPath, { recursive: true, force: true });
  }
});

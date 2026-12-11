# 紫微斗数 MCP + 钦天四化 Skill 一体化套件

基于开源紫微斗数排盘引擎 [`iztro`](https://github.com/SylarLong/iztro) 构建的 **MCP（Model Context Protocol）排盘服务、独立 CLI 工具、钦天四化 4×4 SVG 命盘渲染器** 与 **钦天四化解读 Skill** 一体化整合版本。

- **精准计算（MCP / CLI）**：本命盘、运限盘（大限/小限/流年/流月/流日/流时）、三方四正、夹宫、宫干飞星四化、本宫自化与对宫视同自化、双盘合盘对照，零硬编码、零随机打分。
- **钦天四化 4×4 传统命盘图（SVG）**：固定默认大字高清布局，内置 ABCD 四化能量标识、方格内离心向外箭头与向心指对宫箭头、中宫醒目来因宫。
- **方法论解读（Skill）**：内置 `skills/qintian-sihua/`，包含 13 篇钦天四化方法论参考文档与十天干四化曜表，直接联动 `ziwei-doushu` MCP 自动排盘并给出可追溯的结构化解读。

---

## 目录结构

```text
.
├── src/
│   ├── index.js               # MCP Server 入口（Stdio Transport）
│   ├── cli.js                 # 独立命令行工具
│   ├── core/
│   │   ├── engine.js          # 基于 iztro 的核心排盘 / 运限 / 飞星 / 合盘引擎
│   │   ├── formatter.js       # Markdown 格式化输出
│   │   └── svg-renderer.js    # 4×4 传统命盘 SVG 渲染器（钦天四化默认样式）
│   └── mcp/
│       ├── server.js          # MCP 工具调度
│       └── schemas.js         # MCP 工具 JSON Schema 定义
├── skills/
│   └── qintian-sihua/         # 钦天四化紫微斗数解读 Skill（含 17 篇 references）
├── test/
│   └── engine.test.js         # 12 项核心规则、SVG 渲染、CLI 与 MCP 端到端测试
├── package.json
└── README.md
```

---

## 核心特性

### 1. MCP 工具一览（`ziwei-doushu`）

| 工具名 | 功能 |
| --- | --- |
| `generate_chart` | 生成本命盘（阳历/农历、闰月、早晚子时、全书/中州流派、天/地/人盘、自定义四化、完整十二宫星曜/亮度/生年四化/十二神/本宫自化/对宫视同自化/十二大限） |
| `get_horoscope` | 查询指定日期的**大限、小限（虚岁）、流年、流月、流日、流时**落宫、叠宫映射、运限四化落宫、流曜分布，及可选十年流年/全年流月列表 |
| `analyze_palace` | 查询任意宫位或星曜所在宫位的**三方四正、前后夹宫、空宫借星、本宫宫干飞星四化、他宫飞入四化**，支持本命及各层运限宫位 |
| `compare_charts` | 双盘合盘对照：十二地支同宫叠宫、关键宫位互落、双方核心宫位宫干互飞四化 |
| `render_chart_svg` | 渲染传统 4×4 方格紫微命盘 SVG（支持 `classic` / `paper` / `dark` 主题，可选叠加运限日期并导出文件） |

### 2. 默认 4×4 命盘 SVG 视觉规范

- **能量代码统一采用 ABCD**：`A = 禄（绿）`、`B = 权（红）`、`C = 科（蓝）`、`D = 忌（紫）`（实心方标为生年四化，空心圆标 + 箭头为自化）。
- **方格内自化箭头**：
  - **离心自化（本宫自化）**：在方格靠外缘位置绘制**向外**彩色矢量箭头 + 圆标 `A/B/C/D` + `20px` 粗体星名。
  - **向心自化（对宫视同自化）**：在方格靠中宫内缘位置绘制**向内、沿几何连线直指对宫**的矢量箭头 + 圆标 `A/B/C/D` + `20px` 粗体星名。
- **字号层级清晰**：
  - 红色主星、蓝色辅星（左辅/右弼/文昌/文曲/天魁/天钺/禄存/天马）以及**擎羊、陀罗、天刑、天姚、地空、地劫**统一以 `28px` 粗体突出显示（亮度 `13px` 紧随其后）。
  - 火星、铃星为 `18px`；第三层杂曜放大至 `16px`；空宫留白不写“空宫”二字。
- **中宫摘要**：包含阳历/农历、四柱、命宫/身宫、青绿色粗体**来因宫（含所属宫位）**、生年四化 ABCD、图例说明及可选运限快照。

### 3. 配套钦天四化解读 Skill（`skills/qintian-sihua/`）

- 完整收录 13 篇钦天四化方法论（宫象星三合一、立太极、生年四化、飞宫四化、自化与视同自化、落宫解象、隐藏宫职、化忌六内六外、双象组合、寿元、单星论、平衡学、来因与姻缘）及十天干四化表、考证补全。
- 提供出生年月日时与性别时，自动优先调用 `ziwei-doushu` MCP 精准排盘与飞星；也支持文字盘/排盘图双轨核对流程。

---

## 快速开始

### 1. 安装依赖（Node.js >= 18）

```bash
git clone https://github.com/davidlu1709/ziwei-qintian-mcp.git
cd ziwei-qintian-mcp
npm install
```

### 2. 配置 MCP Server

在你的 AI 客户端（Antigravity / Claude Desktop / Cursor / Claude Code 等）的 MCP 配置中加入：

```json
{
  "mcpServers": {
    "ziwei-doushu": {
      "command": "node",
      "args": ["/path/to/ziwei-qintian-mcp/src/index.js"]
    }
  }
}
```

> 请将 `/path/to/ziwei-qintian-mcp/src/index.js` 替换为你本机实际的项目绝对路径。

### 3. 安装钦天四化 Skill

将仓库中的 `skills/qintian-sihua` 目录复制到你的 Agent 技能目录即可：

```bash
# 例如 Antigravity / Gemini Agent
cp -R skills/qintian-sihua ~/.gemini/config/skills/qintian-sihua

# 或 WorkBuddy / 其他兼容 SKILL.md 的客户端
cp -R skills/qintian-sihua ~/.workbuddy/skills/qintian-sihua
```

### 4. 独立 CLI 用法（不依赖 MCP）

```bash
# 排本命盘（默认输出易读 Markdown，加 --json 输出结构化 JSON）
node src/cli.js chart --date 2000-08-16 --time 04:00 --gender 男

# 农历 + 中州派排盘
node src/cli.js chart --date 2000-07-17 --time 寅时 --gender 男 --lunar --school zhongzhou

# 查大限/流年/流月运限
node src/cli.js horoscope --date 1995-05-12 --time 14:30 --gender 女 --target 2026-12-11 --yearly --monthly

# 查指定宫位三方四正与宫干飞星四化
node src/cli.js palace --date 1995-05-12 --time 14:30 --gender 女 --palace 夫妻

# 导出默认大字版 4×4 钦天四化风格 SVG 命盘图（支持 classic / paper / dark）
node src/cli.js svg --date 1968-11-29 --time 丑时 --gender 男 --out ./chart.svg --theme classic
```

### 5. 运行测试与代码检查

```bash
npm test
npm run lint
```

---

## 致谢与免责声明

- 核心排盘引擎基于开源项目 [`iztro`](https://github.com/SylarLong/iztro)（MIT License）。
- 项目初始结构参考自 [`SiwuXue/ziwei-mcp`](https://github.com/SiwuXue/ziwei-mcp)（MIT License），本版本基于 `iztro` v2 进行了核心引擎重构、钦天四化 4×4 SVG 渲染升级以及 `qintian-sihua` Skill 联动整合。
- `skills/qintian-sihua` 方法论整理参考自许铨仁《钦天四化紫微斗数基础》等传统命理资料，仅作传统文化学习与个人反思参考。本体系属于传统命理/象征解释系统，未经现代科学实证，**不作为婚姻、创业、健康、医疗等重大决策的唯一依据**。

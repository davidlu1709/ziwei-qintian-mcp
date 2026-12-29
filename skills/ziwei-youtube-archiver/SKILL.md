---
name: ziwei-youtube-archiver
description: >-
  YouTube 紫微斗数命盘解析视频全自动解析与归档技能（联动 bazi-ziwei-dual）。给定一个 YouTube 视频网址后，自动下载视频元数据与字幕、截取视频中清晰完整的命盘高清截图、深入挖掘整理主讲人解析内容，调用 bazi-ziwei-dual 技能反推命主农历出生日期与四柱八字（含正向回排复核），并连同命盘图片一并写入 Obsidian 仓库新建的 `linshi/` 目录（文件名：视频标题部分 + 当天日期）。即使命盘关键元素缺失导致无法确定农历生辰与八字，也绝不中断，继续完成并保存完整新笔记。何时调用：用户贴出 YouTube 紫微斗数/命盘解析视频链接并要求「解析这个视频/整理成笔记/截取命盘/反推八字并存到 Obsidian linshi」。
tags: [youtube, ziwei-doushu, bazi-ziwei-dual, obsidian, archiver, transcript]
---

# YouTube 紫微斗数视频解析与归档器（联动 `bazi-ziwei-dual`）

## 这是什么
端到端流水线技能，接收一个 **YouTube 紫微斗数命盘解析视频 URL**，完成：
1. **视频抓取与字幕提取**：获取标题、频道、发布日期、简介与字幕（优先人工中文字幕 → 自动中文字幕 → 英文字幕）。
2. **高清命盘截帧**：用 `ffmpeg` 均匀抽帧并拼出缩略接触表，人工视觉筛选出**最清晰、最完整、无遮挡**的命盘画面，按精确时间戳导出原分辨率截图至 Obsidian `_assets/linshi/`。
3. **深度内容挖掘**：完整梳理主讲人对命盘格局、宫位、四化/飞星、大限流年、现实应事与断法口诀的核心讲解（区分「视频原讲」与「本技能补充互证」）。
4. **联动 `bazi-ziwei-dual` 反推生辰与八字**：读取 `~/.gemini/config/skills/bazi-ziwei-dual/SKILL.md` 及 [`reverse-date-deduction.md`](../bazi-ziwei-dual/references/reverse-date-deduction.md)，调用 `reverse_ziwei_date.js` 反推农历出生年月日时（以当下年度六十甲子干支往前推 100 年），确定后再调 `bazi_calc.js` 与 `ziwei-doushu` MCP `generate_chart` 正向回排复核。
5. **写入 Obsidian `linshi/`**：生成带 YAML frontmatter、内嵌命盘图片、反推生辰/八字、视频深度拆解的新 Markdown 笔记。

> [!IMPORTANT]
> **不中断原则（铁律）**：若命盘图片关键元素缺失（如缺少生年四化、紫微星落宫、左辅右弼、文昌文曲、命宫身宫或画面模糊），导致**无法唯一确定农历出生日期与八字**，**严禁停下或报错退出**！必须如实记录「已识别元素 / 缺失元素 / 候选范围（如有）」，然后**继续执行直至完整保存新笔记到 `linshi/`**。

---

## 依赖检查与环境

- 需要 `ffmpeg`、`ffprobe`（已确认 `/opt/homebrew/bin`）与 `yt-dlp`（如未安装，提示用户执行 `brew install yt-dlp` 或 `pip3 install --user yt-dlp`）。
- Obsidian 默认仓库路径：`/Users/davidlu/Desktop/baziwei/baziwei`（支持 `OBSIDIAN_VAULT_PATH` 环境变量覆盖）。
- 输出目录：
  - 笔记目录：`<VAULT>/linshi/`（不存在则自动创建）
  - 命盘截图目录：`<VAULT>/_assets/linshi/`（不存在则自动创建）
- **绝不修改或覆盖已有笔记**：重名时自动追加 `-2`、`-3`。

---

## 执行流程（七步走）

### STEP 1 — 抓取视频、元数据、字幕与候选帧
将临时工作目录放到当前会话 scratch 目录（避免污染项目或桌面），运行辅助脚本：
```bash
python3 <SKILL_DIR>/scripts/fetch_youtube_ziwei.py fetch \
  --url "<YOUTUBE_URL>" \
  --out-dir "<SCRATCH_DIR>/yt_<VIDEO_ID>" \
  --max-frames 24
```
- 检查返回的 `summary.json`：记录 `title`、`short_title`、`uploader`、`upload_date`、`duration`、`transcript_path`、`contact_sheet`、`frames`。
- 若 `has_transcript` 为 `false`（无字幕）：不要停下！先基于视频简介、时间轴与关键画面文字/盘面继续分析，并如实标注「该视频无可用字幕」。若环境已装 Whisper/ASR 或用户允许，可补充音频转写。

### STEP 2 — 视觉筛选并导出最清晰完整命盘截图
1. 先用 `read_file` 查看 `contact_sheet.jpg`（必要时查看单张候选帧 `frames/frame_XXX.jpg`）。
2. 选取**命盘十二宫完整、文字最清晰、弹窗/字幕遮挡最少**的 1–2 个时间点（如主讲人讲解本命盘的画面 + 如有大限/流年叠宫关键画面）。
3. 调用脚本以原分辨率导出 PNG 到 Obsidian `_assets/linshi/`（文件名：`chart_<short_title>_<YYYY-MM-DD>.png`）：
   ```bash
   python3 <SKILL_DIR>/scripts/fetch_youtube_ziwei.py export-frame \
     --video "<SCRATCH_DIR>/yt_<VIDEO_ID>/video.mp4" \
     --timestamp "00:02:15" \
     --out "<VAULT>/_assets/linshi/chart_<short_title>_<YYYY-MM-DD>.png"
   ```
4. 用 `read_file` **复核导出的高清截图**，确保文字清晰可读，准备识读盘面要素。

### STEP 3 — 深入挖掘整理视频讲解内容
通读 `transcript.txt` 与视频简介（按时间戳梳理），深入提炼：
- **命盘主题与核心背景**（视频所讨论的命主概况、年龄段、人生事件、主讲人所用流派如钦天四化/三合/飞星/中州等）
- **核心格局与星曜宫位论断**（分主题整理：性格命格、事业财帛、感情婚姻、六亲健康、官非/关键转折）
- **四化 / 飞星 / 自化技法拆解**（把主讲人用到的关键口诀、飞化路径、宫象星断法结构化记录）
- **大限流年应期复盘**（按年份或大限整理主讲人验证过的历史节点与未来判断）
- **金句 / 实战心得**（可复用断法规律）

> 严格区分「**视频主讲人观点**」与「**双轨互证补充**」，不杜撰视频里没说过的话。

### STEP 4 — 调用 `bazi-ziwei-dual` 反推农历生辰与八字（不中断！）
先从高清命盘截图 + 视频口播中尽可能识读以下字段：
- `生年四化`（禄/权/科/忌）或 `年干支` / `生肖` / `太岁`
- `本命宫` 地支、`身宫` 地支
- `五行局`（水二/木三/金四/土五/火六）
- `紫微星` 落宫地支
- `左辅`、`右弼` 落宫地支
- `文昌`、`文曲` 落宫地支
- `性别` 与 `大限顺逆`（可选，用于锁年干阴阳）

然后调用 `bazi-ziwei-dual` 内置脚本：
```bash
/opt/homebrew/bin/node ~/.gemini/config/skills/bazi-ziwei-dual/scripts/reverse_ziwei_date.js \
  [--sihua 禄:X,权:Y,科:Z,忌:W] [--year-gz XX] \
  [--ming 支] [--shen 支] [--bureau XX局] [--ziwei 支] \
  [--zuofu 支] [--youbi 支] [--wenchang 支] [--wenqu 支] \
  [--gender 男|女] [--decadal-dir 顺|逆] \
  --ref-year <当前年份> --lookback 100
```
- **情形 A（可确定/收敛至少量候选）**：
  - 结合视频中透露的年龄/事件年份筛选出最吻合的 1–3 个候选日期；
  - 用 `ziwei-doushu` MCP 的 `generate_chart` **正向回排复核**，核对主辅星、四化、五行局、大限是否与视频截图一致；
  - 对命中的生辰运行 `bazi-ziwei-dual/scripts/bazi_calc.js` 排出精确四柱八字、十神、四墓库与大运；
  - （可选）简短补充 `bazi-ziwei-dual` 双轨互证视角（仍以钦天四化为默认口径）。
- **情形 B（关键元素缺失，无法确定农历生辰与八字）**：
  - **绝对不要中断！**
  - 在笔记「生辰反推与八字核验」章节中如实列出：
    - 已成功识读的元素；
    - 缺失/被遮挡/不清晰的关键元素；
    - 现有信息能推到的部分结论（例如：仅锁定了年干、或仅锁定了时辰/月份、或候选取值范围）；
    - 明确写明「因上述关键元素缺失，暂无法唯一确定农历出生日期与四柱八字」。
  - 直接进入 STEP 5 完成笔记保存。

### STEP 5 — 组装 Markdown 笔记（含 YAML frontmatter 与内嵌命盘）
笔记结构模板：
```markdown
---
title: "<部分视频标题>_<YYYY-MM-DD>"
created: "<YYYY-MM-DD HH:mm:ss>"
source_url: "<YOUTUBE_URL>"
channel: "<UP主/频道>"
video_upload_date: "<YYYY-MM-DD>"
lineage_in_video: "<视频所用流派，如 钦天四化 / 飞星 / 三合 / 中州>"
birth_date_status: "<已确定 / 部分收敛(待核实) / 要素缺失暂未确定>"
lunar_birth_date: "<例如 1963(癸卯)年 正月24日 酉时 或 暂未确定>"
bazi: "<例如 癸卯 甲寅 丁亥 己酉 或 暂未确定>"
tags:
  - 紫微斗数
  - YouTube解析
  - linshi
  - bazi-ziwei-dual
---

# <视频完整标题>

> 来源：[<UP主> - <视频标题>](<YOUTUBE_URL>)  
> 归档日期：<YYYY-MM-DD>　｜　视频时长：<MM:SS>

## 命盘截图

![[_assets/linshi/chart_<short_title>_<YYYY-MM-DD>.png]]

## 生辰反推与八字核验（bazi-ziwei-dual）
- **反推状态**：<已确定 / 部分收敛 / 要素缺失暂未确定>
- **识别到的盘面要素**：生年四化 / 命身宫 / 五行局 / 紫微 / 左右 / 昌曲 / 性别与大限顺逆
- **缺失或存疑要素**：<如有，逐条列出>
- **反推结果（基准：当前年六十甲子往前推 100 年）**：<候选农历日期 + 对应阳历参考 + 正向回排复核结论>
- **四柱八字与核心结构**：<已确定时贴出四柱、十神、四墓库、起运与当前大运；未确定时诚实注明>

## 视频核心内容深度整理
### 1. 命主背景与视频主线
### 2. 格局、星曜与宫位深度解析
### 3. 四化 / 飞星 / 自化技法拆解
### 4. 大限流年应期与事件复盘
### 5. 主讲人核心断法与金句摘要

## 双轨互证补充（钦天四化为主）
<仅在生辰已确定或部分收敛时补充：八字与紫微强共振点、互补信息、表象张力与平衡学建议>

## 诚实边界说明
- 命理内容仅为传统象征解释与文化研究参考，不作为投资、婚姻、医疗、法律等重大决策的唯一依据。
- 本笔记基于视频内容整理与盘面反推，若有识图误差或流派口径差异，以实际核实生辰为准。
```

### STEP 6 — 保存新笔记到 Obsidian `linshi/`
- **文件名规则**：`<部分视频标题>_<YYYY-MM-DD>.md`（去除 `/ \ : * ? " < > |` 等非法字符，建议标题部分 12–28 字）。
- 优先使用 `ziwei-doushu` MCP 的 `save_analysis_note`（传 `folder: "linshi"`，若直接写入文件则务必独占创建、绝不覆盖已有文件）。
- 注意：如果截图已导出到 `_assets/linshi/`，不要重复让 `save_analysis_note` 再拷贝第二份 SVG/PNG，直接用 `![[_assets/linshi/...]]` 引用即可。

### STEP 7 — 向用户汇报结果
简洁返回：
- 新笔记的 `file://` 可点击路径（位于 `baziwei/linshi/`）
- 命盘截图的 `file://` 可点击路径（位于 `baziwei/_assets/linshi/`）
- 反推状态（已确定的农历生辰 + 八字，或缺失了哪些元素）
- 3–5 条视频核心精华要点。

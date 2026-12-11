#!/usr/bin/env node
/**
 * 紫微斗数命令行工具（直接基于 iztro，无需 MCP 也可独立使用）
 *
 * 示例：
 *   node src/cli.js chart --date 1995-05-12 --time 14:30 --gender 女
 *   node src/cli.js horoscope --date 1995-05-12 --time 14:30 --gender 女 --target 2026-12-11 --yearly
 *   node src/cli.js palace --date 1995-05-12 --time 14:30 --gender 女 --palace 夫妻
 *   node src/cli.js svg --date 1995-05-12 --time 14:30 --gender 女 --out ./chart.svg --theme classic
 */

const { generateChart, getHoroscope, analyzePalace } = require("./core/engine.js");
const {
  formatChartMarkdown,
  formatHoroscopeMarkdown,
  formatPalaceMarkdown,
} = require("./core/formatter.js");
const { renderChartSvg } = require("./core/svg-renderer.js");

function printHelp() {
  console.log(`紫微斗数 CLI (基于 iztro)

用法:
  node src/cli.js <命令> [选项]

命令:
  chart       排本命盘（默认命令）
  horoscope   查大限/小限/流年/流月/流日/流时运限
  palace      查指定宫位或星曜的三方四正、夹宫与飞星四化
  svg         生成传统 4×4 紫微命盘 SVG 图

通用生辰选项:
  --date <YYYY-MM-DD>       出生日期（必填）
  --time <HH:mm|时辰名>     出生时间（如 14:30、午时、晚子时）
  --time-index <0..12>      时辰索引（0=早子, 12=晚子，与 --time 二选一）
  --gender <男|女|male|female> 性别（必填）
  --name <姓名>             姓名/称呼（可选）
  --lunar                   输入日期为农历（默认阳历）
  --leap                    农历闰月标记（配合 --lunar）
  --no-fix-leap             关闭闰月15日分界修正
  --school <default|zhongzhou> 流派（默认 default）
  --astro-type <heaven|earth|human> 盘式（默认 heaven）
  --year-divide <normal|exact> 换年分界（normal=初一, exact=立春）
  --day-divide <forward|current> 晚子时归属（forward=次日, current=当日）
  --json                    以 JSON 格式输出（默认输出易读 Markdown）

子命令专用选项:
  horoscope:
    --target <YYYY-MM-DD>   目标阳历日期（默认今天）
    --target-time <HH:mm>   目标时间（可选）
    --yearly                附带当前大限 10 年流年列表
    --monthly               附带目标年份全部流月列表
  palace:
    --palace <宫名|地支>    目标宫位（默认 命宫）
    --star <星曜名>         按星曜定位宫位（如 紫微）
    --scope <origin|decadal|yearly|monthly> 查询维度（默认 origin）
    --target <YYYY-MM-DD>   运限查询日期（scope 非 origin 时）
  svg:
    --out <路径>            输出 SVG 文件路径（不传则输出到 stdout）
    --theme <classic|paper|dark> 主题风格（默认 classic）
    --target <YYYY-MM-DD>   可选叠加运限日期
`);
}

function parseArgs(argv) {
  const args = argv.slice(2);
  let command = "chart";
  if (args.length > 0 && !args[0].startsWith("-")) {
    command = args.shift();
  }

  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === "-h" || token === "--help") {
      opts.help = true;
      continue;
    }
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith("--")) {
        opts[key] = true;
      } else {
        opts[key] = next;
        i++;
      }
    }
  }
  return { command, opts };
}

function buildInput(opts) {
  const config = {};
  if (opts.school) config.algorithm = opts.school;
  if (opts["year-divide"]) config.yearDivide = opts["year-divide"];
  if (opts["day-divide"]) config.dayDivide = opts["day-divide"];

  return {
    name: opts.name,
    gender: opts.gender,
    calendarType: opts.lunar ? "lunar" : "solar",
    birthDate: opts.date,
    birthTime: opts.time,
    timeIndex: opts["time-index"] !== undefined ? Number(opts["time-index"]) : undefined,
    isLeapMonth: Boolean(opts.leap),
    fixLeap: opts["no-fix-leap"] ? false : true,
    astroType: opts["astro-type"] || "heaven",
    config: Object.keys(config).length > 0 ? config : undefined,
  };
}

function run() {
  const { command, opts } = parseArgs(process.argv);
  if (opts.help || command === "help" || (!opts.date && process.argv.length <= 2)) {
    printHelp();
    return;
  }

  const baseInput = buildInput(opts);

  switch (command) {
    case "chart": {
      const chart = generateChart(baseInput);
      console.log(opts.json ? JSON.stringify(chart, null, 2) : formatChartMarkdown(chart));
      break;
    }
    case "horoscope": {
      const h = getHoroscope({
        ...baseInput,
        targetDate: opts.target,
        targetTime: opts["target-time"],
        includeYearlyList: Boolean(opts.yearly),
        includeMonthlyList: Boolean(opts.monthly),
      });
      console.log(opts.json ? JSON.stringify(h, null, 2) : formatHoroscopeMarkdown(h));
      break;
    }
    case "palace": {
      const detail = analyzePalace({
        ...baseInput,
        palaceName: opts.palace,
        starName: opts.star,
        scope: opts.scope || "origin",
        targetDate: opts.target,
      });
      console.log(opts.json ? JSON.stringify(detail, null, 2) : formatPalaceMarkdown(detail));
      break;
    }
    case "svg": {
      const rendered = renderChartSvg({
        ...baseInput,
        targetDate: opts.target,
        theme: opts.theme || "classic",
        outputPath: opts.out,
      });
      if (rendered.savedPath) {
        console.log(`SVG 已保存至: ${rendered.savedPath} (${rendered.width}x${rendered.height}, theme=${rendered.theme})`);
      } else {
        console.log(rendered.svg);
      }
      break;
    }
    default:
      throw new Error(`未知命令: "${command}"（可用: chart | horoscope | palace | svg）`);
  }
}

try {
  run();
} catch (err) {
  console.error(`错误: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

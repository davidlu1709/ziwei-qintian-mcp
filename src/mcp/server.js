/**
 * 紫微斗数 MCP Server 实现（基于 iztro）
 */

const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} = require("@modelcontextprotocol/sdk/types.js");
const { TOOLS } = require("./schemas.js");
const {
  generateChart,
  getHoroscope,
  analyzePalace,
  compareCharts,
} = require("../core/engine.js");
const {
  formatChartMarkdown,
  formatHoroscopeMarkdown,
  formatPalaceMarkdown,
} = require("../core/formatter.js");
const { renderChartSvg } = require("../core/svg-renderer.js");
const {
  searchNotes,
  readNote,
  saveAnalysisNote,
} = require("../core/obsidian.js");

function textResult(text) {
  return {
    content: [{ type: "text", text }],
  };
}

function jsonResult(data) {
  return textResult(JSON.stringify(data, null, 2));
}

function errorResult(message) {
  return {
    content: [{ type: "text", text: `错误: ${message}` }],
    isError: true,
  };
}

/**
 * 执行具体 MCP 工具调用
 */
function dispatchTool(name, args = {}) {
  switch (name) {
    case "generate_chart": {
      const chart = generateChart(args);
      if (args.format === "markdown") {
        return textResult(formatChartMarkdown(chart));
      }
      return jsonResult(chart);
    }

    case "get_horoscope": {
      const horoscope = getHoroscope(args);
      if (args.format === "markdown") {
        return textResult(formatHoroscopeMarkdown(horoscope));
      }
      return jsonResult(horoscope);
    }

    case "analyze_palace": {
      const detail = analyzePalace(args);
      if (args.format === "markdown") {
        return textResult(formatPalaceMarkdown(detail));
      }
      return jsonResult(detail);
    }

    case "compare_charts": {
      const comparison = compareCharts(args);
      return jsonResult(comparison);
    }

    case "render_chart_svg": {
      const rendered = renderChartSvg(args);
      if (rendered.savedPath) {
        return jsonResult({
          chartId: rendered.chartId,
          savedPath: rendered.savedPath,
          theme: rendered.theme,
          width: rendered.width,
          height: rendered.height,
        });
      }
      return textResult(rendered.svg);
    }

    case "search_notes": {
      return jsonResult(searchNotes(args));
    }

    case "read_note": {
      return jsonResult(readNote(args));
    }

    case "save_analysis_note": {
      return jsonResult(saveAnalysisNote(args));
    }

    default:
      throw new Error(`未知的工具: ${name}`);
  }
}

/**
 * 创建 MCP Server 实例
 */
function createMcpServer() {
  const server = new Server(
    {
      name: "ziwei-doushu",
      version: "2.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    try {
      return dispatchTool(name, args || {});
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : String(error));
    }
  });

  return server;
}

module.exports = {
  createMcpServer,
  dispatchTool,
};

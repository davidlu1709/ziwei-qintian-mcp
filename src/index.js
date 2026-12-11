#!/usr/bin/env node
/**
 * 紫微斗数 MCP Server 入口（Stdio Transport）
 */

const {
  StdioServerTransport,
} = require("@modelcontextprotocol/sdk/server/stdio.js");
const { createMcpServer } = require("./mcp/server.js");

async function main() {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("紫微斗数 MCP 服务器 (iztro v2) 已启动");
}

module.exports = {
  createMcpServer,
  main,
};

if (require.main === module) {
  main().catch((error) => {
    console.error("紫微斗数 MCP 服务器启动失败:", error);
    process.exit(1);
  });
}

// SPDX-License-Identifier: GPL-3.0-only
import { McpServer } from "@modelcontextprotocol/server";
import type { AuthContext } from "../auth.js";
import { MCP_SERVER_VERSION } from "../config.js";
import { registerBuildTools } from "./build_tools.js";
import { registerCookbookSubmitTool } from "./cookbook_submit_tool.js";
import { registerCraftAndItemTool } from "./craft_tool.js";
import { registerGroundTool } from "./ground_tool.js";
import { MCP_SERVER_INSTRUCTIONS, registerGuideToolAndResources } from "./guide_tool.js";
import { registerTradeAndRegexTool } from "./trade_regex_tool.js";
import type { McpRuntimeServices, McpToolContext } from "./types.js";
import { registerWhatIfAndExportTools } from "./what_if_export_tools.js";

export const POE2_MCP_TOOL_NAMES = [
  "poe2_import_build",
  "poe2_diagnose_build",
  "poe2_inspect_build",
  "poe2_what_if",
  "poe2_export_build",
  "poe2_ground",
  "poe2_craft_and_item",
  "poe2_trade_and_regex",
  "poe2_get_guide",
  "poe2_submit_cookbook",
] as const;

/**
 * Construct a fresh per-request `McpServer` instance bound to `auth` (multi-tenant isolation),
 * attach anti-hallucination server `instructions`, read-only guide resources, and register
 * all 10 strongly-typed `poe2-v0.2.2` tools.
 */
export function createPoe2McpServer(services: McpRuntimeServices, auth: AuthContext): McpServer {
  const server = new McpServer(
    {
      name: services.config.serverName,
      title: services.config.serverTitle,
      version: MCP_SERVER_VERSION,
    },
    {
      instructions: MCP_SERVER_INSTRUCTIONS,
      capabilities: {
        tools: {
          listChanged: false,
        },
        resources: {
          listChanged: false,
        },
      },
    },
  );
  const ctx: McpToolContext = { services, auth };
  registerBuildTools(server, ctx);
  registerWhatIfAndExportTools(server, ctx);
  registerGroundTool(server, ctx);
  registerCraftAndItemTool(server, ctx);
  registerTradeAndRegexTool(server, ctx);
  registerGuideToolAndResources(server, ctx);
  registerCookbookSubmitTool(server, ctx);
  return server;
}

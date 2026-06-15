import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolDeps } from "./helpers.js";
import { registerRadarrTools } from "./radarr.js";
import { registerSonarrTools } from "./sonarr.js";

export function registerAllTools(server: McpServer, deps: ToolDeps): void {
  registerSonarrTools(server, deps);
  registerRadarrTools(server, deps);
}

export type { ToolDeps } from "./helpers.js";

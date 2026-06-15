import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type Skill, registerSkills } from "./skills.js";
import { type ToolDeps, registerAllTools } from "./tools/index.js";

export const SERVER_NAME = "mcparr";
export const SERVER_VERSION = "0.1.0";

/**
 * Builds a fresh McpServer wired with all tools and skills. A new instance is
 * created per HTTP session because an McpServer binds to a single transport.
 */
export function createMcpServer(deps: ToolDeps, skills: Skill[]): McpServer {
  const services = [deps.sonarr && "Sonarr", deps.radarr && "Radarr"].filter(Boolean).join(" + ");
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions: `MCPArr manages ${services} in natural language. Before performing a task (adding titles, poking a late download, managing the queue, checking the calendar, upgrades, cleanup), call mcparr_get_skill to load the relevant workflow guide — it describes the correct, safe sequence of tool calls. Confirm with the user before grabbing releases or deleting anything.`,
      capabilities: { tools: {}, resources: {} },
    },
  );

  registerAllTools(server, deps);
  registerSkills(server, skills, deps.logger);
  return server;
}

import { RadarrClient } from "./clients/radarr-client.js";
import { SonarrClient } from "./clients/sonarr-client.js";
import { loadConfig } from "./config.js";
import { startHttpServer } from "./http.js";
import { createLogger } from "./logger.js";
import { createMcpServer } from "./server.js";
import { loadSkills } from "./skills.js";
import type { ToolDeps } from "./tools/index.js";

function main(): void {
  let config: ReturnType<typeof loadConfig>;
  try {
    config = loadConfig();
  } catch (err) {
    process.stderr.write(`MCPArr configuration error: ${(err as Error).message}\n`);
    process.exit(1);
  }

  const logger = createLogger(config.logLevel);
  const deps: ToolDeps = {
    sonarr: config.sonarr ? new SonarrClient(config.sonarr, config.requestTimeoutMs) : undefined,
    radarr: config.radarr ? new RadarrClient(config.radarr, config.requestTimeoutMs) : undefined,
    readOnly: config.readOnly,
    logger,
  };

  logger.info(
    `Starting MCPArr — Sonarr: ${deps.sonarr ? "on" : "off"}, Radarr: ${deps.radarr ? "on" : "off"}` +
      `${config.readOnly ? " (read-only)" : ""}`,
  );

  const skills = loadSkills(logger);

  const httpServer = startHttpServer(config, logger, () => createMcpServer(deps, skills));

  const shutdown = (signal: string) => {
    logger.info(`Received ${signal}, shutting down`);
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main();

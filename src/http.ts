import { randomUUID } from "node:crypto";
import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { Config } from "./config.js";
import type { Logger } from "./logger.js";
import { SERVER_NAME, SERVER_VERSION } from "./server.js";

const JSON_HEADERS = { "content-type": "application/json" };

function jsonRpcError(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return undefined;
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : undefined;
}

/**
 * Starts the Streamable HTTP MCP server with per-session transports. Each new
 * session gets its own McpServer (built via `createServer`). Exposes the MCP
 * endpoint at `config.path` and a plaintext `/health` check.
 */
export function startHttpServer(
  config: Config,
  logger: Logger,
  createMcpServer: () => McpServer,
): ReturnType<typeof createServer> {
  const transports = new Map<string, StreamableHTTPServerTransport>();

  const isAuthorized = (req: IncomingMessage): boolean =>
    !config.authToken || req.headers.authorization === `Bearer ${config.authToken}`;

  const httpServer = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, JSON_HEADERS);
      res.end(JSON.stringify({ status: "ok", name: SERVER_NAME, version: SERVER_VERSION }));
      return;
    }

    if (url.pathname !== config.path) {
      res.writeHead(404, JSON_HEADERS);
      res.end(JSON.stringify({ error: "not found" }));
      return;
    }

    if (!isAuthorized(req)) {
      jsonRpcError(res, 401, "Unauthorized: missing or invalid bearer token");
      return;
    }

    const sessionId = req.headers["mcp-session-id"] as string | undefined;

    try {
      if (req.method === "POST") {
        const body = await readJsonBody(req);
        let transport: StreamableHTTPServerTransport | undefined;

        if (sessionId && transports.has(sessionId)) {
          transport = transports.get(sessionId);
        } else if (!sessionId && isInitializeRequest(body)) {
          transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (sid) => {
              if (transport) transports.set(sid, transport);
              logger.debug("MCP session initialized", sid);
            },
          });
          transport.onclose = () => {
            if (transport?.sessionId) {
              transports.delete(transport.sessionId);
              logger.debug("MCP session closed", transport.sessionId);
            }
          };
          const server = createMcpServer();
          await server.connect(transport);
        } else {
          jsonRpcError(res, 400, "Bad Request: no valid session ID for non-initialize request");
          return;
        }

        await transport!.handleRequest(req, res, body);
        return;
      }

      if (req.method === "GET" || req.method === "DELETE") {
        if (!sessionId || !transports.has(sessionId)) {
          jsonRpcError(res, 400, "Bad Request: unknown or missing session ID");
          return;
        }
        await transports.get(sessionId)!.handleRequest(req, res);
        return;
      }

      res.writeHead(405, JSON_HEADERS);
      res.end(JSON.stringify({ error: "method not allowed" }));
    } catch (err) {
      logger.error("HTTP request handling failed", (err as Error).message);
      if (!res.headersSent) {
        res.writeHead(500, JSON_HEADERS);
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32603, message: "Internal error" },
            id: null,
          }),
        );
      }
    }
  });

  httpServer.listen(config.port, config.host, () => {
    logger.info(
      `MCPArr Streamable HTTP MCP server on http://${config.host}:${config.port}${config.path}`,
    );
  });

  return httpServer;
}

import { MockAgent, setGlobalDispatcher } from "undici";

export interface CapturedRequest {
  method?: string;
  path?: string;
  headers?: Record<string, unknown>;
  body?: string;
}

/**
 * Sets up an undici MockAgent as the global dispatcher so Node's global `fetch`
 * (used by ArrClient) is intercepted. Returns the pool for the given origin plus
 * a list that captures every intercepted request for assertions.
 */
export function mockOrigin(origin: string) {
  const agent = new MockAgent();
  agent.disableNetConnect();
  setGlobalDispatcher(agent);
  const pool = agent.get(origin);
  const captured: CapturedRequest[] = [];

  const json = (
    matcher: { path: ((p: string) => boolean) | string; method: string },
    status: number,
    data: unknown,
  ) => {
    pool
      .intercept(matcher)
      .reply((opts) => {
        const headers: Record<string, unknown> = {};
        const raw = opts.headers;
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          for (const [k, v] of Object.entries(raw)) headers[k.toLowerCase()] = v;
        }
        captured.push({
          method: opts.method,
          path: opts.path,
          headers,
          body: typeof opts.body === "string" ? opts.body : undefined,
        });
        return {
          statusCode: status,
          data: data === undefined ? "" : JSON.stringify(data),
          responseOptions: { headers: { "content-type": "application/json" } },
        };
      })
      .persist();
  };

  return { agent, pool, captured, json };
}

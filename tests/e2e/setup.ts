import { RadarrClient } from "../../src/clients/radarr-client.js";
import { SonarrClient } from "../../src/clients/sonarr-client.js";

export const SONARR_URL = process.env.E2E_SONARR_URL ?? "http://localhost:8989";
export const SONARR_KEY = process.env.E2E_SONARR_API_KEY ?? "abcdef0123456789abcdef0123456789";
export const RADARR_URL = process.env.E2E_RADARR_URL ?? "http://localhost:7878";
export const RADARR_KEY = process.env.E2E_RADARR_API_KEY ?? "0123456789abcdef0123456789abcdef";
// URL the *arr containers use to reach the mock indexer (service name on the compose network).
export const MOCK_INDEXER_URL = process.env.E2E_MOCK_INDEXER_URL ?? "http://mock-indexer:9117";

export const sonarrClient = () => new SonarrClient({ url: SONARR_URL, apiKey: SONARR_KEY }, 30_000);
export const radarrClient = () => new RadarrClient({ url: RADARR_URL, apiKey: RADARR_KEY }, 30_000);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Raw v3 API call, used for endpoints the typed clients don't cover (indexers). */
export async function arr(
  base: string,
  key: string,
  method: string,
  path: string,
  body?: unknown,
  query?: Record<string, string>,
): Promise<any> {
  const url = new URL(`${base}/api/v3${path}`);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: {
      "X-Api-Key": key,
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : undefined;
}

/** Polls `fn` until it resolves without throwing, or the timeout elapses. */
export async function waitFor<T>(
  label: string,
  fn: () => Promise<T>,
  timeoutMs = 120_000,
): Promise<T> {
  const start = Date.now();
  let lastErr: unknown;
  while (Date.now() - start < timeoutMs) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      await sleep(2000);
    }
  }
  throw new Error(`Timed out waiting for ${label}: ${(lastErr as Error)?.message ?? lastErr}`);
}

export async function ensureRootFolder(base: string, key: string, path: string): Promise<void> {
  const exists = async (): Promise<boolean> => {
    const folders: Array<{ path: string }> = await arr(base, key, "GET", "/rootfolder");
    return folders.some((f) => f.path === path);
  };
  if (await exists()) return;
  try {
    await arr(base, key, "POST", "/rootfolder", { path });
  } catch (err) {
    // Tolerate concurrent creation (parallel test files) / already-exists races.
    if (await exists()) return;
    throw err;
  }
}

/**
 * Registers the mock Torznab indexer (idempotent), enabled for interactive search.
 * Returns the indexer id.
 */
export async function ensureMockIndexer(
  base: string,
  key: string,
  isMovie: boolean,
): Promise<number> {
  const name = "MCPArr Mock";
  const existing: Array<{ id: number; name: string }> = await arr(base, key, "GET", "/indexer");
  const found = existing.find((i) => i.name === name);
  if (found) return found.id;

  const schemas: any[] = await arr(base, key, "GET", "/indexer/schema");
  const torznab = schemas.find((s) => s.implementation === "Torznab");
  if (!torznab) throw new Error("No Torznab indexer schema available");

  const fields = (torznab.fields as Array<{ name: string; value?: unknown }>).map((f) => {
    if (f.name === "baseUrl") return { ...f, value: MOCK_INDEXER_URL };
    if (f.name === "apiPath") return { ...f, value: "/api" };
    if (f.name === "apiKey") return { ...f, value: "" };
    if (f.name === "categories") return { ...f, value: isMovie ? [2000] : [5000] };
    return f;
  });

  const payload = {
    ...torznab,
    name,
    enableRss: false,
    enableAutomaticSearch: true,
    enableInteractiveSearch: true,
    priority: 25,
    fields,
  };
  const created = await arr(base, key, "POST", "/indexer", payload, { forceSave: "true" });
  return created.id;
}

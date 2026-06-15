import type { ServiceConfig } from "../config.js";

export type QueryValue = string | number | boolean | undefined | null | Array<string | number>;
export type Query = Record<string, QueryValue>;

export class ArrApiError extends Error {
  constructor(
    readonly service: string,
    readonly status: number,
    readonly method: string,
    readonly path: string,
    readonly body: string,
  ) {
    super(`${service} ${method} ${path} failed: HTTP ${status}${body ? ` — ${body}` : ""}`);
    this.name = "ArrApiError";
  }
}

/**
 * Thin typed wrapper over the *arr v3 REST API. Handles the `/api/v3` base path,
 * the `X-Api-Key` header, query-string building, timeouts and error mapping.
 */
export class ArrClient {
  private readonly base: string;

  constructor(
    readonly label: string,
    private readonly service: ServiceConfig,
    private readonly timeoutMs = 20_000,
  ) {
    this.base = `${service.url}/api/v3`;
  }

  get baseUrl(): string {
    return this.service.url;
  }

  get<T>(path: string, query?: Query): Promise<T> {
    return this.request<T>("GET", path, { query });
  }

  post<T>(path: string, body?: unknown, query?: Query): Promise<T> {
    return this.request<T>("POST", path, { body, query });
  }

  put<T>(path: string, body?: unknown, query?: Query): Promise<T> {
    return this.request<T>("PUT", path, { body, query });
  }

  del<T = void>(path: string, query?: Query): Promise<T> {
    return this.request<T>("DELETE", path, { query });
  }

  private buildUrl(path: string, query?: Query): string {
    const url = new URL(`${this.base}${path.startsWith("/") ? path : `/${path}`}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const v of value) url.searchParams.append(key, String(v));
      } else {
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  private async request<T>(
    method: string,
    path: string,
    opts: { query?: Query; body?: unknown },
  ): Promise<T> {
    const url = this.buildUrl(path, opts.query);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        signal: controller.signal,
        headers: {
          "X-Api-Key": this.service.apiKey,
          Accept: "application/json",
          ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new ArrApiError(this.label, res.status, method, path, text.slice(0, 800));
      }

      if (res.status === 204) return undefined as T;
      const text = await res.text();
      return (text ? JSON.parse(text) : undefined) as T;
    } catch (err) {
      if (err instanceof ArrApiError) throw err;
      if (err instanceof Error && err.name === "AbortError") {
        throw new ArrApiError(this.label, 0, method, path, `timed out after ${this.timeoutMs}ms`);
      }
      throw new ArrApiError(this.label, 0, method, path, (err as Error).message);
    } finally {
      clearTimeout(timer);
    }
  }
}

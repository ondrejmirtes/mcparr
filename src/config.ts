import { z } from "zod";

const boolish = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1" || v === "yes");

const serviceSchema = z
  .object({
    url: z.string().url().optional(),
    apiKey: z.string().min(1).optional(),
  })
  .refine((s) => (s.url ? !!s.apiKey : true), {
    message: "API key is required when the URL is set",
  });

export type ServiceConfig = {
  url: string;
  apiKey: string;
};

export type Config = {
  sonarr?: ServiceConfig;
  radarr?: ServiceConfig;
  host: string;
  port: number;
  path: string;
  authToken?: string;
  readOnly: boolean;
  logLevel: "debug" | "info" | "warn" | "error";
  requestTimeoutMs: number;
};

const normalizeUrl = (url: string): string => url.replace(/\/+$/, "");

/**
 * Builds the typed config from environment variables. Throws a readable error
 * if no service is configured or a partial service (URL without key) is given.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const sonarr = serviceSchema.parse({ url: env.SONARR_URL, apiKey: env.SONARR_API_KEY });
  const radarr = serviceSchema.parse({ url: env.RADARR_URL, apiKey: env.RADARR_API_KEY });

  if (!sonarr.url && !radarr.url) {
    throw new Error(
      "No service configured. Set SONARR_URL + SONARR_API_KEY and/or RADARR_URL + RADARR_API_KEY.",
    );
  }

  const port = z.coerce.number().int().positive().default(3000).parse(env.MCPARR_PORT);
  const logLevel = z
    .enum(["debug", "info", "warn", "error"])
    .default("info")
    .parse(env.LOG_LEVEL ?? "info");

  return {
    sonarr: sonarr.url ? { url: normalizeUrl(sonarr.url), apiKey: sonarr.apiKey! } : undefined,
    radarr: radarr.url ? { url: normalizeUrl(radarr.url), apiKey: radarr.apiKey! } : undefined,
    host: env.MCPARR_HOST ?? "0.0.0.0",
    port,
    path: env.MCPARR_PATH ?? "/mcp",
    authToken: env.MCPARR_AUTH_TOKEN || undefined,
    readOnly: boolish.parse(env.MCPARR_READ_ONLY),
    logLevel,
    requestTimeoutMs: z.coerce
      .number()
      .int()
      .positive()
      .default(20_000)
      .parse(env.MCPARR_TIMEOUT_MS),
  };
}

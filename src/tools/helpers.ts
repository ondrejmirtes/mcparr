import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { RadarrClient } from "../clients/radarr-client.js";
import type { SonarrClient } from "../clients/sonarr-client.js";
import type { QualityProfile, Release, RootFolder } from "../clients/types.js";
import type { Logger } from "../logger.js";

export interface ToolDeps {
  sonarr?: SonarrClient;
  radarr?: RadarrClient;
  readOnly: boolean;
  logger: Logger;
}

export function jsonResult(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

export function textResult(text: string): CallToolResult {
  return { content: [{ type: "text", text }] };
}

export function errorResult(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** Wraps a tool handler so thrown errors become a clean isError result. */
export function guard<A>(
  logger: Logger,
  name: string,
  fn: (args: A) => Promise<CallToolResult>,
): (args: A) => Promise<CallToolResult> {
  return async (args: A) => {
    try {
      return await fn(args);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error(`tool ${name} failed`, message);
      return errorResult(`Error in ${name}: ${message}`);
    }
  };
}

export const GB = 1024 ** 3;
export const bytesToGb = (bytes?: number): number =>
  bytes ? Math.round((bytes / GB) * 100) / 100 : 0;

export function resolveProfile(
  profiles: QualityProfile[],
  nameOrId?: string | number,
): QualityProfile {
  if (nameOrId === undefined) {
    const first = profiles[0];
    if (!first) throw new Error("No quality profiles configured in the service.");
    return first;
  }
  const match = profiles.find(
    (p) => p.id === Number(nameOrId) || p.name.toLowerCase() === String(nameOrId).toLowerCase(),
  );
  if (!match) {
    throw new Error(
      `Quality profile "${nameOrId}" not found. Available: ${profiles.map((p) => p.name).join(", ")}`,
    );
  }
  return match;
}

export function resolveRootFolder(folders: RootFolder[], pathOrId?: string | number): RootFolder {
  if (pathOrId === undefined) {
    const first = folders[0];
    if (!first) throw new Error("No root folders configured in the service.");
    return first;
  }
  const match = folders.find(
    (f) => f.id === Number(pathOrId) || f.path.toLowerCase() === String(pathOrId).toLowerCase(),
  );
  if (!match) {
    throw new Error(
      `Root folder "${pathOrId}" not found. Available: ${folders.map((f) => f.path).join(", ")}`,
    );
  }
  return match;
}

/**
 * Sorts releases by seeders descending (usenet / unknown-peer releases sink to
 * the bottom) and projects them to a compact, decision-ready shape. The `guid`
 * and `indexerId` are preserved so a follow-up grab can reference the choice.
 */
export function rankReleases(releases: Release[]): Array<Record<string, unknown>> {
  return [...releases]
    .sort((a, b) => (b.seeders ?? -1) - (a.seeders ?? -1))
    .map((r) => ({
      title: r.title,
      indexer: r.indexer,
      seeders: r.seeders ?? null,
      leechers: r.leechers ?? null,
      quality: r.quality?.quality?.name ?? "unknown",
      sizeGB: bytesToGb(r.size),
      ageHours: r.ageHours !== undefined ? Math.round(r.ageHours) : undefined,
      protocol: r.protocol,
      rejected: r.rejected ?? false,
      rejections: r.rejections ?? [],
      customFormatScore: r.customFormatScore,
      releaseGroup: r.releaseGroup,
      // Needed to grab this exact release:
      guid: r.guid,
      indexerId: r.indexerId,
    }));
}

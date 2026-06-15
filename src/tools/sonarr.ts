import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SonarrClient } from "../clients/sonarr-client.js";
import {
  type ToolDeps,
  errorResult,
  guard,
  jsonResult,
  rankReleases,
  resolveProfile,
  resolveRootFolder,
} from "./helpers.js";

const READ = { readOnlyHint: true, openWorldHint: true } as const;
const WRITE = { readOnlyHint: false, openWorldHint: true } as const;

function isoNow(): string {
  return new Date().toISOString();
}
function isoIn(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

export function registerSonarrTools(server: McpServer, deps: ToolDeps): void {
  const sonarr = deps.sonarr;
  if (!sonarr) return;
  const { logger, readOnly } = deps;

  const reg = (
    name: string,
    config: {
      title?: string;
      description?: string;
      inputSchema?: Record<string, z.ZodTypeAny>;
      annotations?: Record<string, unknown>;
    },
    handler: (args: any) => Promise<ReturnType<typeof jsonResult>>,
  ) => server.registerTool(name, config as any, guard(logger, name, handler) as any);

  reg(
    "sonarr_search_library",
    {
      title: "Search Sonarr library",
      description:
        "Check whether a TV show is already tracked in Sonarr. Returns matching tracked series with monitored state and episode/file counts. Omit `query` to list everything.",
      inputSchema: { query: z.string().optional().describe("Case-insensitive title substring") },
      annotations: READ,
    },
    async ({ query }: { query?: string }) => {
      const series = await sonarr.getSeries();
      const q = query?.toLowerCase().trim();
      const matches = q ? series.filter((s) => s.title.toLowerCase().includes(q)) : series;
      return jsonResult({
        tracked: matches.length,
        series: matches.map((s) => ({
          id: s.id,
          title: s.title,
          year: s.year,
          tvdbId: s.tvdbId,
          monitored: s.monitored,
          status: s.status,
          episodeFiles: s.statistics?.episodeFileCount,
          totalEpisodes: s.statistics?.totalEpisodeCount,
          percentComplete: s.statistics?.percentOfEpisodes,
          path: s.path,
        })),
      });
    },
  );

  reg(
    "sonarr_lookup_series",
    {
      title: "Look up a TV show to add",
      description:
        "Search for a TV show (by name, or `tvdb:<id>` / `imdb:<id>`) to add to Sonarr. Returns candidates with tvdbId and whether each is already in the library.",
      inputSchema: { term: z.string().describe("Show name or tvdb:<id> / imdb:<id>") },
      annotations: READ,
    },
    async ({ term }: { term: string }) => {
      const results = await sonarr.lookupSeries(term);
      return jsonResult({
        count: results.length,
        candidates: results.slice(0, 15).map((s) => ({
          title: s.title,
          year: s.year,
          tvdbId: s.tvdbId,
          imdbId: s.imdbId,
          status: s.status,
          network: s.network,
          overview: s.overview?.slice(0, 240),
          alreadyAdded: typeof s.id === "number" && s.id > 0,
        })),
      });
    },
  );

  reg(
    "sonarr_list_profiles_and_folders",
    {
      title: "List Sonarr quality profiles & root folders",
      description:
        "List available quality profiles and root folders. Use before adding a series to choose where it goes and at what quality.",
      inputSchema: {},
      annotations: READ,
    },
    async () => {
      const [profiles, folders] = await Promise.all([
        sonarr.getQualityProfiles(),
        sonarr.getRootFolders(),
      ]);
      return jsonResult({
        qualityProfiles: profiles.map((p) => ({ id: p.id, name: p.name })),
        rootFolders: folders.map((f) => ({ id: f.id, path: f.path, freeSpaceGB: f.freeSpace })),
      });
    },
  );

  reg(
    "sonarr_list_episodes",
    {
      title: "List episodes of a tracked series",
      description:
        "List episodes for a tracked series (by seriesId). Use this to find the `episodeId` needed for an interactive release search. Optionally filter by season.",
      inputSchema: {
        seriesId: z.number().int(),
        season: z.number().int().optional().describe("Limit to one season number"),
      },
      annotations: READ,
    },
    async ({ seriesId, season }: { seriesId: number; season?: number }) => {
      let episodes = await sonarr.getEpisodes(seriesId);
      if (season !== undefined) episodes = episodes.filter((e) => e.seasonNumber === season);
      return jsonResult({
        count: episodes.length,
        episodes: episodes.map((e) => ({
          episodeId: e.id,
          season: e.seasonNumber,
          episode: e.episodeNumber,
          title: e.title,
          airDate: e.airDate,
          monitored: e.monitored,
          hasFile: e.hasFile,
        })),
      });
    },
  );

  reg(
    "sonarr_calendar",
    {
      title: "Upcoming TV episodes",
      description:
        "Episodes of tracked shows airing in a date range. Defaults to the next `days` (7) from now. Provide ISO `start`/`end` to override.",
      inputSchema: {
        days: z.number().int().positive().max(120).optional(),
        start: z.string().optional().describe("ISO datetime"),
        end: z.string().optional().describe("ISO datetime"),
      },
      annotations: READ,
    },
    async ({ days, start, end }: { days?: number; start?: string; end?: string }) => {
      const from = start ?? isoNow();
      const to = end ?? isoIn(days ?? 7);
      const episodes = await sonarr.getCalendar(from, to);
      return jsonResult({
        from,
        to,
        count: episodes.length,
        episodes: episodes.map((e) => ({
          series: e.series?.title,
          season: e.seasonNumber,
          episode: e.episodeNumber,
          title: e.title,
          airDate: e.airDateUtc ?? e.airDate,
          monitored: e.monitored,
          hasFile: e.hasFile,
        })),
      });
    },
  );

  reg(
    "sonarr_missing_episodes",
    {
      title: "Missing (wanted) episodes",
      description:
        "Episodes that have aired and are monitored but have no file yet — i.e. things Sonarr should have grabbed. Use this to find the episodeId for a manual interactive search.",
      inputSchema: { limit: z.number().int().positive().max(200).optional() },
      annotations: READ,
    },
    async ({ limit }: { limit?: number }) => {
      const page = await sonarr.getMissing(limit ?? 50);
      return jsonResult({
        totalMissing: page.totalRecords,
        episodes: page.records.map((e) => ({
          episodeId: e.id,
          series: e.series?.title,
          season: e.seasonNumber,
          episode: e.episodeNumber,
          title: e.title,
          airDate: e.airDateUtc ?? e.airDate,
        })),
      });
    },
  );

  reg(
    "sonarr_cutoff_unmet",
    {
      title: "Episodes below quality cutoff",
      description:
        "Monitored episodes that have a file but below the quality-profile cutoff — candidates for an upgrade. Returns episodeId for an interactive search.",
      inputSchema: { limit: z.number().int().positive().max(200).optional() },
      annotations: READ,
    },
    async ({ limit }: { limit?: number }) => {
      const page = await sonarr.getCutoffUnmet(limit ?? 50);
      return jsonResult({
        totalCutoffUnmet: page.totalRecords,
        episodes: page.records.map((e) => ({
          episodeId: e.id,
          series: e.series?.title,
          season: e.seasonNumber,
          episode: e.episodeNumber,
          title: e.title,
        })),
      });
    },
  );

  reg(
    "sonarr_search_releases",
    {
      title: "Interactive release search (episode)",
      description:
        "Run an interactive indexer search for an episode and return available releases SORTED BY SEEDERS DESCENDING. Each release includes quality, size, indexer, peers, rejection reasons, and the guid+indexerId needed to grab it. This does NOT download anything.",
      inputSchema: { episodeId: z.number().int() },
      annotations: READ,
    },
    async ({ episodeId }: { episodeId: number }) => {
      const releases = await sonarr.getReleasesForEpisode(episodeId);
      const ranked = rankReleases(releases);
      return jsonResult({
        episodeId,
        releaseCount: ranked.length,
        note: "Sorted by seeders desc. Prefer an approved (rejected=false) release with healthy seeders and acceptable quality. Use sonarr_grab_release with guid+indexerId to download.",
        releases: ranked,
      });
    },
  );

  reg(
    "sonarr_queue",
    {
      title: "Sonarr download queue",
      description: "Current Sonarr download queue with status and progress.",
      inputSchema: { limit: z.number().int().positive().max(200).optional() },
      annotations: READ,
    },
    async ({ limit }: { limit?: number }) => {
      const page = await sonarr.getQueue(limit ?? 50);
      return jsonResult({
        totalInQueue: page.totalRecords,
        items: page.records.map((i) => ({
          id: i.id,
          title: i.title,
          status: i.status,
          trackedState: i.trackedDownloadState,
          trackedStatus: i.trackedDownloadStatus,
          error: i.errorMessage,
          protocol: i.protocol,
          downloadClient: i.downloadClient,
          timeleft: i.timeleft,
        })),
      });
    },
  );

  reg(
    "sonarr_health",
    {
      title: "Sonarr health & diagnostics",
      description:
        "System status, health-check warnings/errors, free disk space, and indexer + download-client status. Use this to diagnose 'nothing is downloading' or 'is everything OK'.",
      inputSchema: {},
      annotations: READ,
    },
    async () => {
      const [status, health, disk, indexers, clients] = await Promise.all([
        sonarr.getSystemStatus(),
        sonarr.getHealth(),
        sonarr.getDiskSpace(),
        sonarr.getIndexers(),
        sonarr.getDownloadClients(),
      ]);
      return jsonResult({
        version: status.version,
        instance: status.instanceName,
        health: health.map((h) => ({ type: h.type, source: h.source, message: h.message })),
        diskSpace: disk.map((d) => ({
          path: d.path,
          freeGB: Math.round(d.freeSpace / 1024 ** 3),
          totalGB: Math.round(d.totalSpace / 1024 ** 3),
        })),
        indexers: indexers.map((i) => ({
          name: i.name,
          enabledInteractive: i.enableInteractiveSearch,
          enabledAutomatic: i.enableAutomaticSearch,
        })),
        downloadClients: clients.map((c) => ({ name: c.name, enabled: c.enable })),
        warnings:
          indexers.length === 0
            ? "No indexers configured — interactive search will return no releases."
            : clients.length === 0
              ? "No download clients configured — grabs will fail."
              : undefined,
      });
    },
  );

  if (readOnly) {
    logger.info("Sonarr: read-only mode, mutating tools disabled");
    return;
  }

  reg(
    "sonarr_add_series",
    {
      title: "Add a TV show to Sonarr",
      description:
        "Add a series to Sonarr. Identify it by `tvdbId` (preferred, from sonarr_lookup_series) or a `term`. Quality profile and root folder default to the first available unless named. Set searchNow=true to immediately search for missing episodes.",
      inputSchema: {
        tvdbId: z.number().int().optional(),
        term: z.string().optional().describe("Used if tvdbId not given"),
        qualityProfile: z.union([z.string(), z.number()]).optional(),
        rootFolder: z.union([z.string(), z.number()]).optional(),
        monitor: z.string().optional().describe('Sonarr monitor type, default "all"'),
        seasonFolder: z.boolean().optional(),
        searchNow: z.boolean().optional(),
      },
      annotations: WRITE,
    },
    async (args: {
      tvdbId?: number;
      term?: string;
      qualityProfile?: string | number;
      rootFolder?: string | number;
      monitor?: string;
      seasonFolder?: boolean;
      searchNow?: boolean;
    }) => {
      if (args.tvdbId === undefined && !args.term) {
        return errorResult("Provide either tvdbId or term.");
      }
      const lookupTerm = args.tvdbId !== undefined ? `tvdb:${args.tvdbId}` : args.term!;
      const candidates = await sonarr.lookupSeries(lookupTerm);
      const chosen =
        (args.tvdbId !== undefined && candidates.find((c) => c.tvdbId === args.tvdbId)) ||
        candidates[0];
      if (!chosen) return errorResult(`No series found for "${lookupTerm}".`);
      if (typeof chosen.id === "number" && chosen.id > 0) {
        return errorResult(`"${chosen.title}" is already tracked in Sonarr (id ${chosen.id}).`);
      }

      const [profiles, folders] = await Promise.all([
        sonarr.getQualityProfiles(),
        sonarr.getRootFolders(),
      ]);
      const profile = resolveProfile(profiles, args.qualityProfile);
      const folder = resolveRootFolder(folders, args.rootFolder);

      const created = await sonarr.addSeries(chosen, {
        qualityProfileId: profile.id,
        rootFolderPath: folder.path,
        monitored: true,
        monitor: args.monitor ?? "all",
        seasonFolder: args.seasonFolder ?? true,
        searchForMissingEpisodes: args.searchNow ?? false,
      });
      return jsonResult({
        added: { id: created.id, title: created.title, tvdbId: created.tvdbId },
        qualityProfile: profile.name,
        rootFolder: folder.path,
        searchStarted: args.searchNow ?? false,
      });
    },
  );

  reg(
    "sonarr_grab_release",
    {
      title: "Grab (download) a release",
      description:
        "Send a chosen release to the download client. Use the guid+indexerId from sonarr_search_releases. Confirm the choice with the user before grabbing.",
      inputSchema: { guid: z.string(), indexerId: z.number().int() },
      annotations: WRITE,
    },
    async ({ guid, indexerId }: { guid: string; indexerId: number }) => {
      await sonarr.grabRelease(guid, indexerId);
      return jsonResult({ grabbed: true, guid, indexerId, note: "Check sonarr_queue to confirm." });
    },
  );

  reg(
    "sonarr_remove_queue_item",
    {
      title: "Remove an item from the queue",
      description:
        "Remove a download from the Sonarr queue. Optionally also remove it from the download client and/or add it to the blocklist (so it isn't re-grabbed).",
      inputSchema: {
        id: z.number().int(),
        removeFromClient: z.boolean().optional(),
        blocklist: z.boolean().optional(),
      },
      annotations: { ...WRITE, destructiveHint: true },
    },
    async (a: { id: number; removeFromClient?: boolean; blocklist?: boolean }) => {
      await sonarr.removeQueueItem(a.id, a.removeFromClient ?? true, a.blocklist ?? false);
      return jsonResult({ removed: a.id, blocklisted: a.blocklist ?? false });
    },
  );

  reg(
    "sonarr_set_monitoring",
    {
      title: "Monitor / unmonitor a series or seasons",
      description:
        "Change monitoring for a tracked series and/or specific seasons. Pass `monitored` for the whole series and/or `seasons` to set individual season monitoring.",
      inputSchema: {
        seriesId: z.number().int(),
        monitored: z.boolean().optional(),
        seasons: z.array(z.object({ season: z.number().int(), monitored: z.boolean() })).optional(),
      },
      annotations: WRITE,
    },
    async (a: {
      seriesId: number;
      monitored?: boolean;
      seasons?: Array<{ season: number; monitored: boolean }>;
    }) => {
      const series = await sonarr.getSeriesById(a.seriesId);
      if (a.monitored !== undefined) series.monitored = a.monitored;
      if (a.seasons && series.seasons) {
        for (const s of series.seasons) {
          const update = a.seasons.find((u) => u.season === s.seasonNumber);
          if (update) s.monitored = update.monitored;
        }
      }
      const updated = await sonarr.updateSeries(series);
      return jsonResult({
        seriesId: updated.id,
        title: updated.title,
        monitored: updated.monitored,
        seasons: updated.seasons?.map((s) => ({ season: s.seasonNumber, monitored: s.monitored })),
      });
    },
  );

  reg(
    "sonarr_delete_series",
    {
      title: "Delete a series from Sonarr",
      description:
        "Remove a series from Sonarr. By default files are kept on disk; set deleteFiles=true to also delete downloaded episodes. Confirm with the user first, especially when deleting files.",
      inputSchema: {
        seriesId: z.number().int(),
        deleteFiles: z.boolean().optional(),
        addImportListExclusion: z.boolean().optional(),
      },
      annotations: { ...WRITE, destructiveHint: true },
    },
    async (a: { seriesId: number; deleteFiles?: boolean; addImportListExclusion?: boolean }) => {
      await sonarr.deleteSeries(
        a.seriesId,
        a.deleteFiles ?? false,
        a.addImportListExclusion ?? false,
      );
      return jsonResult({ deleted: a.seriesId, filesDeleted: a.deleteFiles ?? false });
    },
  );
}

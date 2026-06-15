import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { RadarrClient } from "../clients/radarr-client.js";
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

export function registerRadarrTools(server: McpServer, deps: ToolDeps): void {
  const radarr = deps.radarr;
  if (!radarr) return;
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
    "radarr_search_library",
    {
      title: "Search Radarr library",
      description:
        "Check whether a movie is already tracked in Radarr. Returns matching tracked movies with monitored state and whether a file exists. Omit `query` to list everything.",
      inputSchema: { query: z.string().optional().describe("Case-insensitive title substring") },
      annotations: READ,
    },
    async ({ query }: { query?: string }) => {
      const movies = await radarr.getMovies();
      const q = query?.toLowerCase().trim();
      const matches = q ? movies.filter((m) => m.title.toLowerCase().includes(q)) : movies;
      return jsonResult({
        tracked: matches.length,
        movies: matches.map((m) => ({
          id: m.id,
          title: m.title,
          year: m.year,
          tmdbId: m.tmdbId,
          monitored: m.monitored,
          hasFile: m.hasFile,
          status: m.status,
          path: m.path,
        })),
      });
    },
  );

  reg(
    "radarr_lookup_movie",
    {
      title: "Look up a movie to add",
      description:
        "Search for a movie (by name, or `tmdb:<id>` / `imdb:<id>`) to add to Radarr. Returns candidates with tmdbId and whether each is already in the library.",
      inputSchema: { term: z.string().describe("Movie name or tmdb:<id> / imdb:<id>") },
      annotations: READ,
    },
    async ({ term }: { term: string }) => {
      const results = await radarr.lookupMovie(term);
      return jsonResult({
        count: results.length,
        candidates: results.slice(0, 15).map((m) => ({
          title: m.title,
          year: m.year,
          tmdbId: m.tmdbId,
          imdbId: m.imdbId,
          status: m.status,
          overview: m.overview?.slice(0, 240),
          alreadyAdded: typeof m.id === "number" && m.id > 0,
        })),
      });
    },
  );

  reg(
    "radarr_list_profiles_and_folders",
    {
      title: "List Radarr quality profiles & root folders",
      description:
        "List available quality profiles and root folders. Use before adding a movie to choose where it goes and at what quality.",
      inputSchema: {},
      annotations: READ,
    },
    async () => {
      const [profiles, folders] = await Promise.all([
        radarr.getQualityProfiles(),
        radarr.getRootFolders(),
      ]);
      return jsonResult({
        qualityProfiles: profiles.map((p) => ({ id: p.id, name: p.name })),
        rootFolders: folders.map((f) => ({ id: f.id, path: f.path, freeSpaceGB: f.freeSpace })),
      });
    },
  );

  reg(
    "radarr_calendar",
    {
      title: "Upcoming movie releases",
      description:
        "Tracked movies with a release (cinema/digital/physical) in a date range. Defaults to the next `days` (30) from now. Provide ISO `start`/`end` to override.",
      inputSchema: {
        days: z.number().int().positive().max(365).optional(),
        start: z.string().optional(),
        end: z.string().optional(),
      },
      annotations: READ,
    },
    async ({ days, start, end }: { days?: number; start?: string; end?: string }) => {
      const from = start ?? isoNow();
      const to = end ?? isoIn(days ?? 30);
      const movies = await radarr.getCalendar(from, to);
      return jsonResult({
        from,
        to,
        count: movies.length,
        movies: movies.map((m) => ({
          title: m.title,
          year: m.year,
          status: m.status,
          inCinemas: m.inCinemas,
          digitalRelease: m.digitalRelease,
          physicalRelease: m.physicalRelease,
          monitored: m.monitored,
          hasFile: m.hasFile,
        })),
      });
    },
  );

  reg(
    "radarr_missing_movies",
    {
      title: "Missing movies",
      description:
        "Monitored movies that have been released but have no file yet — things Radarr should have grabbed. Returns movieId for a manual interactive search.",
      inputSchema: { limit: z.number().int().positive().max(200).optional() },
      annotations: READ,
    },
    async ({ limit }: { limit?: number }) => {
      const movies = await radarr.getMovies();
      const missing = movies.filter((m) => m.monitored && !m.hasFile);
      return jsonResult({
        totalMissing: missing.length,
        movies: missing.slice(0, limit ?? 50).map((m) => ({
          movieId: m.id,
          title: m.title,
          year: m.year,
          status: m.status,
          digitalRelease: m.digitalRelease,
        })),
      });
    },
  );

  reg(
    "radarr_cutoff_unmet",
    {
      title: "Movies below quality cutoff",
      description:
        "Monitored movies with a file below the quality-profile cutoff — candidates for an upgrade. Returns movieId for an interactive search.",
      inputSchema: { limit: z.number().int().positive().max(200).optional() },
      annotations: READ,
    },
    async ({ limit }: { limit?: number }) => {
      const page = await radarr.getCutoffUnmet(limit ?? 50);
      return jsonResult({
        totalCutoffUnmet: page.totalRecords,
        movies: page.records.map((m) => ({ movieId: m.id, title: m.title, year: m.year })),
      });
    },
  );

  reg(
    "radarr_search_releases",
    {
      title: "Interactive release search (movie)",
      description:
        "Run an interactive indexer search for a movie and return available releases SORTED BY SEEDERS DESCENDING. Each release includes quality, size, indexer, peers, rejection reasons, and the guid+indexerId needed to grab it. This does NOT download anything.",
      inputSchema: { movieId: z.number().int() },
      annotations: READ,
    },
    async ({ movieId }: { movieId: number }) => {
      const releases = await radarr.getReleasesForMovie(movieId);
      const ranked = rankReleases(releases);
      return jsonResult({
        movieId,
        releaseCount: ranked.length,
        note: "Sorted by seeders desc. Prefer an approved (rejected=false) release with healthy seeders and acceptable quality. Use radarr_grab_release with guid+indexerId to download.",
        releases: ranked,
      });
    },
  );

  reg(
    "radarr_queue",
    {
      title: "Radarr download queue",
      description: "Current Radarr download queue with status and progress.",
      inputSchema: { limit: z.number().int().positive().max(200).optional() },
      annotations: READ,
    },
    async ({ limit }: { limit?: number }) => {
      const page = await radarr.getQueue(limit ?? 50);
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
    "radarr_health",
    {
      title: "Radarr health & diagnostics",
      description:
        "System status, health-check warnings/errors, free disk space, and indexer + download-client status. Use this to diagnose 'nothing is downloading' or 'is everything OK'.",
      inputSchema: {},
      annotations: READ,
    },
    async () => {
      const [status, health, disk, indexers, clients] = await Promise.all([
        radarr.getSystemStatus(),
        radarr.getHealth(),
        radarr.getDiskSpace(),
        radarr.getIndexers(),
        radarr.getDownloadClients(),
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
    logger.info("Radarr: read-only mode, mutating tools disabled");
    return;
  }

  reg(
    "radarr_add_movie",
    {
      title: "Add a movie to Radarr",
      description:
        "Add a movie to Radarr. Identify it by `tmdbId` (preferred, from radarr_lookup_movie) or a `term`. Quality profile and root folder default to the first available unless named. Set searchNow=true to immediately search.",
      inputSchema: {
        tmdbId: z.number().int().optional(),
        term: z.string().optional().describe("Used if tmdbId not given"),
        qualityProfile: z.union([z.string(), z.number()]).optional(),
        rootFolder: z.union([z.string(), z.number()]).optional(),
        monitor: z.string().optional().describe('Radarr monitor type, default "movieOnly"'),
        searchNow: z.boolean().optional(),
      },
      annotations: WRITE,
    },
    async (args: {
      tmdbId?: number;
      term?: string;
      qualityProfile?: string | number;
      rootFolder?: string | number;
      monitor?: string;
      searchNow?: boolean;
    }) => {
      if (args.tmdbId === undefined && !args.term) {
        return errorResult("Provide either tmdbId or term.");
      }
      const lookupTerm = args.tmdbId !== undefined ? `tmdb:${args.tmdbId}` : args.term!;
      const candidates = await radarr.lookupMovie(lookupTerm);
      const chosen =
        (args.tmdbId !== undefined && candidates.find((c) => c.tmdbId === args.tmdbId)) ||
        candidates[0];
      if (!chosen) return errorResult(`No movie found for "${lookupTerm}".`);
      if (typeof chosen.id === "number" && chosen.id > 0) {
        return errorResult(`"${chosen.title}" is already tracked in Radarr (id ${chosen.id}).`);
      }

      const [profiles, folders] = await Promise.all([
        radarr.getQualityProfiles(),
        radarr.getRootFolders(),
      ]);
      const profile = resolveProfile(profiles, args.qualityProfile);
      const folder = resolveRootFolder(folders, args.rootFolder);

      const created = await radarr.addMovie(chosen, {
        qualityProfileId: profile.id,
        rootFolderPath: folder.path,
        monitored: true,
        monitor: args.monitor ?? "movieOnly",
        searchForMovie: args.searchNow ?? false,
      });
      return jsonResult({
        added: { id: created.id, title: created.title, tmdbId: created.tmdbId },
        qualityProfile: profile.name,
        rootFolder: folder.path,
        searchStarted: args.searchNow ?? false,
      });
    },
  );

  reg(
    "radarr_grab_release",
    {
      title: "Grab (download) a release",
      description:
        "Send a chosen release to the download client. Use the guid+indexerId from radarr_search_releases. Confirm the choice with the user before grabbing.",
      inputSchema: { guid: z.string(), indexerId: z.number().int() },
      annotations: WRITE,
    },
    async ({ guid, indexerId }: { guid: string; indexerId: number }) => {
      await radarr.grabRelease(guid, indexerId);
      return jsonResult({ grabbed: true, guid, indexerId, note: "Check radarr_queue to confirm." });
    },
  );

  reg(
    "radarr_remove_queue_item",
    {
      title: "Remove an item from the queue",
      description:
        "Remove a download from the Radarr queue. Optionally also remove it from the download client and/or add it to the blocklist (so it isn't re-grabbed).",
      inputSchema: {
        id: z.number().int(),
        removeFromClient: z.boolean().optional(),
        blocklist: z.boolean().optional(),
      },
      annotations: { ...WRITE, destructiveHint: true },
    },
    async (a: { id: number; removeFromClient?: boolean; blocklist?: boolean }) => {
      await radarr.removeQueueItem(a.id, a.removeFromClient ?? true, a.blocklist ?? false);
      return jsonResult({ removed: a.id, blocklisted: a.blocklist ?? false });
    },
  );

  reg(
    "radarr_set_monitoring",
    {
      title: "Monitor / unmonitor a movie",
      description: "Change monitoring for a tracked movie.",
      inputSchema: { movieId: z.number().int(), monitored: z.boolean() },
      annotations: WRITE,
    },
    async (a: { movieId: number; monitored: boolean }) => {
      const movie = await radarr.getMovieById(a.movieId);
      movie.monitored = a.monitored;
      const updated = await radarr.updateMovie(movie);
      return jsonResult({
        movieId: updated.id,
        title: updated.title,
        monitored: updated.monitored,
      });
    },
  );

  reg(
    "radarr_delete_movie",
    {
      title: "Delete a movie from Radarr",
      description:
        "Remove a movie from Radarr. By default the file is kept on disk; set deleteFiles=true to also delete it. Confirm with the user first, especially when deleting files.",
      inputSchema: {
        movieId: z.number().int(),
        deleteFiles: z.boolean().optional(),
        addImportExclusion: z.boolean().optional(),
      },
      annotations: { ...WRITE, destructiveHint: true },
    },
    async (a: { movieId: number; deleteFiles?: boolean; addImportExclusion?: boolean }) => {
      await radarr.deleteMovie(a.movieId, a.deleteFiles ?? false, a.addImportExclusion ?? false);
      return jsonResult({ deleted: a.movieId, filesDeleted: a.deleteFiles ?? false });
    },
  );
}

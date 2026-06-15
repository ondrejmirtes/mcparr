import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RadarrClient } from "../../src/clients/radarr-client.js";
import { SonarrClient } from "../../src/clients/sonarr-client.js";
import { rankReleases } from "../../src/tools/helpers.js";
import {
  RADARR_KEY,
  RADARR_URL,
  SONARR_KEY,
  SONARR_URL,
  ensureMockIndexer,
  ensureRootFolder,
  waitFor,
} from "./setup.js";

// Generous timeout — interactive searches query the (mock) indexer synchronously.
const sonarr = new SonarrClient({ url: SONARR_URL, apiKey: SONARR_KEY }, 90_000);
const radarr = new RadarrClient({ url: RADARR_URL, apiKey: RADARR_KEY }, 90_000);

let episodeId = 0;
let movieId = 0;
let seriesId = 0;
let addedMovieId = 0;

const isSortedDesc = (nums: Array<number | null>): boolean =>
  nums.every((n, i) => i === 0 || (nums[i - 1] ?? -1) >= (n ?? -1));

describe("Interactive release search E2E (mock Torznab indexer)", () => {
  beforeAll(async () => {
    await waitFor("Sonarr ready", () => sonarr.getSystemStatus());
    await waitFor("Radarr ready", () => radarr.getSystemStatus());
    await ensureRootFolder(SONARR_URL, SONARR_KEY, "/tv");
    await ensureRootFolder(RADARR_URL, RADARR_KEY, "/movies");
    await ensureMockIndexer(SONARR_URL, SONARR_KEY, false);
    await ensureMockIndexer(RADARR_URL, RADARR_KEY, true);

    // Add an ended show so its episodes have all aired.
    const sCands = await sonarr.lookupSeries("Breaking Bad");
    const series = sCands.find((c) => c.tvdbId === 81189) ?? sCands[0]!;
    const sProfiles = await sonarr.getQualityProfiles();
    if (series.id && series.id > 0) {
      seriesId = series.id;
    } else {
      const created = await sonarr.addSeries(series, {
        qualityProfileId: sProfiles[0]!.id,
        rootFolderPath: "/tv",
        monitored: true,
        monitor: "all",
        seasonFolder: true,
        searchForMissingEpisodes: false,
      });
      seriesId = created.id;
    }

    const episodes = await waitFor("episodes to populate", async () => {
      const eps = await sonarr.getEpisodes(seriesId);
      const target = eps.find((e) => e.seasonNumber === 1 && e.episodeNumber === 1);
      if (!target) throw new Error("S01E01 not found yet");
      return target;
    });
    episodeId = episodes.id;

    // Add a movie.
    const mCands = await radarr.lookupMovie("The Matrix 1999");
    const movie = mCands.find((c) => c.tmdbId === 603) ?? mCands[0]!;
    const mProfiles = await radarr.getQualityProfiles();
    if (movie.id && movie.id > 0) {
      movieId = movie.id;
    } else {
      const created = await radarr.addMovie(movie, {
        qualityProfileId: mProfiles[0]!.id,
        rootFolderPath: "/movies",
        monitored: true,
        monitor: "none",
        searchForMovie: false,
      });
      movieId = created.id;
      addedMovieId = created.id;
    }
  }, 240_000);

  afterAll(async () => {
    if (seriesId) await sonarr.deleteSeries(seriesId, false, false).catch(() => {});
    if (addedMovieId) await radarr.deleteMovie(addedMovieId, false, false).catch(() => {});
  });

  it("returns episode releases from the mock indexer, ranked by seeders desc", async () => {
    const releases = await waitFor(
      "episode releases",
      async () => {
        const r = await sonarr.getReleasesForEpisode(episodeId);
        if (r.length === 0) throw new Error("no releases yet");
        return r;
      },
      90_000,
    );

    const ranked = rankReleases(releases);
    expect(ranked.length).toBeGreaterThan(0);
    // Our mock injects MOCK-tagged releases.
    expect(ranked.some((r) => String(r.title).includes("MOCK"))).toBe(true);
    // The MCP layer must present them sorted by seeders descending.
    expect(isSortedDesc(ranked.map((r) => r.seeders as number | null))).toBe(true);
    // The top mock seeder count (300) should be the maximum seen.
    const maxSeeders = Math.max(...ranked.map((r) => (r.seeders as number) ?? 0));
    expect(maxSeeders).toBe(300);
    expect(ranked[0]?.seeders).toBe(300);
  });

  it("returns movie releases from the mock indexer, ranked by seeders desc", async () => {
    const releases = await waitFor(
      "movie releases",
      async () => {
        const r = await radarr.getReleasesForMovie(movieId);
        if (r.length === 0) throw new Error("no releases yet");
        return r;
      },
      90_000,
    );

    const ranked = rankReleases(releases);
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked.some((r) => String(r.title).includes("MOCK"))).toBe(true);
    expect(isSortedDesc(ranked.map((r) => r.seeders as number | null))).toBe(true);
    expect(ranked[0]?.seeders).toBe(220);
  });
});

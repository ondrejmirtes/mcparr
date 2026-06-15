import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RadarrMovie } from "../../src/clients/types.js";
import { RADARR_KEY, RADARR_URL, ensureRootFolder, radarrClient, waitFor } from "./setup.js";

const radarr = radarrClient();
const ROOT = "/movies";
const added: number[] = [];

describe("Radarr E2E (real container)", () => {
  beforeAll(async () => {
    await waitFor("Radarr ready", () => radarr.getSystemStatus());
    await ensureRootFolder(RADARR_URL, RADARR_KEY, ROOT);
  }, 180_000);

  afterAll(async () => {
    for (const id of added) {
      await radarr.deleteMovie(id, false, false).catch(() => {});
    }
  });

  it("reports system status and at least one quality profile + the root folder", async () => {
    const status = await radarr.getSystemStatus();
    expect(status.version).toBeTruthy();

    const profiles = await radarr.getQualityProfiles();
    expect(profiles.length).toBeGreaterThan(0);

    const folders = await radarr.getRootFolders();
    expect(folders.map((f) => f.path)).toContain(ROOT);
  });

  it("looks up a movie and returns a tmdbId", async () => {
    const results = await radarr.lookupMovie("Inception");
    expect(results.length).toBeGreaterThan(0);
    expect(results.some((m) => m.tmdbId && m.tmdbId > 0)).toBe(true);
  });

  it("adds a movie and the API confirms it is now tracked", async () => {
    const candidates = await radarr.lookupMovie("Inception 2010");
    const chosen = candidates.find((c) => (!c.id || c.id <= 0) && c.tmdbId) ?? candidates[0];
    expect(chosen).toBeDefined();

    const profiles = await radarr.getQualityProfiles();
    const created: RadarrMovie = await radarr.addMovie(chosen!, {
      qualityProfileId: profiles[0]!.id,
      rootFolderPath: ROOT,
      monitored: true,
      monitor: "none",
      searchForMovie: false,
    });
    added.push(created.id);
    expect(created.id).toBeGreaterThan(0);

    const library = await radarr.getMovies();
    expect(library.some((m) => m.id === created.id && m.tmdbId === chosen!.tmdbId)).toBe(true);
  });

  it("returns the calendar and queue without error", async () => {
    const calendar = await radarr.getCalendar("2026-01-01T00:00:00Z", "2026-12-31T00:00:00Z");
    expect(Array.isArray(calendar)).toBe(true);

    const queue = await radarr.getQueue();
    expect(queue).toHaveProperty("records");
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SonarrSeries } from "../../src/clients/types.js";
import { SONARR_KEY, SONARR_URL, ensureRootFolder, sonarrClient, waitFor } from "./setup.js";

const sonarr = sonarrClient();
const ROOT = "/tv";
const added: number[] = [];

describe("Sonarr E2E (real container)", () => {
  beforeAll(async () => {
    await waitFor("Sonarr ready", () => sonarr.getSystemStatus());
    await ensureRootFolder(SONARR_URL, SONARR_KEY, ROOT);
  }, 180_000);

  afterAll(async () => {
    for (const id of added) {
      await sonarr.deleteSeries(id, false, false).catch(() => {});
    }
  });

  it("reports system status and at least one quality profile + the root folder", async () => {
    const status = await sonarr.getSystemStatus();
    expect(status.version).toBeTruthy();

    const profiles = await sonarr.getQualityProfiles();
    expect(profiles.length).toBeGreaterThan(0);

    const folders = await sonarr.getRootFolders();
    expect(folders.map((f) => f.path)).toContain(ROOT);
  });

  it("looks up a series and returns a tvdbId", async () => {
    const results = await sonarr.lookupSeries("Firefly");
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.tvdbId).toBeGreaterThan(0);
  });

  it("adds a series and the API confirms it is now tracked", async () => {
    const candidates = await sonarr.lookupSeries("Firefly");
    const chosen = candidates.find((c) => !c.id || c.id <= 0) ?? candidates[0];
    expect(chosen).toBeDefined();

    const profiles = await sonarr.getQualityProfiles();
    const created: SonarrSeries = await sonarr.addSeries(chosen!, {
      qualityProfileId: profiles[0]!.id,
      rootFolderPath: ROOT,
      monitored: true,
      monitor: "none", // don't auto-grab anything during tests
      seasonFolder: true,
      searchForMissingEpisodes: false,
    });
    added.push(created.id);
    expect(created.id).toBeGreaterThan(0);

    // Verify via the actual API that the add took effect.
    const library = await sonarr.getSeries();
    expect(library.some((s) => s.id === created.id && s.tvdbId === chosen!.tvdbId)).toBe(true);
  });

  it("returns the calendar and queue without error", async () => {
    const calendar = await sonarr.getCalendar("2026-01-01T00:00:00Z", "2026-12-31T00:00:00Z");
    expect(Array.isArray(calendar)).toBe(true);

    const queue = await sonarr.getQueue();
    expect(queue).toHaveProperty("records");
    expect(Array.isArray(queue.records)).toBe(true);
  });
});

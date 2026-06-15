import { describe, expect, it } from "vitest";
import { ArrApiError } from "../../src/clients/arr-client.js";
import { RadarrClient } from "../../src/clients/radarr-client.js";
import { SonarrClient } from "../../src/clients/sonarr-client.js";
import { mockOrigin } from "./mock-http.js";

const SONARR = "http://sonarr.test:8989";
const RADARR = "http://radarr.test:7878";

const sonarr = () => new SonarrClient({ url: SONARR, apiKey: "sk" });
const radarr = () => new RadarrClient({ url: RADARR, apiKey: "rk" });

describe("ArrClient (via SonarrClient)", () => {
  it("sends X-Api-Key, targets /api/v3, and parses JSON", async () => {
    const m = mockOrigin(SONARR);
    m.json({ path: "/api/v3/series", method: "GET" }, 200, [
      { id: 1, title: "Show", monitored: true },
    ]);

    const series = await sonarr().getSeries();
    expect(series).toHaveLength(1);
    expect(series[0]?.title).toBe("Show");
    expect(m.captured[0]?.headers?.["x-api-key"]).toBe("sk");
    expect(m.captured[0]?.path).toBe("/api/v3/series");
  });

  it("appends query parameters", async () => {
    const m = mockOrigin(SONARR);
    m.json({ path: (p) => p.startsWith("/api/v3/calendar"), method: "GET" }, 200, []);

    await sonarr().getCalendar("2026-06-15T00:00:00Z", "2026-06-22T00:00:00Z");
    const path = m.captured[0]?.path ?? "";
    expect(path).toContain("start=2026-06-15");
    expect(path).toContain("end=2026-06-22");
    expect(path).toContain("includeSeries=true");
  });

  it("maps non-2xx responses to ArrApiError with the status", async () => {
    const m = mockOrigin(SONARR);
    m.json({ path: "/api/v3/series", method: "GET" }, 404, undefined);

    await expect(sonarr().getSeries()).rejects.toMatchObject({
      name: "ArrApiError",
      status: 404,
    });
    await expect(sonarr().getSeries()).rejects.toBeInstanceOf(ArrApiError);
  });

  it("treats an empty body as undefined (delete)", async () => {
    const m = mockOrigin(SONARR);
    m.json({ path: (p) => p.startsWith("/api/v3/queue/9"), method: "DELETE" }, 200, undefined);

    await expect(sonarr().removeQueueItem(9, true, false)).resolves.toBeUndefined();
    expect(m.captured[0]?.path).toContain("removeFromClient=true");
    expect(m.captured[0]?.path).toContain("blocklist=false");
  });
});

describe("SonarrClient", () => {
  it("addSeries merges the lookup object with add options and addOptions", async () => {
    const m = mockOrigin(SONARR);
    m.json({ path: "/api/v3/series", method: "POST" }, 201, { id: 5, title: "Severance" });

    await sonarr().addSeries({ title: "Severance", tvdbId: 371980, seasons: [] } as any, {
      qualityProfileId: 2,
      rootFolderPath: "/tv",
      monitored: true,
      monitor: "all",
      seasonFolder: true,
      searchForMissingEpisodes: true,
    });

    const body = JSON.parse(m.captured[0]?.body ?? "{}");
    expect(body).toMatchObject({
      title: "Severance",
      tvdbId: 371980,
      qualityProfileId: 2,
      rootFolderPath: "/tv",
      monitored: true,
      seasonFolder: true,
      addOptions: { monitor: "all", searchForMissingEpisodes: true },
    });
  });

  it("getReleasesForEpisode queries by episodeId", async () => {
    const m = mockOrigin(SONARR);
    m.json({ path: (p) => p.startsWith("/api/v3/release"), method: "GET" }, 200, []);
    await sonarr().getReleasesForEpisode(10);
    expect(m.captured[0]?.path).toContain("episodeId=10");
  });

  it("grabRelease posts guid + indexerId", async () => {
    const m = mockOrigin(SONARR);
    m.json({ path: "/api/v3/release", method: "POST" }, 200, {});
    await sonarr().grabRelease("the-guid", 3);
    expect(JSON.parse(m.captured[0]?.body ?? "{}")).toEqual({ guid: "the-guid", indexerId: 3 });
  });
});

describe("RadarrClient", () => {
  it("addMovie merges lookup with searchForMovie addOptions", async () => {
    const m = mockOrigin(RADARR);
    m.json({ path: "/api/v3/movie", method: "POST" }, 201, { id: 8, title: "Dune" });

    await radarr().addMovie({ title: "Dune", tmdbId: 438631 } as any, {
      qualityProfileId: 1,
      rootFolderPath: "/movies",
      monitored: true,
      monitor: "movieOnly",
      searchForMovie: true,
    });

    const body = JSON.parse(m.captured[0]?.body ?? "{}");
    expect(body).toMatchObject({
      title: "Dune",
      tmdbId: 438631,
      qualityProfileId: 1,
      rootFolderPath: "/movies",
      addOptions: { monitor: "movieOnly", searchForMovie: true },
    });
  });

  it("lookupMovie hits /movie/lookup with the term", async () => {
    const m = mockOrigin(RADARR);
    m.json({ path: (p) => p.startsWith("/api/v3/movie/lookup"), method: "GET" }, 200, []);
    await radarr().lookupMovie("tmdb:438631");
    expect(m.captured[0]?.path).toContain("term=tmdb%3A438631");
  });
});

import { describe, expect, it } from "vitest";
import type { QualityProfile, Release, RootFolder } from "../../src/clients/types.js";
import { rankReleases, resolveProfile, resolveRootFolder } from "../../src/tools/helpers.js";

const release = (over: Partial<Release>): Release => ({
  guid: "g",
  title: "t",
  indexerId: 1,
  ...over,
});

describe("rankReleases", () => {
  it("sorts by seeders descending, null peers last", () => {
    const ranked = rankReleases([
      release({ guid: "a", seeders: 5 }),
      release({ guid: "b", seeders: null }),
      release({ guid: "c", seeders: 100 }),
      release({ guid: "d", seeders: 0 }),
    ]);
    expect(ranked.map((r) => r.guid)).toEqual(["c", "a", "d", "b"]);
  });

  it("projects decision-ready fields including guid + indexerId for grabbing", () => {
    const [r] = rankReleases([
      release({
        guid: "x",
        indexerId: 7,
        seeders: 42,
        size: 2 * 1024 ** 3,
        quality: { quality: { name: "WEBDL-1080p" } },
        rejections: ["nope"],
        rejected: true,
      }),
    ]);
    expect(r).toMatchObject({
      guid: "x",
      indexerId: 7,
      seeders: 42,
      sizeGB: 2,
      quality: "WEBDL-1080p",
      rejected: true,
      rejections: ["nope"],
    });
  });

  it("does not mutate the input array", () => {
    const input = [release({ guid: "a", seeders: 1 }), release({ guid: "b", seeders: 2 })];
    rankReleases(input);
    expect(input.map((r) => r.guid)).toEqual(["a", "b"]);
  });
});

describe("resolveProfile", () => {
  const profiles: QualityProfile[] = [
    { id: 1, name: "Any" },
    { id: 2, name: "HD-1080p" },
  ];

  it("defaults to the first profile", () => {
    expect(resolveProfile(profiles).id).toBe(1);
  });
  it("resolves by id", () => {
    expect(resolveProfile(profiles, 2).name).toBe("HD-1080p");
  });
  it("resolves by name (case-insensitive)", () => {
    expect(resolveProfile(profiles, "hd-1080p").id).toBe(2);
  });
  it("throws on unknown", () => {
    expect(() => resolveProfile(profiles, "4K")).toThrow(/not found/);
  });
});

describe("resolveRootFolder", () => {
  const folders: RootFolder[] = [
    { id: 1, path: "/tv" },
    { id: 2, path: "/tv2" },
  ];
  it("defaults to the first folder", () => {
    expect(resolveRootFolder(folders).path).toBe("/tv");
  });
  it("resolves by path", () => {
    expect(resolveRootFolder(folders, "/tv2").id).toBe(2);
  });
  it("throws on unknown", () => {
    expect(() => resolveRootFolder(folders, "/movies")).toThrow(/not found/);
  });
});

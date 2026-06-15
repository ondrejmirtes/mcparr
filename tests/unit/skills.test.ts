import { describe, expect, it } from "vitest";
import { createLogger } from "../../src/logger.js";
import { loadSkills } from "../../src/skills.js";

const logger = createLogger("error");

describe("loadSkills", () => {
  const skills = loadSkills(logger);

  it("loads all 8 bundled skills", () => {
    expect(skills).toHaveLength(8);
  });

  it("each skill has a name, a trigger-rich description, and a SKILL.md", () => {
    for (const skill of skills) {
      expect(skill.name).toBeTruthy();
      expect(skill.description).toContain("TRIGGER THIS SKILL WHEN");
      expect(skill.files.some((f) => f.rel === "SKILL.md")).toBe(true);
    }
  });

  it("includes the headline late-episode-troubleshooter skill with its reference", () => {
    const poke = skills.find((s) => s.name === "late-episode-troubleshooter");
    expect(poke).toBeDefined();
    expect(poke?.files.map((f) => f.rel)).toContain("references/decision-tree.md");
  });
});

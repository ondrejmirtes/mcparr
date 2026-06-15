import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import matter from "gray-matter";
import { z } from "zod";
import type { Logger } from "./logger.js";

export interface SkillFile {
  /** Path relative to the skill directory, e.g. "SKILL.md" or "references/x.md". */
  rel: string;
  abs: string;
}

export interface Skill {
  name: string;
  description: string;
  version: number | string | undefined;
  dir: string;
  files: SkillFile[];
}

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

function resolveSkillsDir(): string | undefined {
  const candidates = [
    process.env.MCPARR_SKILLS_DIR,
    path.join(moduleDir, "..", "skills"),
    path.join(moduleDir, "..", "..", "skills"),
    path.join(process.cwd(), "skills"),
  ].filter((c): c is string => !!c);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "media-library-management", "SKILL.md"))) return dir;
    if (
      fs.existsSync(dir) &&
      fs.readdirSync(dir).some((d) => fs.existsSync(path.join(dir, d, "SKILL.md")))
    ) {
      return dir;
    }
  }
  return undefined;
}

function walk(dir: string, base = dir): SkillFile[] {
  const out: SkillFile[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs, base));
    else if (entry.isFile()) out.push({ rel: path.relative(base, abs), abs });
  }
  return out;
}

export function loadSkills(logger: Logger): Skill[] {
  const root = resolveSkillsDir();
  if (!root) {
    logger.warn("No bundled skills directory found; skills will be unavailable.");
    return [];
  }
  const skills: Skill[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    const main = path.join(dir, "SKILL.md");
    if (!fs.existsSync(main)) continue;
    const parsed = matter(fs.readFileSync(main, "utf8"));
    const name = String(parsed.data.name ?? entry.name);
    skills.push({
      name,
      description: String(parsed.data.description ?? "").trim(),
      version: parsed.data.metadata?.version,
      dir,
      files: walk(dir).sort((a, b) => a.rel.localeCompare(b.rel)),
    });
  }
  logger.info(`Loaded ${skills.length} skills from ${root}`);
  return skills;
}

/** Reads a file inside a skill dir, refusing path traversal / symlink escapes. */
function readSkillFile(skill: Skill, rel: string): string {
  const target = path.resolve(skill.dir, rel);
  const realDir = fs.realpathSync(skill.dir);
  const realTarget = fs.realpathSync(target);
  if (realTarget !== realDir && !realTarget.startsWith(realDir + path.sep)) {
    throw new Error("Refusing to read outside the skill directory.");
  }
  return fs.readFileSync(realTarget, "utf8");
}

/**
 * Registers skills two ways so they auto-discover when the MCP server is added:
 *  1. As MCP resources (skill://<name>/<relpath>) — resource-capable clients list them.
 *  2. As a polymorphic `mcparr_get_skill` tool whose description embeds every skill's
 *     trigger text — this is what makes the model fetch the right guide on demand.
 */
export function registerSkills(server: McpServer, skills: Skill[], logger: Logger): void {
  if (skills.length === 0) return;

  // 1. Resources
  for (const skill of skills) {
    for (const file of skill.files) {
      const uri = `skill://${skill.name}/${file.rel.split(path.sep).join("/")}`;
      server.registerResource(
        `${skill.name}/${file.rel}`,
        uri,
        {
          title: `${skill.name} — ${file.rel}`,
          description:
            file.rel === "SKILL.md"
              ? skill.description.split("\n")[0]
              : `Reference for ${skill.name}`,
          mimeType: "text/markdown",
        },
        async (u) => ({
          contents: [
            { uri: u.href, mimeType: "text/markdown", text: readSkillFile(skill, file.rel) },
          ],
        }),
      );
    }
  }

  // 2. Discovery tool — description carries the triggers.
  const blocks = skills.map((s) => `### ${s.name}\n${s.description}`).join("\n\n");
  const description = `Get MCPArr workflow & best-practice skill guides for managing Sonarr (TV) and Radarr (movies). CALL THIS to load the relevant skill BEFORE performing matching actions — the guides tell you the correct, safe sequence of tool calls.

Modes (progressive disclosure):
- no args → list all bundled skills with their trigger conditions
- skill → read that skill's guide and list its reference files
- skill + file → read a specific reference file

Bundled skills and when to use them:

${blocks}`;

  const byName = new Map(skills.map((s) => [s.name, s]));

  server.registerTool(
    "mcparr_get_skill",
    {
      title: "Get MCPArr skill guide",
      description,
      inputSchema: {
        skill: z.string().optional().describe("Skill name (omit to list all skills)"),
        file: z.string().optional().describe('Reference file path, e.g. "references/x.md"'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ skill, file }: { skill?: string; file?: string }) => {
      try {
        if (!skill) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    skills: skills.map((s) => ({
                      name: s.name,
                      description: s.description,
                      files: s.files.map((f) => f.rel),
                    })),
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        const found = byName.get(skill);
        if (!found) {
          return {
            content: [
              {
                type: "text",
                text: `Unknown skill "${skill}". Available: ${[...byName.keys()].join(", ")}`,
              },
            ],
            isError: true,
          };
        }
        const rel = file ?? "SKILL.md";
        const text = readSkillFile(found, rel);
        const refs = found.files.map((f) => f.rel).filter((r) => r !== "SKILL.md");
        const suffix =
          rel === "SKILL.md" && refs.length
            ? `\n\n---\nReference files (read with skill="${skill}", file="<path>"): ${refs.join(", ")}`
            : "";
        return { content: [{ type: "text", text: text + suffix }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error("mcparr_get_skill failed", message);
        return { content: [{ type: "text", text: message }], isError: true };
      }
    },
  );

  logger.info(`Registered ${skills.length} skills as resources + mcparr_get_skill tool`);
}

// The hackathon's Equal Access AI Policy bans paid AI at runtime. This test fails if the
// app code, the server code or the scripts mention the OpenAI key, the OpenAI API host,
// or import the openai package.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
const DIRS = ["app", "lib", "scripts"];
const EXT = /\.(ts|tsx|js|mjs|cjs|json)$/;

// Built from parts so this file does not match its own patterns.
const KEY = ["OPENAI", "API", "KEY"].join("_");
const HOST = ["api", "openai", "com"].join(".");
const PATTERNS: Array<[string, RegExp]> = [
  [KEY, new RegExp(KEY)],
  [HOST, new RegExp(HOST.replace(/\./g, "\\."))],
  ["import of the openai package", /from\s+["']openai["']|require\(\s*["']openai["']\s*\)|import\(\s*["']openai["']\s*\)/],
];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (EXT.test(name)) out.push(path);
  }
  return out;
}

describe("free-model guard", () => {
  it("finds no paid OpenAI use in app/, lib/ or scripts/", () => {
    const hits: string[] = [];
    for (const dir of DIRS) {
      for (const file of files(join(ROOT, dir))) {
        const text = readFileSync(file, "utf8");
        for (const [name, re] of PATTERNS) if (re.test(text)) hits.push(`${relative(ROOT, file)}: ${name}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("has no openai package in package.json", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    expect({ ...pkg.dependencies, ...pkg.devDependencies }).not.toHaveProperty("openai");
  });
});

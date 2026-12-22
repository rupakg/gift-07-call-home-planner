// Minimal lint for the plain template: syntax-check JS, parse JSON, basic HTML sanity. No dependencies.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { spawnSync } from "node:child_process";

const IGNORE = new Set(["node_modules", ".git", ".vercel"]);
const errors = [];
function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    if (IGNORE.has(n)) continue;
    const p = join(dir, n);
    statSync(p).isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}
for (const f of walk(".")) {
  const ext = extname(f);
  if (ext === ".js" || ext === ".mjs") {
    const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    if (r.status !== 0) errors.push(`${f}: ${r.stderr.trim()}`);
  } else if (ext === ".json") {
    try { JSON.parse(readFileSync(f, "utf8")); } catch (e) { errors.push(`${f}: invalid JSON (${e.message})`); }
  } else if (ext === ".html") {
    const t = readFileSync(f, "utf8");
    if (!/<html[^>]+lang=/.test(t)) errors.push(`${f}: missing html lang`);
    if (!/<title[\s>]/.test(t)) errors.push(`${f}: missing title`);
    if (!/class="skip-link"/.test(t)) errors.push(`${f}: missing skip link`);
    if (!/viewport/.test(t)) errors.push(`${f}: missing viewport meta`);
  }
}
if (errors.length) { console.error("Lint failed:\n - " + errors.join("\n - ")); process.exit(1); }
console.log("Lint passed.");

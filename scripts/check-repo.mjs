// Repo checks used by CI (`npm run build` in the plain template, extra step in Next.js).
// Verifies LICENSE, README, disclaimer plumbing, single-constant copy rule, no third-party
// scripts, and scans for key-like strings. No dependencies. MIT.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, extname, basename } from "node:path";

const root = process.cwd();
const IGNORE_DIRS = new Set(["node_modules", ".next", "out", ".git", ".vercel"]);
const SKIP_FILES = new Set(["package-lock.json", "check-repo.mjs"]);
const BINARY = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2", ".pdf", ".zip"]);
const errors = [];
const fail = (msg) => errors.push(msg);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (IGNORE_DIRS.has(name)) continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else if (s.size < 1_000_000 && !BINARY.has(extname(p)) && !SKIP_FILES.has(name)) out.push(p);
  }
  return out;
}
const read = (p) => readFileSync(p, "utf8");
const stripCfg = (t) =>
  t.replace(/<!--cfg:\w+-->[\s\S]*?<!--\/cfg-->/g, "").replace(/<(title|meta)\b[^>]*data-cfg="\w+"[^>]*>(?:[^<]*<\/title>)?/g, ""); // regions the sync script fills from config

// 1. LICENSE and README
if (!existsSync("LICENSE") || !/MIT License/.test(read("LICENSE"))) fail("LICENSE (MIT) missing");
if (!existsSync("README.md")) fail("README.md missing");

// 1b. package.json (and package-lock.json) name = the app's real name: gift-NN-<slug> from the series config, or playing-santa-hub.
// The templates keep their generic names (folders "plain" and "nextjs"). Fixes the copy-the-template-and-forget-to-rename mistake.
if (existsSync("package.json") && !["plain", "nextjs"].includes(basename(root))) {
  const pkgName = JSON.parse(read("package.json")).name;
  const cfgPath = ["series-config.json", "lib/series-config.json"].find((p) => existsSync(p));
  const gifts = cfgPath ? (JSON.parse(read(cfgPath)).gifts || []) : [];
  const valid = new Set(["playing-santa-hub", ...gifts.map((g) => `gift-${String(g.n).padStart(2, "0")}-${g.slug}`)]);
  if (!valid.has(pkgName)) fail(`package.json name "${pkgName}" is not an app name: use gift-NN-<slug> from series-config.json (for example "gift-07-call-home-planner"), never the template name`);
  if (/^gift-\d\d-/.test(basename(root)) && pkgName !== basename(root)) fail(`package.json name "${pkgName}" does not match the folder "${basename(root)}"`);
  if (existsSync("package-lock.json")) {
    const lock = JSON.parse(read("package-lock.json"));
    if (lock.name !== pkgName || (lock.packages && lock.packages[""] && lock.packages[""].name !== pkgName)) fail(`package-lock.json name does not match package.json name "${pkgName}"`);
  }
}

// 2. Config and disclaimer plumbing
const configPath = ["series-config.json", "lib/series-config.json"].find((p) => existsSync(p));
let config = null;
if (!configPath) fail("series-config.json missing");
else {
  config = JSON.parse(read(configPath));
  for (const k of ["seriesName", "titlePattern", "disclaimer"]) if (!config[k]) fail(`config.${k} missing`);
}
const footerPath = ["shell.js", "components/SiteFooter.tsx", "hub.js"].find((p) => existsSync(p));
if (!footerPath) fail("no footer source found (shell.js, components/SiteFooter.tsx or hub.js)");
else if (!/disclaimer/.test(read(footerPath))) fail(`${footerPath} does not render config.disclaimer`);

const files = walk(root);

// 2b. Viewport: HTML entry pages need a viewport meta; Next.js needs a viewport export in app/layout.tsx
for (const f of ["index.html", "public/index.html"]) {
  if (existsSync(f) && !/<meta[^>]+name=["']viewport["'][^>]*width=device-width/i.test(read(f))) fail(`${f}: viewport meta (width=device-width) missing`);
}
if (existsSync("app/layout.tsx") && !/export\s+const\s+viewport\b/.test(read("app/layout.tsx"))) fail("app/layout.tsx: viewport export missing");

// 3. Config constants appear only in the config files (and generated re-exports)
if (config) {
  for (const f of files) {
    const rel = relative(root, f);
    if (/series-config\.(json|js|ts)$/.test(rel) || basename(rel) === "README.md") continue;
    const text = stripCfg(read(f));
    for (const k of ["seriesName", "titlePattern", "disclaimer"]) {
      if (text.includes(config[k])) fail(`${rel}: hard-codes config.${k}`);
    }
  }
}

// 4. No third-party scripts or CDN assets in markup and styles
for (const f of files.filter((p) => /\.(html|css|tsx|jsx)$/.test(p))) {
  const text = stripCfg(read(f));
  if (/<script[^>]+src=["']https?:/i.test(text)) fail(`${relative(root, f)}: third-party script`);
  if (/<link[^>]+href=["']https?:\/\/(fonts|cdn)/i.test(text)) fail(`${relative(root, f)}: external font or CDN link`);
  if (/@import\s+url\(["']?https?:/i.test(text)) fail(`${relative(root, f)}: external CSS import`);
}

// 5. Secrets scan (key-like strings)
const PATTERNS = [
  [/sk-[A-Za-z0-9_-]{20,}/, "API key (sk-...)"],
  [/AKIA[0-9A-Z]{16}/, "AWS access key id"],
  [/gh[pousr]_[A-Za-z0-9]{30,}/, "GitHub token"],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, "Slack token"],
  [/AIza[0-9A-Za-z_-]{35}/, "Google API key"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key block"],
  [/(api[_-]?key|secret|token|password)["']?\s*[:=]\s*["'][A-Za-z0-9_\-/+=]{16,}["']/i, "key-like assignment"],
];
for (const f of files) {
  const text = read(f);
  for (const [re, label] of PATTERNS) if (re.test(text)) fail(`${relative(root, f)}: possible ${label}`);
}

if (errors.length) {
  console.error("Repo check failed:\n - " + errors.join("\n - "));
  process.exit(1);
}
console.log(`Repo check passed (${files.length} files scanned).`);

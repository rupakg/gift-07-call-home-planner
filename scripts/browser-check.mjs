// Optional local browser check (not run in CI): drives headless Chrome over the DevTools protocol.
// Usage: node --experimental-websocket scripts/browser-check.mjs [outDir]
// Checks layout at 320/375/414/768/1100, footer/badge/hub link, people add/remove, zones, date, suggestions, copy, XSS text,
// reduced motion and same-origin requests. Screenshots go to outDir.
import http from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { spawn, spawnSync } from "node:child_process";

const CONFIG = JSON.parse(readFileSync("series-config.json", "utf8"));
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const out = process.argv[2] || join(process.env.TMPDIR || "/tmp", "chp-out");
mkdirSync(out, { recursive: true });
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const requests = [];
const server = http.createServer((req, res) => {
  requests.push(req.url);
  const p = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
  const file = join(root, p === "/" ? "index.html" : p);
  if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" }); res.end(readFileSync(file));
}).listen(0);
const BASE = `http://localhost:${server.address().port}/`;
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=9337", "--no-first-run", "--user-data-dir=" + join(process.env.TMPDIR || "/tmp", "chp-chrome-" + Date.now()), "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tab;
for (let i = 0; i < 50 && !tab; i++) { try { tab = (await (await fetch("http://localhost:9337/json")).json()).find((t) => t.type === "page"); } catch { await sleep(200); } }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
const pageErrors = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === "Runtime.exceptionThrown") pageErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails)); return r.result.result.value; };
const open = async (url) => { await send("Page.navigate", { url: "about:blank" }); await sleep(100); await send("Page.navigate", { url }); await sleep(700); };
const size = (w, h = 800, mobile = w < 600) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile });
const shot = async (name, full = false) => { await ev("window.scrollTo(0,0)"); await sleep(150); const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: full }); writeFileSync(join(out, name + ".png"), Buffer.from(r.result.data, "base64")); };
await send("Page.enable"); await send("Runtime.enable");
let fails = 0;
const check = (ok, msg) => { console.log((ok ? "ok   " : "FAIL ") + msg); if (!ok) fails++; };

const NOHSCROLL = `document.documentElement.scrollWidth <= window.innerWidth`;
const SMALLTAPS = `[...document.querySelectorAll("button:not([hidden]), summary, input:not([type=radio]):not([hidden]), textarea:not(.sr-only), .tap-row")].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5 && e.getBoundingClientRect().height > 0).map(e => e.id || e.className || e.tagName)`;
const setv = (id, v) => ev(`(() => { const e = document.getElementById(${JSON.stringify(id)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);

await open(BASE); await sleep(300); if (pageErrors.length) { console.log(pageErrors); process.exit(1); }
// Fix the browser zone so results are reproducible.
await send("Emulation.setTimezoneOverride", { timezoneId: "America/New_York" });
for (const w of [320, 375, 414, 768, 1100]) {
  await size(w, 900); await open(BASE);
  check(await ev(NOHSCROLL), `${w}px: no horizontal scroll`);
  const small = await ev(SMALLTAPS); check(small.length === 0, `${w}px: tap targets >= 44px ${JSON.stringify(small)}`);
  await ev(`document.getElementById("add-btn").click(); document.getElementById("add-btn").click(); document.getElementById("add-btn").click(); document.getElementById("add-btn").click()`);
  await setv("name-3", "A very long name that keeps going and going");
  check(await ev(NOHSCROLL), `${w}px: no horizontal scroll with 6 people and a long name`);
  const fs = await ev(`Math.min(...[...document.querySelectorAll("input:not(.sr-only), select, textarea:not(.sr-only)")].filter(e => e.offsetParent).map(t => parseFloat(getComputedStyle(t).fontSize)))`);
  check(fs >= 16, `${w}px: input font >= 16px (${fs})`);
  await shot(`w${w}`, true);
}
await size(375, 800); await open(BASE);
check(await ev(`document.querySelector(".site-footer").textContent.includes(${JSON.stringify(CONFIG.disclaimer)})`), "footer shows the disclaimer constant");
check(await ev(`!!document.querySelector(".site-footer a[href*='opensource.org']") && document.querySelector(".badge").textContent === "Gift 7" && [...document.querySelectorAll(".site-footer a")].some(a => a.textContent === "All the gifts" && a.href === ${JSON.stringify(CONFIG.hubUrl)})`), "footer: MIT link, Gift 7 badge (no total), hub link");
check(await ev(`document.title.includes("Call Home Planner") && document.querySelectorAll("#people .person").length === 2`), "title and two people");
check(await ev(`document.getElementById("zone-1").value === "America/New_York" && document.getElementById("name-1").labels[0].textContent.length > 0`), "me preselected to the browser zone; inputs labelled");
check(await ev(`[...document.querySelectorAll("input, select")].filter(e => !e.hidden && e.offsetParent).every(e => e.labels && e.labels.length || e.getAttribute("aria-label"))`), "every visible input has a label");
check(await ev(`document.getElementById("caveat").textContent === "Check near daylight-saving changes and confirm with everyone."`), "caveat visible");
// default date: next Dec 25 or today
const today = await ev(`new Date().toISOString().slice(0,10)`);
const dv = await ev(`document.getElementById("date").value`);
check(/^\d{4}-12-25$/.test(dv) || dv === today, "default date is Dec 25 or today: " + dv);
// Worked example in the UI: New York + Kolkata on Dec 25 2026
await setv("date", "2026-12-25"); await setv("zone-2", "Asia/Kolkata");
await ev(`(() => { const s = document.getElementById("zone-2"); s.value = "Asia/Kolkata"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
let picks = await ev(`[...document.querySelectorAll(".pick-card")].map(c => c.textContent)`);
check(picks.length === 3 && picks[0].includes("8:00 AM") && picks[0].includes("6:30 PM"), "NY + Kolkata: 3 options, first is 8:00 AM / 6:30 PM: " + JSON.stringify(picks[0]));
check(await ev(`document.querySelectorAll(".strip .cell.pick").length > 0 && document.querySelectorAll(".row").length === 3`), "strips drawn (3 rows) with suggested starts outlined");
// Time tags above each outlined cell: one per suggestion per row, own-zone text, inside the strip, never overlapping.
const TAGS = `(() => { const out = { rows: [], overlap: false, outside: false };
  document.querySelectorAll("#strips .row").forEach((row) => {
    const sr = row.querySelector(".strip").getBoundingClientRect();
    const tags = [...row.querySelectorAll(".pick-tag")];
    out.rows.push(tags.map((g) => g.textContent));
    const rects = tags.map((g) => g.getBoundingClientRect());
    rects.forEach((r, i) => { if (r.left < sr.left - 0.5 || r.right > sr.right + 0.5 || r.bottom > sr.top + 0.5) out.outside = true;
      rects.slice(i + 1).forEach((q) => { if (r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom) out.overlap = true; }); });
  });
  return out; })()`;
for (const w of [320, 375, 768, 1100]) {
  await size(w, 900);
  const g = await ev(TAGS);
  check(g.rows.length === 3 && g.rows.every((r) => r.length === 3), `${w}px: 3 time tags on each of 3 rows`);
  check(!g.overlap && !g.outside, `${w}px: time tags do not overlap and stay inside the strip`);
  if (w === 375) check(g.rows[0].join() === "8:00 AM,9:00 AM,10:00 AM" && g.rows[2].join() === "6:30 PM,7:30 PM,8:30 PM", "tag text is each row's own local time: " + JSON.stringify(g.rows));
  check(await ev(NOHSCROLL), `${w}px: no horizontal scroll with time tags`);
  if (w === 375 || w === 1100) { await ev(`document.getElementById("strips").scrollIntoView()`); await sleep(150); const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, `tags-${w}.png`), Buffer.from(r.result.data, "base64")); }
}
// Choosing an option: Option 1 starts chosen; picking Option 2 turns its band, tag and stem green in every timeline.
await size(1100, 900);
const SEL = `(() => ({ cells: [...document.querySelectorAll("#strips .cell.pick.sel")].length, rows: [...document.querySelectorAll("#strips .row")].map((r) => [...r.querySelectorAll(".pick-tag.sel")].map((g) => g.textContent).join()), checked: document.querySelector(".pick-radio:checked").value, chosen: [...document.querySelectorAll(".pick-radio:checked + .pick-label .pick-chosen")].length }))()`;
let sel = await ev(SEL);
check(sel.checked === "0" && sel.cells === 3 && sel.rows.join("|") === "8:00 AM|8:00 AM|6:30 PM", "Option 1 is chosen by default, green in all 3 timelines: " + JSON.stringify(sel));
await ev(`document.querySelector('label[for="pick-1"]').click()`); await sleep(150);
sel = await ev(SEL);
check(sel.checked === "1" && sel.cells === 3 && sel.rows.join("|") === "9:00 AM|9:00 AM|7:30 PM" && sel.chosen === 1, "clicking Option 2 moves the green rectangles and tags: " + JSON.stringify(sel));
check(await ev(`getComputedStyle(document.querySelector("#strips .cell.pick.sel")).outlineColor === "rgb(30, 122, 60)" && getComputedStyle(document.querySelector("#strips .cell.pick:not(.sel)")).outlineColor !== "rgb(30, 122, 60)"`), "chosen band outline is green, the others are not");
// Keyboard: arrow key on the radio group moves the choice.
await ev(`document.getElementById("pick-1").focus()`);
await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 }); await sleep(150);
sel = await ev(SEL);
check(sel.checked === "2" && sel.rows.join("|") === "10:00 AM|10:00 AM|8:30 PM", "ArrowRight chooses Option 3: " + JSON.stringify(sel));
// The choice survives a re-render that keeps the same suggestions (change the call length back and forth is not needed; nudge a name).
await setv("name-2", "Gran"); await sleep(150);
check((await ev(SEL)).checked === "2", "choice survives editing a name");
await send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin: new URL(BASE).origin });
await ev(`document.getElementById("copy-btn").click()`); await sleep(300);
{ const txt = await ev(`document.getElementById("copy-fallback").value || ""`); const clip = await ev(`navigator.clipboard.readText().catch(() => "")`);
  const s = clip || txt; check(s.split("(chosen)").length === 2 && s.indexOf("Option 3 (chosen)") > 0 && s.indexOf("Option 3 (chosen)") < s.indexOf("Other options:") && s.indexOf("Other options:") < s.indexOf("Option 1") && s.indexOf("Option 1") < s.indexOf("Option 2"), "Copy summary: chosen first, then Other options: with the rest: " + JSON.stringify(s.split("\n").filter((l) => l.startsWith("Option") || l.startsWith("Other")))); }
await setv("name-2", "Home"); await sleep(100);
await ev(`document.getElementById("pick-0").click()`); await sleep(100);
{ const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true }); writeFileSync(join(out, "chosen-1100.png"), Buffer.from(r.result.data, "base64")); }
// Hover: pointing at a band highlights exactly its own time tag, and leaving clears it.
await size(1100, 900);
await ev(`document.getElementById("strips").scrollIntoView()`); await sleep(150);
const bandPt = await ev(`(() => { const c = document.querySelectorAll("#strips .row")[2].querySelectorAll(".cell.pick")[1]; const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, i: c.dataset.i }; })()`);
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: bandPt.x, y: bandPt.y }); await sleep(250);
const hot = await ev(`[...document.querySelectorAll(".pick-tag.hot")].map((g) => g.closest(".row").querySelector(".row-title strong").textContent + ":" + g.dataset.i + ":" + g.textContent)`);
check(hot.length === 1 && hot[0] === "Home:" + bandPt.i + ":7:30 PM", "hover on a band highlights only its own tag: " + JSON.stringify(hot));
{ const r = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: Math.max(0, bandPt.y + (await ev(`window.scrollY`)) - 190), width: 1100, height: 260, scale: 1 } }); writeFileSync(join(out, "hover-1100.png"), Buffer.from(r.result.data, "base64")); }
check(await ev(`getComputedStyle(document.querySelector(".pick-tag.hot")).backgroundColor !== getComputedStyle(document.querySelector(".pick-tag:not(.hot)")).backgroundColor`), "highlighted tag looks different");
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 }); await sleep(250);
check(await ev(`document.querySelectorAll(".pick-tag.hot").length === 0`), "moving away clears the highlight");
check(await ev(`parseFloat(getComputedStyle(document.querySelector(".pick-tag")).fontSize) <= 11.5`), "tag text is small (11px)");
const gaps = await ev(`(() => { const r = [...document.querySelectorAll("#strips .row")[0].querySelectorAll(".pick-tag")].map((g) => g.getBoundingClientRect()).sort((a, b) => a.top - b.top); return r.slice(1).map((q, k) => q.top - r[k].bottom); })()`);
check(gaps.length === 2 && gaps.every((g) => g >= 3.5), "stacked tags have a gap: " + JSON.stringify(gaps));
await size(375, 800);
// No overlap
await ev(`(() => { const s = document.getElementById("zone-2"); s.value = "Australia/Sydney"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
await ev(`(() => { const s = document.getElementById("zone-1"); s.value = "Europe/London"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
await setv("from", "9"); await setv("to", "17");
check(await ev(`!document.getElementById("no-overlap").hidden && document.getElementById("no-overlap").textContent.startsWith("No time works for everyone") && document.querySelectorAll(".pick-card").length === 0`), "no overlap: says so plainly");
await setv("from", "8"); await setv("to", "22");
// DST change date: 23-hour day
await ev(`(() => { const s = document.getElementById("zone-1"); s.value = "America/New_York"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
await setv("date", "2026-03-08");
check(await ev(`document.getElementById("date-status").textContent.includes("23 hours") && document.getElementById("date-status").textContent.includes("daylight-saving") && document.querySelector(".strip").children.length === 46`), "DST date: 46 slots and heads-up shown");
await setv("date", "2026-12-25");
// add/remove
await ev(`document.getElementById("add-btn").click()`);
check(await ev(`document.querySelectorAll("#people .person").length === 3 && document.activeElement.id.startsWith("name-")`), "add person focuses the new name");
await ev(`document.querySelector(".rm").click()`);
check(await ev(`document.querySelectorAll("#people .person").length === 2 && document.activeElement.id === "add-btn"`), "remove returns focus to Add");
await ev(`for (let i = 0; i < 6; i++) document.getElementById("add-btn").click()`);
check(await ev(`document.querySelectorAll("#people .person").length === 6 && document.getElementById("add-btn").disabled`), "capped at 6 people");
// XSS
await setv("name-2", `<img src=x onerror="window.__x=1">`);
check(await ev(`!window.__x && !document.querySelector("#picks img, #strips img") && document.getElementById("strips").textContent.includes("<img src=x")`), "names shown as text, not run");
// copy
await open(BASE); await setv("date", "2026-12-25");
await send("Emulation.setFocusEmulationEnabled", { enabled: true });
await send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin: new URL(BASE).origin });
await ev(`document.getElementById("copy-btn").focus(); document.getElementById("copy-btn").click()`); await sleep(300);
check(await ev(`document.getElementById("copy-status").textContent.startsWith("Copied")`), "copy: status says Copied");
const clip = await ev(`navigator.clipboard.readText().catch(() => "NOREAD")`);
check(clip === "NOREAD" || (clip.startsWith("Call plan for Fri, Dec 25, 2026") && clip.includes("Check near daylight-saving")), "copy: clipboard holds the summary (" + (clip === "NOREAD" ? "read blocked" : "read back") + ")");
// keyboard focus visible
await ev(`document.getElementById("date").focus()`);
check(await ev(`parseFloat(getComputedStyle(document.activeElement).outlineWidth) > 0`), "focus is visible on a field");
// tab order reaches add button before results
check(await ev(`(() => { const order = [...document.querySelectorAll("a[href], button:not(:disabled), input:not([hidden]):not([tabindex='-1']), select")].map(e => e.id); return order.indexOf("name-1") < order.indexOf("add-btn") && order.indexOf("add-btn") < order.indexOf("date") && order.indexOf("date") < order.indexOf("copy-btn"); })()`), "tab order follows the page order");
// reduced motion
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }); await open(BASE);
check(await ev(`getComputedStyle(document.querySelector(".hero-art .orbit")).animationName === "none"`), "reduced motion: hero art does not animate");
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
await size(1100, 900); await open(BASE); await setv("date", "2026-12-25"); await shot("desktop");
check(pageErrors.length === 0, "no page errors " + JSON.stringify(pageErrors));
check(requests.every((u) => u.startsWith("/")), "only same-origin requests: " + requests.length);
console.log(fails ? `${fails} FAILED` : "all browser checks passed");
chrome.kill(); server.close(); process.exit(fails ? 1 : 0);

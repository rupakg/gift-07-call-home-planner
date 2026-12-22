// Entry point. Reads the gift number from <html data-gift>, applies theme, renders shell, wires share.
import config from "./series-config.js";
import { getGift, renderHeader, renderFooter, applyGiftTheme } from "./shell.js";
import { initShare } from "./share.js";
import { ZONES, MIN_PEOPLE, MAX_PEOPLE, MAX_NAME, CAVEAT, NO_OVERLAP_MESSAGE, analyze, summaryText, parseYMD, ymdString, defaultDate, localParts, offsetMinutes, formatOffset, formatClock, cleanName, dayOffsetLabel, SLOT_MIN } from "./tz.js";

const gift = getGift(document.documentElement.dataset.gift);
if (!gift) throw new Error("Set <html data-gift> to a gift number from series-config.json");

applyGiftTheme(gift);
renderHeader(document.getElementById("site-header"));
renderFooter(document.getElementById("site-footer"), gift);
initShare({
  button: document.getElementById("share-btn"),
  status: document.getElementById("share-status"),
  fallbackInput: document.getElementById("share-fallback"),
  title: `${gift.name} | ${config.seriesName}`,
});

// ---- Call Home Planner ----
const $ = (id) => document.getElementById(id);

function mk(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "text") n.textContent = v;
    else if (k === "class") n.className = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids);
  return n;
}

const deviceZone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } })();
const cityOf = new Map(ZONES);
const zoneLabel = (z) => cityOf.get(z) || z.replace(/_/g, " ").split("/").pop();
const guessOther = deviceZone === "Asia/Kolkata" ? "America/New_York" : "Asia/Kolkata";

const state = { people: [{ name: "Me", zone: deviceZone }, { name: "Home", zone: guessOther }], selUtc: null };
const todayParts = localParts(deviceZone, Date.now());
$("date").value = ymdString(defaultDate({ y: todayParts.y, mo: todayParts.mo, d: todayParts.d }));

// Friendly-hours selects: every hour; "to" goes up to 12:00 AM (24:00).
for (let h = 0; h < 24; h++) $("from").append(mk("option", { value: String(h), text: formatClock(h * 60) }));
for (let h = 1; h <= 24; h++) $("to").append(mk("option", { value: String(h), text: h === 24 ? "12:00 AM (midnight)" : formatClock(h * 60) }));
$("from").value = "8"; $("to").value = "22";

let nextId = 1;
function zoneOptions(sel, current) {
  const known = ZONES.some(([id]) => id === current);
  const ids = known ? ZONES.map(([id]) => id) : [current, ...ZONES.map(([id]) => id)];
  sel.replaceChildren(...ids.map((id) => mk("option", { value: id, text: id })));
  sel.value = current;
}
function refreshZoneLabels() {
  const ymd = parseYMD($("date").value);
  const noon = ymd ? Date.UTC(ymd.y, ymd.mo - 1, ymd.d, 12) : Date.now();
  for (const sel of document.querySelectorAll("select.zone")) {
    for (const o of sel.options) {
      const off = formatOffset(offsetMinutes(o.value, noon));
      o.textContent = `${zoneLabel(o.value)} (${off})`;
      if (o.value === deviceZone && !cityOf.has(o.value)) o.textContent = `This device: ${zoneLabel(o.value)} (${off})`;
    }
  }
}

function renderPeople() {
  const ul = $("people");
  ul.replaceChildren();
  state.people.forEach((p, i) => {
    const nid = `name-${p.id ??= nextId++}`, zid = `zone-${p.id}`;
    const name = mk("input", { id: nid, type: "text", maxlength: String(MAX_NAME), autocomplete: "off", value: p.name, placeholder: i === 0 ? "Me" : `Person ${i + 1}` });
    name.value = p.name;
    name.addEventListener("input", () => { p.name = name.value; update(); });
    const sel = mk("select", { id: zid, class: "zone" });
    zoneOptions(sel, p.zone);
    sel.addEventListener("change", () => { p.zone = sel.value; update(); });
    const li = mk("li", { class: "person" },
      mk("div", { class: "field" }, mk("label", { for: nid, text: i === 0 ? "Your name" : `Person ${i + 1} name` }), name),
      mk("div", { class: "field" }, mk("label", { for: zid, text: i === 0 ? "Your time zone" : `Person ${i + 1} time zone` }), sel));
    if (i >= MIN_PEOPLE) {
      const rm = mk("button", { type: "button", class: "btn btn--ghost rm", "aria-label": `Remove ${cleanName(p.name, `person ${i + 1}`)}`, text: "Remove" });
      rm.addEventListener("click", () => {
        state.people.splice(i, 1);
        renderPeople(); update();
        $("people-status").textContent = `Removed. ${state.people.length} people.`;
        $("add-btn").focus();
      });
      li.append(rm);
    }
    ul.append(li);
  });
  $("add-btn").disabled = state.people.length >= MAX_PEOPLE;
  refreshZoneLabels();
}

$("add-btn").addEventListener("click", () => {
  if (state.people.length >= MAX_PEOPLE) return;
  const used = new Set(state.people.map((p) => p.zone));
  const pick = ["Europe/London", "America/Los_Angeles", "Asia/Tokyo", "Australia/Sydney", "Europe/Paris"].find((z) => !used.has(z)) || "UTC";
  state.people.push({ name: "", zone: pick });
  renderPeople();
  const last = state.people.at(-1);
  $(`name-${last.id}`).focus();
  $("people-status").textContent = `Added. ${state.people.length} people. ${state.people.length >= MAX_PEOPLE ? "That is the maximum." : ""}`;
  update();
});

function people() { return state.people.map((p, i) => ({ name: cleanName(p.name, i === 0 ? "Me" : `Person ${i + 1}`), zone: p.zone })); }

let last = null;
function renderStrips(res, ppl) {
  const box = $("strips");
  box.replaceChildren();
  const n = res.slots.length;
  const pickIdx = new Set();
  for (const s of res.suggestions) {
    const i = res.slots.findIndex((x) => x.utc === s.utc);
    pickIdx.add(i);
  }
  const mkRow = (title, sub, cells, tickFor, label) => {
    const strip = mk("div", { class: "strip", role: "img", "aria-label": label });
    strip.style.setProperty("--n", String(n));
    cells.forEach((c) => strip.append(c));
    const ticks = mk("div", { class: "ticks", "aria-hidden": "true" });
    ticks.style.setProperty("--n", String(n));
    res.slots.forEach((s, i) => {
      if (s.per[0].minutes % 360 !== 0) return;
      const t = tickFor(i);
      const el = mk("span", { class: "tick" }, t.time, ...(t.day ? [mk("br"), mk("span", { class: "dayoff", text: t.day })] : []));
      el.style.gridColumn = `${i + 1} / span ${Math.min(12, n - i)}`;
      ticks.append(el);
    });
    // Small time tags above each outlined (suggested) cell, in this row's own local time. Positioned by layoutPickTags().
    const tags = mk("div", { class: "pick-tags", "aria-hidden": "true" });
    [...pickIdx].sort((a, b) => a - b).forEach((i) => {
      const t = tickFor(i);
      tags.append(mk("span", { class: "pick-tag", "data-i": String(i), text: t.day ? `${t.time} (${t.day})` : t.time }), mk("span", { class: "pick-stem", "data-i": String(i) }));
    });
    return mk("div", { class: "row" }, mk("p", { class: "row-title" }, mk("strong", { text: title }), sub ? mk("span", { class: "row-sub", text: ` ${sub}` }) : ""), tags, strip, ticks);
  };
  // Everyone row first.
  const allCells = res.slots.map((s, i) => mk("span", { class: "cell" + (s.all ? " all" : "") + (pickIdx.has(i) ? " pick" : ""), ...(pickIdx.has(i) ? { "data-i": String(i) } : {}) }));
  const label = res.noOverlap ? "Everyone: no shared friendly time on this date." : `Everyone: ${res.friendlySlots} shared half-hour slots, ${res.suggestions.length} suggested.`;
  box.append(mkRow("Everyone", "(your timeline)", allCells, (i) => ({ time: formatClock(res.slots[i].per[0].minutes), day: "" }), label));
  ppl.forEach((p, j) => {
    const cells = res.slots.map((s, i) => mk("span", { class: "cell" + (s.per[j].friendly ? " on" : "") + (pickIdx.has(i) ? " pick" : ""), ...(pickIdx.has(i) ? { "data-i": String(i) } : {}) }));
    const on = res.slots.filter((s) => s.per[j].friendly).length;
    const off = formatOffset(offsetMinutes(p.zone, res.slots[0].utc));
    box.append(mkRow(p.name, `${zoneLabel(p.zone)}, ${off}`, cells,
      (i) => ({ time: formatClock(res.slots[i].per[j].minutes), day: dayOffsetLabel(res.slots[i].per[j].dayOffset) }),
      `${p.name}: ${on} friendly half-hour slots on this timeline.`));
  });
}

const TAG_H = 18; // px per tag level (14 px tag + 4 px gap); keep in sync with .pick-tag height in styles.css
// Place each tag starting at its cell (clamped to the strip) as a staircase: the leftmost tag sits highest and a tag
// that would overlap one to its right goes one level above it, so a stem never passes through another tag.
function layoutPickTags() {
  document.querySelectorAll("#strips .row").forEach((row) => {
    const strip = row.querySelector(".strip"), box = row.querySelector(".pick-tags");
    const tags = [...box.querySelectorAll(".pick-tag")];
    if (!tags.length) { box.style.height = "0px"; return; }
    const W = strip.clientWidth, n = Number(strip.style.getPropertyValue("--n")) || 48;
    const placed = []; // tags to the right of the one being placed
    let levels = 0;
    for (const tag of tags.reverse()) {
      const w = tag.offsetWidth, cx = ((Number(tag.dataset.i) + 0.5) / n) * W;
      const left = Math.max(0, Math.min(cx - 4, W - w));
      let L = 0;
      for (const o of placed) if (o.left < left + w + 4) L = Math.max(L, o.level + 1);
      placed.push({ left, level: L });
      levels = Math.max(levels, L + 1);
      const stem = box.querySelector(`.pick-stem[data-i="${tag.dataset.i}"]`);
      tag.style.left = `${left}px`; tag.style.bottom = `${L * TAG_H + 3}px`;
      stem.style.left = `${cx}px`; stem.style.height = `${L * TAG_H + 3}px`;
    }
    box.style.height = `${levels * TAG_H + 3}px`;
  });
}
// Hovering an outlined band highlights its time tag (same row, same slot).
function hotTag(e, on) {
  const cell = e.target.closest && e.target.closest(".cell.pick");
  if (!cell) return;
  const tag = cell.closest(".row").querySelector(`.pick-tag[data-i="${cell.dataset.i}"]`);
  if (tag) tag.classList.toggle("hot", on);
}
$("strips").addEventListener("pointerover", (e) => hotTag(e, true));
$("strips").addEventListener("pointerout", (e) => hotTag(e, false));
// Mark the chosen option's band, tag and stem (green) in every timeline.
function applySelection() {
  if (!last) return;
  const k = last.res.suggestions.findIndex((s) => s.utc === state.selUtc);
  const i = k < 0 ? -1 : last.res.slots.findIndex((x) => x.utc === state.selUtc);
  document.querySelectorAll("#strips [data-i]").forEach((el) => el.classList.toggle("sel", Number(el.dataset.i) === i));
}
let tagFrame = 0;
window.addEventListener("resize", () => { cancelAnimationFrame(tagFrame); tagFrame = requestAnimationFrame(layoutPickTags); });

function renderPicks(res) {
  const ol = $("picks");
  ol.replaceChildren();
  $("no-overlap").hidden = !res.noOverlap;
  $("no-overlap").textContent = res.noOverlap ? NO_OVERLAP_MESSAGE : "";
  // The chosen option survives re-renders while its start time is still suggested; otherwise Option 1.
  let sel = res.suggestions.findIndex((s) => s.utc === state.selUtc);
  if (sel < 0) sel = 0;
  state.selUtc = res.suggestions.length ? res.suggestions[sel].utc : null;
  res.suggestions.forEach((s, k) => {
    const rows = s.people.map((p) => mk("span", { class: "pick-person" }, mk("span", { class: "who", text: `${p.name} ` }), mk("span", { class: "where", text: `(${zoneLabel(p.zone)}) ` }),
      mk("strong", { text: `${p.weekday} ${p.time}` }), p.dayLabel ? mk("span", { class: "dayoff", text: ` ${p.dayLabel}` }) : ""));
    const radio = mk("input", { type: "radio", name: "pick", id: `pick-${k}`, class: "pick-radio sr-only", value: String(k) });
    radio.checked = k === sel;
    radio.addEventListener("change", () => { state.selUtc = s.utc; applySelection(); });
    const label = mk("label", { class: "pick-label", for: `pick-${k}` }, mk("span", { class: "pick-title" }, `Option ${k + 1}`, mk("span", { class: "pick-chosen", text: " \u2713 Chosen" })), mk("span", { class: "pick-people" }, ...rows));
    ol.append(mk("li", { class: "pick-card" }, radio, label));
  });
  $("copy-btn").disabled = false;
}

function update() {
  const ppl = people();
  refreshZoneLabels();
  const res = analyze(ppl, { date: $("date").value, startHour: Number($("from").value), endHour: Number($("to").value), durationMin: Number($("len").value) });
  $("copy-status").textContent = "";
  if (res.error) {
    last = null;
    $("picks").replaceChildren(); $("strips").replaceChildren();
    $("no-overlap").hidden = false; $("no-overlap").textContent = res.error;
    $("copy-btn").disabled = true; $("date-status").textContent = "";
    return;
  }
  last = { ppl, res };
  renderPicks(res);
  renderStrips(res, ppl);
  layoutPickTags();
  applySelection();
  const lenMin = res.dayLengthMin;
  $("date-status").textContent = lenMin === 1440 ? "" : `Heads up: ${ppl[0].name}'s day on this date has ${lenMin / 60} hours because the clocks change. ${CAVEAT}`;
  $("strip-intro").textContent = `Each strip is ${ppl[0].name === "Me" ? "your" : `${ppl[0].name}'s`} ${lenMin / 60}-hour day, in half-hour steps. Times under each strip are that person's own local time.`;
}

$("caveat").textContent = CAVEAT;
for (const id of ["date", "from", "to", "len"]) $(id).addEventListener("input", update);
$("date").addEventListener("change", update);

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const fb = $("copy-fallback");
    fb.value = text;
    fb.removeAttribute("aria-hidden");
    fb.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    fb.setAttribute("aria-hidden", "true");
    fb.blur();
    return ok;
  }
}
$("copy-btn").addEventListener("click", async () => {
  if (!last) return;
  const ok = await copyText(summaryText(last.ppl, last.res, zoneLabel, state.selUtc));
  $("copy-status").textContent = ok ? "Copied. Paste it into a message to everyone." : "Could not copy automatically. Select the times above and copy them by hand.";
});

renderPeople();
update();

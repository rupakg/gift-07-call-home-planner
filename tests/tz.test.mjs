import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ZONES, isValidZone, offsetMinutes, formatOffset, parseYMD, buildSlots, analyze, summaryText, defaultDate, cleanName, formatClock, dayOffsetLabel, addDays, CAVEAT, NO_OVERLAP_MESSAGE, MAX_NAME } from "../tz.js";

const at = (iso) => Date.parse(iso);
const people2 = (a, b) => [{ name: "Me", zone: a }, { name: "Home", zone: b }];

// ---- Worked example 1: a daylight-saving change date (US spring forward, Sun 2026-03-08, 2:00 AM -> 3:00 AM) ----
// Hand check: New York is UTC-5 until 07:00 UTC, then UTC-4. London is UTC+0 (its change is Mar 29).
// Friendly hours 8:00-22:00 local. Mar 7: NY 8:00 = 13:00 UTC, London ends at 22:00 UTC (NY 17:00): 9 h = 18 slots.
// Mar 8: NY 8:00 = 12:00 UTC (EDT), overlap ends 22:00 UTC = NY 18:00: 10 h = 20 slots. The NY day is 23 h = 46 slots.
test("worked example 1: DST change date moves the overlap by an hour", () => {
  assert.equal(offsetMinutes("America/New_York", at("2026-03-08T06:59:00Z")), -300);
  assert.equal(offsetMinutes("America/New_York", at("2026-03-08T07:00:00Z")), -240);
  const ny = people2("America/New_York", "Europe/London");
  const before = analyze(ny, { date: "2026-03-07", startHour: 8, endHour: 22, durationMin: 30 });
  const change = analyze(ny, { date: "2026-03-08", startHour: 8, endHour: 22, durationMin: 30 });
  assert.equal(before.slots.length, 48);
  assert.equal(before.friendlySlots, 18);
  assert.equal(change.slots.length, 46);
  assert.equal(change.dayLengthMin, 23 * 60);
  assert.equal(change.friendlySlots, 20);
  // Last friendly NY slot on Mar 8 is 17:30 EDT = 21:30 UTC = 21:30 London.
  const last = [...change.slots].reverse().find((s) => s.all);
  assert.equal(last.utc, at("2026-03-08T21:30:00Z"));
  assert.equal(last.per[0].minutes, 17 * 60 + 30);
  assert.equal(last.per[1].minutes, 21 * 60 + 30);
});

test("autumn change day has 25 hours (50 slots)", () => {
  assert.equal(buildSlots("America/New_York", parseYMD("2026-11-01")).length, 50);
  assert.equal(buildSlots("Europe/London", parseYMD("2026-10-25")).length, 50);
});

// ---- Cross-zone DST gap: US and UK change on different dates ----
// US springs forward Mar 8, 2026; the UK on Mar 29. Between them (Mar 8-28) New York is UTC-4 and London UTC+0,
// so the usual 5 h gap shrinks to 4 h. The same happens Oct 25 - Oct 31 in autumn (UK falls back Oct 25, US Nov 1).
// Friendly 8:00-22:00 local. Hand check, New York first (its day is 24 h = 48 slots, 04:00 UTC to 04:00 UTC):
//   Mar 5  (both standard): NY 8:00 = 13:00 UTC, London ends 22:00 UTC -> 9 h = 18 slots; gap 5 h.
//   Mar 15 (US DST only):   NY 8:00 = 12:00 UTC, London ends 22:00 UTC -> 10 h = 20 slots; gap 4 h.
//   Mar 30 (both DST):      London = UTC+1 so friendly 07:00-21:00 UTC; NY 12:00 UTC start -> 9 h = 18 slots; gap 5 h.
//   Oct 28 (UK back, US DST): same as Mar 15 -> 20 slots; gap 4 h.
test("cross-zone DST: New York to London gap is 4 h only between the two change dates", () => {
  const ny = people2("America/New_York", "Europe/London");
  const opts = { startHour: 8, endHour: 22, durationMin: 30 };
  const cases = [["2026-03-05", 18, 5], ["2026-03-15", 20, 4], ["2026-03-30", 18, 5], ["2026-10-28", 20, 4], ["2026-11-04", 18, 5]];
  for (const [date, slots, gapHours] of cases) {
    const r = analyze(ny, { date, ...opts });
    assert.equal(r.slots.length, 48, date);
    assert.equal(r.friendlySlots, slots, date);
    const first = r.slots.find((s) => s.all);
    assert.equal(first.per[0].minutes, 8 * 60, date);
    assert.equal(first.per[1].minutes, (8 + gapHours) * 60, date);
  }
  // Mar 15 detail: the last friendly slot is 21:30 UTC = 17:30 EDT = 21:30 London.
  const mar15 = analyze(ny, { date: "2026-03-15", ...opts });
  const last = [...mar15.slots].reverse().find((s) => s.all);
  assert.equal(last.utc, at("2026-03-15T21:30:00Z"));
  assert.deepEqual([last.per[0].minutes, last.per[1].minutes], [17 * 60 + 30, 21 * 60 + 30]);
});

// UK change day with the UK person first: London springs forward Sun 2026-03-29 (01:00 GMT -> 02:00 BST), a 23 h day.
// London is first so its day gives 46 slots. Friendly London 8:00-22:00 BST = 07:00-21:00 UTC; New York is on EDT (UTC-4)
// so friendly 12:00-02:00 UTC. Overlap 12:00-21:00 UTC = 9 h = 18 slots; first slot is London 13:00 BST = New York 8:00 EDT.
test("cross-zone DST: UK change day with London first has 46 slots and the right overlap", () => {
  const r = analyze(people2("Europe/London", "America/New_York"), { date: "2026-03-29", startHour: 8, endHour: 22, durationMin: 30 });
  assert.equal(r.slots.length, 46);
  assert.equal(r.dayLengthMin, 23 * 60);
  assert.equal(r.friendlySlots, 18);
  const first = r.slots.find((s) => s.all);
  assert.equal(first.utc, at("2026-03-29T12:00:00Z"));
  assert.deepEqual([first.per[0].minutes, first.per[1].minutes], [13 * 60, 8 * 60]);
});

// ---- Worked example 2: half-hour and 45-minute zones ----
// Kolkata is UTC+5:30, Kathmandu UTC+5:45, New York UTC-5 on Dec 25. Friendly 8:00-22:00.
// Kolkata window = 02:30-16:30 UTC; New York window = 13:00-03:00 UTC. Overlap 13:00-16:30 UTC = 3.5 h = 7 slots
// = 18:30-22:00 IST = 8:00-11:30 EST. One more slot exists at the very start of the Kolkata day: 02:30-03:00 UTC is
// 8:00 IST and 9:30 PM the evening before (-1 day) in New York, so 8 friendly slots in all. Ties in score go to the earliest slot, then picks are at least 60 min apart:
// 18:30, 19:30, 20:30 IST = 8:00, 9:00, 10:00 AM in New York.
test("worked example 2: India and New York", () => {
  assert.equal(offsetMinutes("Asia/Kolkata", at("2026-12-25T00:00:00Z")), 330);
  assert.equal(formatOffset(330), "UTC+5:30");
  assert.equal(formatOffset(-300), "UTC-5");
  const r = analyze(people2("Asia/Kolkata", "America/New_York"), { date: "2026-12-25", startHour: 8, endHour: 22, durationMin: 30 });
  assert.equal(r.friendlySlots, 8);
  const early = r.slots.find((s) => s.all && s.per[1].dayOffset === -1);
  assert.deepEqual([early.per[0].minutes, early.per[1].minutes], [8 * 60, 21 * 60 + 30]);
  assert.deepEqual(r.suggestions.map((s) => [s.people[0].time, s.people[1].time]), [["6:30 PM", "8:00 AM"], ["7:30 PM", "9:00 AM"], ["8:30 PM", "10:00 AM"]]);
  assert.ok(r.suggestions.every((s) => s.people.every((p) => p.dayOffset === 0)));
});

test("worked example 2b: Kathmandu is 15 minutes ahead of Kolkata", () => {
  assert.equal(offsetMinutes("Asia/Kathmandu", at("2026-12-25T00:00:00Z")), 345);
  // India 8:00 IST = 02:30 UTC = 8:15 NPT; India slot 21:00 = 15:30 UTC = 21:15 NPT (ends 21:45, inside 22:00); 21:30 IST is out.
  const r = analyze(people2("Asia/Kolkata", "Asia/Kathmandu"), { date: "2026-12-25", startHour: 8, endHour: 22, durationMin: 30 });
  assert.equal(r.friendlySlots, 27);
  const friendly = r.slots.filter((s) => s.all);
  assert.deepEqual([friendly[0].per[0].minutes, friendly[0].per[1].minutes], [8 * 60, 8 * 60 + 15]);
  assert.deepEqual([friendly.at(-1).per[0].minutes, friendly.at(-1).per[1].minutes], [21 * 60, 21 * 60 + 15]);
});

// ---- Worked example 3: no overlap ----
// Sydney is UTC+11 (AEDT) and London UTC+0 on Dec 25. With friendly hours 9:00-17:00, London = 09:00-17:00 UTC,
// Sydney = 22:00 (day before)-06:00 UTC. They never meet. With the default 8:00-22:00 London = 08:00-22:00 UTC and
// Sydney = 21:00 (day before)-11:00 UTC, so they share 08:00-11:00 UTC (6 slots) and 21:00-22:00 UTC (2 slots, Sydney's 8:00-9:00 AM on Dec 26) = 8 slots.
test("worked example 3: no overlap says so plainly", () => {
  const p = people2("Europe/London", "Australia/Sydney");
  const none = analyze(p, { date: "2026-12-25", startHour: 9, endHour: 17, durationMin: 30 });
  assert.equal(none.noOverlap, true);
  assert.equal(none.friendlySlots, 0);
  assert.deepEqual(none.suggestions, []);
  const text = summaryText(p, none);
  assert.ok(text.includes(NO_OVERLAP_MESSAGE) && NO_OVERLAP_MESSAGE.startsWith("No time works for everyone"));
  assert.ok(!/Option 1/.test(text));
  const wide = analyze(p, { date: "2026-12-25", startHour: 8, endHour: 22, durationMin: 30 });
  assert.equal(wide.friendlySlots, 8);
  assert.equal(wide.noOverlap, false);
});

// ---- More behaviour ----
test("day offsets: a Sydney person at a London evening call is on the next day", () => {
  const r = analyze(people2("Europe/London", "Australia/Sydney"), { date: "2026-12-25", startHour: 8, endHour: 22, durationMin: 30 });
  // 08:00-11:00 UTC overlap = 19:00-22:00 AEDT, same date. Widen to the full day to force a rollover.
  assert.ok(r.suggestions.every((s) => s.people[1].dayOffset === 0));
  const late = analyze(people2("Europe/London", "Australia/Sydney"), { date: "2026-12-25", startHour: 0, endHour: 24, durationMin: 30 });
  const rolled = late.slots.find((s) => s.per[1].dayOffset === 1);
  assert.ok(rolled, "some slot on the London date is Dec 26 in Sydney");
  assert.equal(dayOffsetLabel(1), "+1 day");
  assert.equal(dayOffsetLabel(-2), "-2 days");
  assert.equal(dayOffsetLabel(0), "");
});

test("60 minute calls need two friendly slots in a row", () => {
  const r = analyze(people2("Asia/Kolkata", "America/New_York"), { date: "2026-12-25", startHour: 8, endHour: 22, durationMin: 60 });
  // 7 slots, 60 min needs 2 consecutive: starts at slot 0..5, picks 60 min apart.
  assert.ok(r.suggestions.length >= 1);
  for (const s of r.suggestions) assert.equal(s.people[1].endTime, formatClock((s.people[1].minutes + 60) % 1440));
  assert.equal(r.suggestions[0].people[0].time, "6:30 PM");
  assert.equal(r.suggestions[0].people[0].endTime, "7:30 PM");
});

test("six people, three suggestions at most, picks 60+ minutes apart", () => {
  const zones = ["America/New_York", "Europe/London", "Europe/Paris", "Africa/Nairobi", "Asia/Dubai", "Asia/Karachi"];
  const r = analyze(zones.map((z, i) => ({ name: "P" + i, zone: z })), { date: "2026-12-25", startHour: 8, endHour: 22, durationMin: 30 });
  assert.ok(r.suggestions.length <= 3);
  for (let i = 1; i < r.suggestions.length; i++) assert.ok(r.suggestions[i].utc - r.suggestions[i - 1].utc >= 3600000);
});

test("input validation", () => {
  const ok = people2("UTC", "Asia/Tokyo");
  assert.ok(analyze(ok, { date: "2026-02-30", startHour: 8, endHour: 22 }).error);
  assert.ok(analyze(ok, { date: "2026-12-25", startHour: 22, endHour: 8 }).error);
  assert.ok(analyze([ok[0]], { date: "2026-12-25", startHour: 8, endHour: 22 }).error);
  assert.ok(analyze(people2("UTC", "Mars/Olympus"), { date: "2026-12-25", startHour: 8, endHour: 22 }).error);
  assert.equal(analyze(Array.from({ length: 7 }, () => ok[0]), { date: "2026-12-25", startHour: 8, endHour: 22 }).error, "Add between 2 and 6 people.");
});

test("summary text carries the caveat, names and day offsets", () => {
  const p = [{ name: "Me", zone: "Pacific/Auckland" }, { name: "Gran", zone: "America/Los_Angeles" }];
  const r = analyze(p, { date: "2026-12-25", startHour: 8, endHour: 22, durationMin: 30 });
  const t = summaryText(p, r, (z) => z.split("/").pop());
  assert.ok(t.startsWith("Call plan for Fri, Dec 25, 2026"));
  assert.ok(t.includes("Option 1") && t.includes("- Gran (Los_Angeles)") && t.endsWith(CAVEAT));
  assert.match(t, /\(-1 day\)|\(\+1 day\)|Option 1\n- Me/);
});

test("summary puts the chosen option first, then Other options", () => {
  const p = people2("America/New_York", "Asia/Kolkata");
  const r = analyze(p, { date: "2026-12-25", startHour: 8, endHour: 22, durationMin: 30 });
  const plain = summaryText(p, r);
  assert.ok(!plain.includes("(chosen)") && !plain.includes("Other options:"), "no choice: original order, nothing marked");
  assert.ok(plain.indexOf("Option 1") < plain.indexOf("Option 2") && plain.indexOf("Option 2") < plain.indexOf("Option 3"));
  const t = summaryText(p, r, (z) => z, r.suggestions[1].utc);
  assert.equal(t.split("(chosen)").length - 1, 1);
  const order = ["Option 2 (chosen)\n- Me (America/New_York): Fri 9:00 AM", "Other options:\n\nOption 1\n", "Option 3\n", "Check near daylight-saving"].map((s) => t.indexOf(s));
  assert.ok(order.every((n) => n >= 0) && order.every((n, k) => k === 0 || n > order[k - 1]), "order: chosen, Other options:, Option 1, Option 3, caveat " + JSON.stringify(order));
  assert.ok(t.indexOf("Option 2 (chosen)") < t.indexOf("Call length") + 200 && t.split("Other options:").length === 2);
  assert.ok(summaryText(p, r, (z) => z, 12345).split("(chosen)").length === 1, "an unknown start time marks nothing");
  const one = { ...r, suggestions: [r.suggestions[0]] };
  assert.ok(!summaryText(p, one, (z) => z, one.suggestions[0].utc).includes("Other options:"), "single option: no Other options line");
});

test("default date and helpers", () => {
  assert.deepEqual(defaultDate({ y: 2026, mo: 12, d: 21 }), { y: 2026, mo: 12, d: 25 });
  assert.deepEqual(defaultDate({ y: 2026, mo: 12, d: 25 }), { y: 2026, mo: 12, d: 25 });
  assert.deepEqual(defaultDate({ y: 2026, mo: 12, d: 28 }), { y: 2026, mo: 12, d: 28 });
  assert.deepEqual(defaultDate({ y: 2027, mo: 3, d: 2 }), { y: 2027, mo: 3, d: 2 });
  assert.deepEqual(addDays({ y: 2026, mo: 12, d: 31 }, 1), { y: 2027, mo: 1, d: 1 });
  assert.equal(cleanName("   ", "Person 2"), "Person 2");
  assert.equal(cleanName("  Mum   and  Dad ", "x"), "Mum and Dad");
  assert.equal(cleanName("a".repeat(100), "x").length, MAX_NAME);
  assert.equal(formatClock(0), "12:00 AM");
  assert.equal(formatClock(12 * 60), "12:00 PM");
  assert.equal(formatClock(13 * 60 + 5), "1:05 PM");
});

test("zone list: valid, unique, includes half-hour zones", () => {
  const ids = ZONES.map(([id]) => id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(isValidZone(id), id);
  for (const id of ["Asia/Kolkata", "Asia/Kathmandu", "America/St_Johns", "Australia/Adelaide"]) assert.ok(ids.includes(id), id);
  assert.ok(ids.some((id) => offsetMinutes(id, at("2026-12-25T00:00:00Z")) % 60 !== 0));
});

test("series config carries the disclaimer and gift 7", () => {
  const cfg = JSON.parse(readFileSync(new URL("../series-config.json", import.meta.url), "utf8"));
  assert.match(cfg.disclaimer, /^Disclaimer: Provided as-is, with no warranty\./);
  assert.equal(cfg.gifts.find((g) => g.n === 7).slug, "call-home-planner");
  assert.equal(CAVEAT, "Check near daylight-saving changes and confirm with everyone.");
});

// Pure time-zone and overlap logic for Call Home Planner. No DOM, no network, no libraries:
// everything comes from the browser's built-in Intl API (the same code runs in Node for tests).

export const SLOT_MIN = 30;
export const MIN_PEOPLE = 2;
export const MAX_PEOPLE = 6;
export const MAX_NAME = 24;
export const CAVEAT = "Check near daylight-saving changes and confirm with everyone.";
export const NO_OVERLAP_MESSAGE = "No time works for everyone with these friendly hours on this date. Try widening the hours, picking another date, or splitting into two shorter calls.";

// [IANA id, label]. Includes half-hour and 45-minute zones (India, Nepal, Newfoundland, Adelaide, Tehran...).
export const ZONES = [
  ["Pacific/Honolulu", "Honolulu, US"], ["America/Anchorage", "Anchorage, US"], ["America/Los_Angeles", "Los Angeles, US"],
  ["America/Vancouver", "Vancouver, Canada"], ["America/Denver", "Denver, US"], ["America/Phoenix", "Phoenix, US"],
  ["America/Chicago", "Chicago, US"], ["America/Mexico_City", "Mexico City"], ["America/New_York", "New York, US"],
  ["America/Toronto", "Toronto, Canada"], ["America/Bogota", "Bogota, Colombia"], ["America/Lima", "Lima, Peru"],
  ["America/Halifax", "Halifax, Canada"], ["America/St_Johns", "St. John's, Canada"], ["America/Caracas", "Caracas, Venezuela"],
  ["America/Santiago", "Santiago, Chile"], ["America/Sao_Paulo", "Sao Paulo, Brazil"], ["America/Argentina/Buenos_Aires", "Buenos Aires, Argentina"],
  ["Atlantic/Reykjavik", "Reykjavik, Iceland"], ["Atlantic/Azores", "Azores, Portugal"], ["UTC", "UTC"],
  ["Europe/London", "London, UK"], ["Europe/Dublin", "Dublin, Ireland"], ["Europe/Lisbon", "Lisbon, Portugal"],
  ["Europe/Paris", "Paris, France"], ["Europe/Berlin", "Berlin, Germany"], ["Europe/Madrid", "Madrid, Spain"],
  ["Europe/Rome", "Rome, Italy"], ["Europe/Amsterdam", "Amsterdam, Netherlands"], ["Europe/Stockholm", "Stockholm, Sweden"],
  ["Europe/Warsaw", "Warsaw, Poland"], ["Africa/Lagos", "Lagos, Nigeria"], ["Africa/Cairo", "Cairo, Egypt"],
  ["Europe/Athens", "Athens, Greece"], ["Europe/Kyiv", "Kyiv, Ukraine"], ["Africa/Johannesburg", "Johannesburg, South Africa"],
  ["Africa/Nairobi", "Nairobi, Kenya"], ["Europe/Istanbul", "Istanbul, Turkey"], ["Europe/Moscow", "Moscow, Russia"],
  ["Asia/Jerusalem", "Jerusalem"], ["Asia/Riyadh", "Riyadh, Saudi Arabia"], ["Asia/Dubai", "Dubai, UAE"],
  ["Asia/Tehran", "Tehran, Iran"], ["Asia/Kabul", "Kabul, Afghanistan"], ["Asia/Karachi", "Karachi, Pakistan"],
  ["Asia/Kolkata", "Kolkata / Mumbai / Delhi, India"], ["Asia/Colombo", "Colombo, Sri Lanka"], ["Asia/Kathmandu", "Kathmandu, Nepal"],
  ["Asia/Dhaka", "Dhaka, Bangladesh"], ["Asia/Yangon", "Yangon, Myanmar"], ["Asia/Bangkok", "Bangkok, Thailand"],
  ["Asia/Jakarta", "Jakarta, Indonesia"], ["Asia/Ho_Chi_Minh", "Ho Chi Minh City, Vietnam"], ["Asia/Singapore", "Singapore"],
  ["Asia/Hong_Kong", "Hong Kong"], ["Asia/Shanghai", "Shanghai / Beijing, China"], ["Asia/Manila", "Manila, Philippines"],
  ["Australia/Perth", "Perth, Australia"], ["Asia/Seoul", "Seoul, South Korea"], ["Asia/Tokyo", "Tokyo, Japan"],
  ["Australia/Adelaide", "Adelaide, Australia"], ["Australia/Brisbane", "Brisbane, Australia"], ["Australia/Sydney", "Sydney, Australia"],
  ["Pacific/Auckland", "Auckland, New Zealand"], ["Pacific/Fiji", "Fiji"],
];

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const fmtCache = new Map();
function formatter(zone) {
  let f = fmtCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    fmtCache.set(zone, f);
  }
  return f;
}

export function isValidZone(zone) {
  try { formatter(zone); return true; } catch { return false; }
}

/** Local calendar and clock fields in `zone` at the UTC instant `utcMs`. */
export function localParts(zone, utcMs) {
  const o = {};
  for (const p of formatter(zone).formatToParts(new Date(utcMs))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return { y: o.year, mo: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second };
}

/** Offset from UTC in minutes (east positive) in `zone` at `utcMs`. DST is evaluated for that instant. */
export function offsetMinutes(zone, utcMs) {
  const p = localParts(zone, utcMs);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

export function parseYMD(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return { y, mo, d };
}
export function ymdString({ y, mo, d }) { return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`; }
export function addDays(ymd, n) {
  const t = new Date(Date.UTC(ymd.y, ymd.mo - 1, ymd.d + n));
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
export function dayDiff(a, b) { return Math.round((Date.UTC(a.y, a.mo - 1, a.d) - Date.UTC(b.y, b.mo - 1, b.d)) / 86400000); }
export function weekday(ymd) { return DAYS[new Date(Date.UTC(ymd.y, ymd.mo - 1, ymd.d)).getUTCDay()]; }

/** First instant at which the local calendar day `ymd` begins in `zone` (handles a skipped midnight). */
export function startOfDay(zone, ymd) {
  let t = Date.UTC(ymd.y, ymd.mo - 1, ymd.d);
  for (let i = 0; i < 4; i++) t = Date.UTC(ymd.y, ymd.mo - 1, ymd.d) - offsetMinutes(zone, t) * 60000;
  // If midnight does not exist (DST gap at 00:00) we land after it, which is still the start of that local day.
  return t;
}

/** Slot start instants covering the local day `ymd` in `zone`, every 30 minutes (46 or 50 on DST change days). */
export function buildSlots(zone, ymd) {
  const start = startOfDay(zone, ymd);
  const end = startOfDay(zone, addDays(ymd, 1));
  const n = Math.round((end - start) / (SLOT_MIN * 60000));
  return Array.from({ length: n }, (_, i) => start + i * SLOT_MIN * 60000);
}

/** "9:30 AM" from minutes after midnight. */
export function formatClock(min) {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export function formatOffset(min) {
  const sign = min < 0 ? "-" : "+", a = Math.abs(min);
  const h = Math.floor(a / 60), m = a % 60;
  return `UTC${sign}${h}${m ? ":" + String(m).padStart(2, "0") : ""}`;
}
export function dayOffsetLabel(n) { return n === 0 ? "" : `${n > 0 ? "+" : "-"}${Math.abs(n)} day${Math.abs(n) === 1 ? "" : "s"}`; }

/** Where `utcMs` lands for a person: clock minutes, day offset from the chosen date, friendliness of a slot starting there. */
export function personSlot(zone, utcMs, ymd, startMin, endMin) {
  const p = localParts(zone, utcMs);
  const minutes = p.h * 60 + p.mi;
  const dayOffset = dayDiff(p, ymd);
  const friendly = minutes >= startMin && minutes + SLOT_MIN <= endMin;
  return { minutes, dayOffset, friendly, ymd: { y: p.y, mo: p.mo, d: p.d } };
}

export function cleanName(s, fallback) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  return t || fallback;
}

/** Default date: Dec 25 of this year while today is Dec 1 to Dec 25, otherwise today. `today` is {y, mo, d}. */
export function defaultDate(today) {
  if (today.mo === 12 && today.d <= 25) return { y: today.y, mo: 12, d: 25 };
  return today;
}

/**
 * Main entry. people: [{name, zone}], first person is "me" and owns the timeline.
 * opts: { date: "YYYY-MM-DD", startHour (0-23), endHour (1-24), durationMin (30|60|...) }
 */
export function analyze(people, opts) {
  const ymd = parseYMD(opts.date);
  if (!ymd) return { error: "Pick a valid date." };
  if (people.length < MIN_PEOPLE || people.length > MAX_PEOPLE) return { error: `Add between ${MIN_PEOPLE} and ${MAX_PEOPLE} people.` };
  for (const p of people) if (!isValidZone(p.zone)) return { error: "One of the time zones is not recognized on this device." };
  const startMin = Math.round(opts.startHour * 60), endMin = Math.round(opts.endHour * 60);
  if (!(startMin >= 0 && endMin <= 1440 && endMin - startMin >= SLOT_MIN)) return { error: "Friendly hours must end after they start." };
  const durationMin = Math.max(SLOT_MIN, Math.round((opts.durationMin || SLOT_MIN) / SLOT_MIN) * SLOT_MIN);
  const need = durationMin / SLOT_MIN;

  const slotsUtc = buildSlots(people[0].zone, ymd);
  const slots = slotsUtc.map((utc) => {
    const per = people.map((p) => personSlot(p.zone, utc, ymd, startMin, endMin));
    return { utc, per, all: per.every((x) => x.friendly) };
  });

  // Candidate starts: `need` consecutive slots, all friendly for everyone.
  const comfort = (startMin + endMin) / 2;
  const candidates = [];
  for (let i = 0; i + need <= slots.length; i++) {
    let ok = true;
    for (let k = 0; k < need && ok; k++) ok = slots[i + k].all;
    if (!ok) continue;
    // Lower score is better: total distance of everyone's call midpoint from the middle of their friendly hours.
    let score = 0;
    for (let j = 0; j < people.length; j++) {
      const mid = slots[i].per[j].minutes + durationMin / 2;
      score += Math.abs(mid - comfort);
    }
    candidates.push({ i, score });
  }
  candidates.sort((a, b) => a.score - b.score || a.i - b.i);
  const picked = [];
  for (const c of candidates) {
    if (picked.every((p) => Math.abs(p.i - c.i) * SLOT_MIN >= 60)) picked.push(c);
    if (picked.length === 3) break;
  }
  picked.sort((a, b) => a.i - b.i);
  const suggestions = picked.map(({ i }) => ({
    utc: slots[i].utc,
    people: people.map((p, j) => {
      const x = slots[i].per[j];
      const endM = x.minutes + durationMin;
      return { name: p.name, zone: p.zone, minutes: x.minutes, dayOffset: x.dayOffset, weekday: weekday(x.ymd), time: formatClock(x.minutes), endTime: formatClock(endM % 1440), dayLabel: dayOffsetLabel(x.dayOffset) };
    }),
  }));

  return {
    ymd, startMin, endMin, durationMin, slots, suggestions,
    dayLengthMin: slots.length * SLOT_MIN,
    friendlySlots: slots.filter((s) => s.all).length,
    noOverlap: suggestions.length === 0,
  };
}

/** Plain-text summary for the copy button. */
export function summaryText(people, result, cityLabel = (z) => z, chosenUtc = null) {
  const head = `${weekday(result.ymd)}, ${MONTHS[result.ymd.mo - 1]} ${result.ymd.d}, ${result.ymd.y}`;
  const lines = [`Call plan for ${head}`, `Call length: ${result.durationMin} min. Friendly hours: ${formatClock(result.startMin)} to ${formatClock(result.endMin % 1440)} local for everyone.`];
  if (result.noOverlap) {
    lines.push("", NO_OVERLAP_MESSAGE);
  } else {
    // Chosen option first, then "Other options:" with the rest in their original order and numbering.
    const block = (s, k) => {
      lines.push("", `Option ${k + 1}${chosenUtc !== null && s.utc === chosenUtc ? " (chosen)" : ""}`);
      for (const p of s.people) lines.push(`- ${p.name} (${cityLabel(p.zone)}): ${p.weekday} ${p.time}${p.dayLabel ? ` (${p.dayLabel})` : ""}`);
    };
    const all = result.suggestions.map((s, k) => [s, k]);
    const chosen = chosenUtc === null ? undefined : all.find(([s]) => s.utc === chosenUtc);
    if (chosen) block(...chosen);
    const rest = chosen ? all.filter((x) => x !== chosen) : all;
    if (chosen && rest.length) lines.push("", "Other options:");
    rest.forEach((x) => block(...x));
  }
  lines.push("", CAVEAT);
  return lines.join("\n");
}

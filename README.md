# Call Home Planner (Gift 7)

![Call Home Planner preview](og/og.png)

Pick a date, add 2 to 6 people with a time zone each, and see when everyone is in friendly hours. Get the top 3 call times with each person's local time and day offset, then copy a summary. Free, MIT licensed, provided as-is.

Part of the Playing Santa: Gifts Unwrapped series. Find every gift at the [Gifting Apps Hub](https://playing-santa-hub.vercel.app/).

Try it: [Call Home Planner](https://gift-07-call-home-planner.vercel.app/)

**Nothing you type is saved or sent anywhere.** There are no accounts, ads, tracking or network calls. All time-zone maths uses the browser's built-in `Intl` API.

## How to use

1. Check the first person: that is you. Your time zone is picked from your device; change it if needed. Give each person a name.
2. Press **Add a person** for each other person (up to 6) and pick their city or time zone. Half-hour zones such as India and Nepal are included.
3. Choose the **date** (it starts on Dec 25, or today outside December) and the **friendly hours** (default 8:00 AM to 10:00 PM, local for each person) and the call length.
4. Read **Best times to call**: up to three options, each with every person's local time and a day offset such as "+1 day".
   Click the option you want (or use the arrow keys): it is marked Chosen and shown as a green rectangle on every timeline. Hover a band to highlight its time label.
5. Press **Copy summary** and paste it into a message. The copied plan lists your chosen option first (marked "chosen"), then "Other options:" with the rest. Check the day-by-day strips if you want to see the whole picture.
6. Check near daylight-saving changes and confirm with everyone.

## Stack

Plain HTML, CSS and ES modules. No dependencies, no build step, no backend, no third-party scripts, no API keys, system fonts only. No storage: everything lives in memory.

## Run it

```
python3 -m http.server 9007   # then open http://localhost:9007 (ES modules need http, not file://)
npm test                      # time-zone and overlap logic, worked examples (node:test, Node 20+)
npm run lint
npm run build                 # repo check: LICENSE, README, disclaimer, no third-party scripts, key scan
node --experimental-websocket scripts/browser-check.mjs [outDir]   # optional: needs Google Chrome
```

## How it works

- `tz.js` is pure logic (no DOM). Offsets come from `Intl.DateTimeFormat` evaluated at each instant, so daylight saving is correct for the chosen date. The day is cut into 30-minute slots on your timeline (46 or 50 slots on a clock-change day). A slot is friendly for a person when it starts and ends inside their local friendly hours; a call needs that for every slot of its length. Top 3 picks are the shared slots closest to the middle of everyone's friendly hours, at least an hour apart.
- `app.js` builds the UI with `textContent` only and the Clipboard API with a hidden-textarea fallback.
- Tests include three hand-verified worked examples: a daylight-saving change date (New York and London on Mar 7 and Mar 8, 2026), half-hour zones (Kolkata, Kathmandu and New York), and a no-overlap case (London and Sydney, 9:00 AM to 5:00 PM).

## Open Graph

`og/og.png` is an original 1200 x 630 image (source `og/og.svg`, rendered with `rsvg-convert`). Its tags assume https://gift-07-call-home-planner.vercel.app/ ; confirm the host after deploy and check the preview.

## Attributions

All art (globe hero, favicon, OG image) is original and drawn in code. System fonts only. No third-party assets or code. The city list is hand written; zone rules come from the browser's IANA time-zone data.

## Limits

Zone rules depend on your browser's time-zone data and can change when governments change them. A friendly-hours rule is a simple guide, not a promise that everyone is free. Not checked on a real phone yet.

## License

MIT, see `LICENSE`. Hosting: Vercel (`*.vercel.app`).

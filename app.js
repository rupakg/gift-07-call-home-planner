// Entry point. Reads the gift number from <html data-gift>, applies theme, renders shell, wires share.
import config from "./series-config.js";
import { getGift, renderHeader, renderFooter, applyGiftTheme } from "./shell.js";
import { initShare } from "./share.js";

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

// Data pattern: files in data/ carry a "dataAsOf" date, shown in the "Data as of" slot.
export async function loadData(name) {
  const res = await fetch(`data/${name}.json`);
  if (!res.ok) throw new Error(`Could not load data/${name}.json`);
  const data = await res.json();
  const slot = document.getElementById("data-as-of");
  if (slot && data.dataAsOf) {
    slot.textContent = `Data as of ${data.dataAsOf}`;
    slot.hidden = false;
  }
  return data;
}

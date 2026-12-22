// Header and footer partials, rendered from series-config. No copy is hard-coded here.
import config from "./series-config.js";

export function getGift(n) {
  return config.gifts.find((g) => g.n === Number(n));
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "text") node.textContent = v;
    else if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

export function renderHeader(target) {
  const brand = el("a", { class: "site-brand", href: config.hubUrl || "#", text: config.seriesName });
  target.replaceChildren(el("div", { class: "container" }, brand));
}

export function renderFooter(target, gift) {
  const links = el(
    "div",
    { class: "footer-links" },
    el("a", { href: config.licenseUrl, target: "_blank", rel: "noopener", text: "MIT License" }),
    el("a", { href: config.hubUrl || "#", target: "_blank", rel: "noopener", text: "All the gifts" }),
    el("span", { class: "badge", text: `Gift ${gift.n}` }) // never show a total
  );
  target.replaceChildren(el("div", { class: "container" }, el("p", { text: config.disclaimer }), links, ...authorCredit()));
}

// "Made with <heart> by <author>" plus a Follow row, rendered from config.author. Same markup in the hub and Next.js footers.
export function authorCredit() {
  const a = config.author;
  const made = el(
    "p",
    { class: "footer-credit" },
    "Made with ",
    el("span", { role: "img", "aria-label": "love", text: "\u2764\uFE0F" }),
    " by ",
    el("a", { href: a.url, target: "_blank", rel: "noopener", text: a.name })
  );
  const follow = el("div", { class: "footer-links footer-follow" }, el("span", { text: "Follow:" }));
  a.follow.forEach((f, i) => {
    if (i > 0) follow.append(el("span", { "aria-hidden": "true", text: "|" }));
    follow.append(el("a", { href: f.url, target: "_blank", rel: "noopener", text: f.label }));
  });
  return [made, follow];
}

export function applyGiftTheme(gift) {
  const root = document.documentElement;
  root.style.setProperty("--accent", gift.accent);
  if (!root.dataset.skin) root.dataset.skin = gift.skin;
  document.title = `${gift.name} | ${config.seriesName}`;
  const title = document.getElementById("app-title");
  if (title) title.textContent = gift.name;
  const eyebrow = document.getElementById("gift-eyebrow");
  if (eyebrow) eyebrow.textContent = config.seriesName;
}

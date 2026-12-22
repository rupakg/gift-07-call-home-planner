// Playing Santa series - reusable animated graphics helpers. FROZEN with tokens.css.
// Original inline SVG, no external assets, no third-party code. License: MIT.
// Animation CSS lives in motion.css; all motion is skipped under prefers-reduced-motion.

export function prefersReducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Four-point sparkle star. Add class fx-sparkle and style="--i:n" to stagger. Decorative. */
export function sparkleSVG({ size = 24, index = 0 } = {}) {
  return `<svg class="fx-sparkle" style="--i:${index}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 1 14.5 9.5 23 12 14.5 14.5 12 23 9.5 14.5 1 12 9.5 9.5Z" fill="currentColor"/></svg>`;
}

/** Ribbon band with a bow. Colours via currentColor (band) and --ribbon-dark (bow centre). Decorative. */
export function ribbonSVG({ width = 240, height = 48 } = {}) {
  return `<svg width="${width}" height="${height}" viewBox="0 0 240 48" aria-hidden="true" focusable="false">
<rect class="fx-ribbon-band" x="0" y="18" width="240" height="12" rx="2" fill="currentColor"/>
<g class="fx-ribbon-bow" fill="currentColor"><path d="M120 24 98 6c-8-5-18 4-12 12l14 10Z"/><path d="M120 24 142 6c8-5 18 4 12 12l-14 10Z"/><circle cx="120" cy="24" r="6" fill="var(--ribbon-dark, currentColor)"/></g>
</svg>`;
}

/** Fade-rise any element once (adds class). Under reduced motion the element is already visible. */
export function fadeRise(el, index = 0) {
  el.style.setProperty("--i", String(index));
  el.classList.add("fx-fade-rise");
}

/** Reveal elements with .fx-reveal when they enter the viewport (IntersectionObserver, no scroll listener). */
export function revealOnScroll(root = document) {
  const items = root.querySelectorAll(".fx-reveal");
  if (prefersReducedMotion() || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("is-visible"));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) { e.target.classList.add("is-visible"); io.unobserve(e.target); }
    }
  }, { threshold: 0.15 });
  items.forEach((el) => io.observe(el));
}

/** One-shot confetti burst inside `container` (should be position: relative). Does nothing under reduced motion. */
export function confettiBurst(container, { count = 36, colors = [] } = {}) {
  if (prefersReducedMotion()) return;
  const palette = colors.length ? colors : ["var(--accent)", "#C99A2E", "#2F6B2F", "#1F5F8B", "#B02A52"];
  const layer = document.createElement("div");
  layer.className = "fx-confetti";
  layer.setAttribute("aria-hidden", "true");
  const n = Math.min(count, 60); // particle cap
  for (let i = 0; i < n; i++) {
    const p = document.createElement("span");
    p.className = "fx-confetti-piece";
    p.style.setProperty("--x", `${Math.round((Math.random() - 0.5) * 360)}px`);
    p.style.setProperty("--y", `${Math.round(160 + Math.random() * 160)}px`);
    p.style.setProperty("--r", `${Math.round((Math.random() - 0.5) * 900)}deg`);
    p.style.setProperty("--d", `${Math.round(1200 + Math.random() * 800)}ms`);
    p.style.setProperty("--delay", `${Math.round(Math.random() * 150)}ms`);
    p.style.setProperty("--c", palette[i % palette.length]);
    layer.appendChild(p);
  }
  container.appendChild(layer);
  setTimeout(() => layer.remove(), 2600);
}

/**
 * Size a canvas to its CSS box using devicePixelRatio (call on load and on resize).
 * Draw in CSS pixels afterwards; the returned context is already scaled. Add class fit-canvas.
 * Usage: const ctx = fitCanvas(canvas); new ResizeObserver(() => { fitCanvas(canvas); redraw(); }).observe(canvas);
 * Capped at 3x to limit memory on phones. For SVG use a viewBox and width: 100% instead.
 */
export function fitCanvas(canvas, aspect = 16 / 9) {
  const dpr = Math.min(globalThis.devicePixelRatio || 1, 3);
  const cssW = canvas.clientWidth || canvas.parentElement?.clientWidth || 300;
  const cssH = canvas.clientHeight || Math.round(cssW / aspect);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

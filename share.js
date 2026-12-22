// Share button: Web Share API, with copy-link fallback. No tracking parameters are added.
export function initShare({ button, status, fallbackInput, title }) {
  if (!button) return;
  const say = (msg) => { if (status) status.textContent = msg; };
  button.addEventListener("click", async () => {
    const url = location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return; // user closed the sheet
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      say("Link copied.");
    } catch {
      if (fallbackInput) {
        fallbackInput.value = url;
        fallbackInput.hidden = false;
        fallbackInput.focus();
        fallbackInput.select();
      }
      say("Copy the link below.");
    }
  });
}

import { THEME_STORAGE_KEY, themes, type Theme } from "./theme.ts";

const root = document.documentElement;

function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

function applyTheme(toggle: HTMLElement, theme: Theme): void {
  if (theme === "system") delete root.dataset["theme"];
  else root.dataset["theme"] = theme;
  const label = toggle.dataset[`label${theme[0]?.toUpperCase()}${theme.slice(1)}`];
  if (label) toggle.setAttribute("aria-label", label);
}

const toggle = document.querySelector<HTMLButtonElement>(".theme-toggle");
if (toggle) {
  let current = storedTheme();
  applyTheme(toggle, current);
  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    current = themes[(themes.indexOf(current) + 1) % themes.length] ?? "system";
    try {
      if (current === "system") localStorage.removeItem(THEME_STORAGE_KEY);
      else localStorage.setItem(THEME_STORAGE_KEY, current);
    } catch {
      // Storage can be blocked; the choice then lasts for this page view only.
    }
    applyTheme(toggle, current);
  });
  addEventListener("storage", (event) => {
    if (event.key !== THEME_STORAGE_KEY) return;
    current = storedTheme();
    applyTheme(toggle, current);
  });
}

let lastMessage = "";

for (const button of document.querySelectorAll<HTMLButtonElement>(".copy-button")) {
  const status = button.parentElement?.querySelector<HTMLElement>(".code-copy-status");
  if (!status) continue;
  let frame: number | undefined;
  let timer: number | undefined;
  let latestClick = 0;
  button.hidden = false;
  button.addEventListener("click", async () => {
    const click = ++latestClick;
    if (frame !== undefined) cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = undefined;
    timer = undefined;
    status.textContent = "";
    const code = button.closest("figure")?.querySelector("pre code")?.textContent ?? "";
    let message: string;
    try {
      await navigator.clipboard.writeText(code);
      message = "Copied";
    } catch {
      message = "Failed";
    }
    if (click !== latestClick) return;
    // VoiceOver skips a message identical to the previous one; a trailing no-break space is not read aloud.
    if (message === lastMessage) message += "\u00A0";
    lastMessage = message;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      status.textContent = message;
      timer = window.setTimeout(() => {
        status.textContent = "";
        timer = undefined;
      }, 2000);
    });
  });
}

const tocLinks = [...document.querySelectorAll<HTMLAnchorElement>(".toc a[href^='#']")];
if (tocLinks.length > 0) {
  const byId = new Map(tocLinks.map((link) => [decodeURIComponent(link.hash.slice(1)), link]));
  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries.find((entry) => entry.isIntersecting);
      const link = visible && byId.get(visible.target.id);
      if (!link) return;
      for (const other of tocLinks) other.removeAttribute("aria-current");
      link.setAttribute("aria-current", "true");
    },
    { rootMargin: "0px 0px -70% 0px" },
  );
  for (const id of byId.keys()) {
    const heading = document.getElementById(id);
    if (heading) observer.observe(heading);
  }
}

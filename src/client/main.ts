import { instanceHost } from "./share-host.ts";
import { THEME_STORAGE_KEY, themes, type Theme } from "./theme.ts";

const SHARE_HOST_STORAGE_KEY = "share-host";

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

function copyOnClick(button: HTMLButtonElement, status: HTMLElement, text: () => string): void {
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
    let message: string;
    try {
      await navigator.clipboard.writeText(text());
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

for (const button of document.querySelectorAll<HTMLButtonElement>(".copy-button")) {
  const status = button.parentElement?.querySelector<HTMLElement>(".code-copy-status");
  if (status) copyOnClick(button, status, () => button.closest("figure")?.querySelector("pre code")?.textContent ?? "");
}

const share = document.querySelector<HTMLElement>(".share");
if (share) {
  const { shareUrl = "", sharePath = "" } = share.dataset;
  const copyLink = share.querySelector<HTMLButtonElement>(".share-copy");
  const copyStatus = share.querySelector<HTMLElement>(".share-copy-status");
  if (copyLink && copyStatus) copyOnClick(copyLink, copyStatus, () => shareUrl);

  const opener = share.querySelector<HTMLButtonElement>(".share-fediverse");
  const dialog = share.querySelector("dialog");
  const form = dialog?.querySelector("form");
  const input = dialog?.querySelector("input");
  const error = dialog?.querySelector<HTMLElement>(".share-error");
  const cancel = dialog?.querySelector(".share-cancel");
  if (opener && dialog && form && input && error && cancel && sharePath.startsWith("/share?")) {
    let lastError = "";
    const clearError = () => {
      error.textContent = "";
      input.removeAttribute("aria-invalid");
      lastError = "";
    };
    opener.hidden = false;
    opener.addEventListener("click", () => {
      let stored: string | null = null;
      try {
        stored = localStorage.getItem(SHARE_HOST_STORAGE_KEY);
      } catch {
        // Storage can be blocked; the dialog then opens without a remembered server.
      }
      input.value = stored ?? "";
      clearError();
      dialog.showModal();
    });
    cancel.addEventListener("click", () => dialog.close());
    input.addEventListener("input", clearError);
    form.addEventListener("submit", (event) => {
      const host = instanceHost(input.value);
      if (!host) {
        event.preventDefault();
        let message = error.dataset["message"] ?? "";
        if (message === lastError) message += "\u00A0";
        lastError = message;
        error.textContent = message;
        input.setAttribute("aria-invalid", "true");
        input.focus();
        return;
      }
      window.open(`https://${host}${sharePath}`, "_blank", "noopener,noreferrer");
      try {
        localStorage.setItem(SHARE_HOST_STORAGE_KEY, host);
      } catch {
        // Storage can be blocked; sharing still works without remembering the server.
      }
    });
  }
}

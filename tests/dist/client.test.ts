import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { select } from "hast-util-select";
import { attr, distDir, parseHtml } from "./helpers.ts";

it("resets a Copy result 2 seconds after a delayed frame writes the latest message", async () => {
  const status = { textContent: "" };
  const frames = new Map<number, () => void>();
  const timers = new Map<number, { callback: () => void; delay: number }>();
  let nextHandle = 0;
  let copy: (() => Promise<void>) | undefined;
  let shouldFail = false;
  const written: string[] = [];
  const button = {
    parentElement: { querySelector: () => status },
    addEventListener: (_event: string, listener: () => Promise<void>) => (copy = listener),
    closest: () => ({ querySelector: () => ({ textContent: "Code" }) }),
  };
  const src = attr(select("script[src]", parseHtml("index.html")), "src");
  assert.ok(src);
  const script = readFileSync(join(distDir, src), "utf8");
  runInNewContext(script, {
    document: {
      documentElement: {},
      querySelector: () => null,
      querySelectorAll: (selector: string) => (selector === ".copy-button" ? [button] : []),
    },
    navigator: {
      clipboard: {
        writeText: (text: string) => {
          written.push(text);
          return shouldFail ? Promise.reject(new Error("Clipboard denied")) : Promise.resolve();
        },
      },
    },
    requestAnimationFrame: (callback: () => void) => {
      frames.set(++nextHandle, callback);
      return nextHandle;
    },
    cancelAnimationFrame: (handle: number) => frames.delete(handle),
    window: {
      setTimeout: (callback: () => void, delay: number) => {
        timers.set(++nextHandle, { callback, delay });
        return nextHandle;
      },
    },
    clearTimeout: (handle: number) => timers.delete(handle),
  });

  assert.ok(copy);
  await copy();
  assert.deepEqual(written, ["Code"]);
  assert.equal(timers.size, 0);
  shouldFail = true;
  await copy();
  assert.equal(frames.size, 1);
  assert.equal(timers.size, 0);
  assert.equal(status.textContent, "");
  for (const [handle, writeStatus] of frames) {
    frames.delete(handle);
    writeStatus();
  }
  assert.equal(status.textContent, "Failed");
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0]?.delay, 2000);

  shouldFail = false;
  await copy();
  assert.equal(timers.size, 0);
  assert.equal(frames.size, 1);
  for (const writeStatus of frames.values()) writeStatus();
  assert.equal(status.textContent, "Copied");
  assert.equal(timers.size, 1);
  for (const { callback } of timers.values()) callback();
  assert.equal(status.textContent, "");
});

type Listener = (event?: { preventDefault(): void }) => unknown;

class FakeElement {
  hidden = true;
  textContent = "";
  value = "";
  readonly dataset: Record<string, string>;
  readonly listeners = new Map<string, { listener: Listener; once: boolean }>();
  readonly attributes = new Map<string, string>();
  readonly log: string[];
  readonly name: string;
  constructor(log: string[], name: string, dataset: Record<string, string> = {}) {
    this.log = log;
    this.name = name;
    this.dataset = { ...dataset };
  }
  addEventListener(type: string, listener: Listener, options?: boolean | { once?: boolean }) {
    this.listeners.set(type, { listener, once: typeof options === "object" && options.once === true });
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  focus() {
    this.log.push(`focus:${this.name}`);
  }
  showModal() {
    this.log.push(`showModal:${this.name}`);
  }
  close() {
    this.log.push(`close:${this.name}`);
  }
  dispatch(type: string) {
    let prevented = false;
    const entry = this.listeners.get(type);
    assert.ok(entry, `${this.name} has no ${type} listener`);
    if (entry.once) this.listeners.delete(type);
    const result = entry.listener({ preventDefault: () => (prevented = true) });
    return { prevented, result };
  }
}

type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };

function articleShare() {
  const tree = parseHtml("posts/2021-02-18-two.html");
  const share = select(".share", tree);
  const error = select(".share-error", tree);
  const src = attr(select("script[src]", tree), "src");
  assert.ok(share && error && src);
  return {
    url: attr(share, "dataShareUrl") ?? "",
    path: attr(share, "dataSharePath") ?? "",
    message: attr(error, "dataMessage") ?? "",
    script: readFileSync(join(distDir, src), "utf8"),
  };
}

function runShare(options: { storage: Storage; path?: string; clipboardFails?: boolean }) {
  const page = articleShare();
  const log: string[] = [];
  const share = new FakeElement(log, "share", { shareUrl: page.url, sharePath: options.path ?? page.path });
  const elements = {
    ".share-fediverse": new FakeElement(log, "fediverse"),
    ".share-copy": new FakeElement(log, "copy"),
    ".share-copy-status": new FakeElement(log, "status"),
    dialog: new FakeElement(log, "dialog"),
    form: new FakeElement(log, "form"),
    input: new FakeElement(log, "input"),
    ".share-error": new FakeElement(log, "error", { message: page.message }),
    ".share-cancel": new FakeElement(log, "cancel"),
  };
  const byName = new Map<string, FakeElement>(Object.entries(elements));
  const lookup = (selector: string) => byName.get(selector) ?? null;
  Object.assign(share, { querySelector: lookup });
  Object.assign(elements.dialog, { querySelector: lookup });
  const opened: unknown[][] = [];
  const written: string[] = [];
  const frames: (() => void)[] = [];
  runInNewContext(page.script, {
    URL,
    location: { href: `${page.url}?utm=1#frag` },
    document: {
      documentElement: { dataset: {} },
      querySelector: (selector: string) => (selector === ".share" ? share : null),
      querySelectorAll: () => [],
    },
    localStorage: options.storage,
    navigator: {
      clipboard: {
        writeText: (text: string) => {
          written.push(text);
          return options.clipboardFails ? Promise.reject(new Error("denied")) : Promise.resolve();
        },
      },
    },
    requestAnimationFrame: (callback: () => void) => frames.push(callback),
    cancelAnimationFrame: () => undefined,
    clearTimeout: () => undefined,
    window: {
      open: (...args: unknown[]) => {
        opened.push(args);
        return null;
      },
      setTimeout: () => 1,
    },
  });
  return { page, log, elements, opened, written, frames };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const writes: [string, string][] = [];
  return {
    writes,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes.push([key, value]);
      values.set(key, value);
    },
  };
}

const throwingStorage: Storage = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("SecurityError");
  },
};

describe("CLAIM-42 share dialog and Copy link in the built client", () => {
  it("reveals the Mastodon-family and Copy link buttons", () => {
    const { elements } = runShare({ storage: memoryStorage() });
    assert.equal(elements[".share-fediverse"].hidden, false);
    assert.equal(elements[".share-copy"].hidden, false);
  });

  it("keeps the Mastodon-family button hidden when the share path is not a /share path", () => {
    const { elements } = runShare({ storage: memoryStorage(), path: "//evil.example/share?text=x" });
    assert.equal(elements[".share-fediverse"].hidden, true);
    assert.equal(elements[".share-fediverse"].listeners.size, 0);
  });

  it("prefills the stored host and clears stale input and errors on every open", () => {
    const { elements, log } = runShare({ storage: memoryStorage({ "share-host": "hachyderm.io" }) });
    const { input } = elements;
    const error = elements[".share-error"];
    input.value = "stale";
    error.textContent = "old error";
    input.setAttribute("aria-invalid", "true");
    elements[".share-fediverse"].dispatch("click");
    assert.equal(input.value, "hachyderm.io");
    assert.equal(error.textContent, "");
    assert.equal(input.getAttribute("aria-invalid"), null);
    assert.deepEqual(log, ["showModal:dialog"]);
    elements[".share-cancel"].dispatch("click");
    assert.deepEqual(log, ["showModal:dialog", "close:dialog"]);
    input.value = "typed but cancelled";
    elements[".share-fediverse"].dispatch("click");
    assert.equal(input.value, "hachyderm.io");
    assert.deepEqual(log, ["showModal:dialog", "close:dialog", "showModal:dialog"]);
  });

  it("keeps the dialog open on an invalid host without opening a tab or writing storage", () => {
    const storage = memoryStorage();
    const { elements, opened, log, page } = runShare({ storage });
    elements[".share-fediverse"].dispatch("click");
    elements.input.value = "hachyderm io";
    const first = elements.form.dispatch("submit");
    assert.equal(first.prevented, true);
    assert.equal(elements[".share-error"].textContent, page.message);
    assert.equal(elements.input.getAttribute("aria-invalid"), "true");
    assert.equal(log.at(-1), "focus:input");
    assert.equal(elements.form.dispatch("submit").prevented, true);
    assert.equal(elements[".share-error"].textContent, `${page.message} `);
    assert.deepEqual(opened, []);
    assert.deepEqual(storage.writes, []);
    elements.input.dispatch("input");
    assert.equal(elements[".share-error"].textContent, "");
    assert.equal(elements.input.getAttribute("aria-invalid"), null);
  });

  it("opens the normalized host's /share URL once, synchronously, and remembers the host", () => {
    const storage = memoryStorage();
    const { elements, opened, page } = runShare({ storage });
    elements[".share-fediverse"].dispatch("click");
    elements.input.value = "https://Mastodon.Social/@x";
    const { prevented } = elements.form.dispatch("submit");
    assert.equal(prevented, false);
    assert.deepEqual(opened, [[`https://mastodon.social${page.path}`, "_blank", "noopener,noreferrer"]]);
    assert.ok(page.path.startsWith("/share?text="));
    assert.deepEqual(storage.writes, [["share-host", "mastodon.social"]]);
  });

  it("still opens the dialog and shares when storage throws", () => {
    const { elements, opened, log, page } = runShare({ storage: throwingStorage });
    elements[".share-fediverse"].dispatch("click");
    assert.equal(elements.input.value, "");
    assert.deepEqual(log, ["showModal:dialog"]);
    elements.input.value = "@user@fosstodon.org";
    assert.equal(elements.form.dispatch("submit").prevented, false);
    assert.deepEqual(opened, [[`https://fosstodon.org${page.path}`, "_blank", "noopener,noreferrer"]]);
  });

  it("copies the canonical URL, not location.href, and announces the result", async () => {
    const ok = runShare({ storage: memoryStorage() });
    await ok.elements[".share-copy"].dispatch("click").result;
    assert.deepEqual(ok.written, [ok.page.url]);
    assert.doesNotMatch(ok.page.url, /[?#]/);
    for (const frame of ok.frames) frame();
    assert.equal(ok.elements[".share-copy-status"].textContent, "Copied");

    const denied = runShare({ storage: memoryStorage(), clipboardFails: true });
    await denied.elements[".share-copy"].dispatch("click").result;
    for (const frame of denied.frames) frame();
    assert.equal(denied.elements[".share-copy-status"].textContent, "Failed");
  });
});

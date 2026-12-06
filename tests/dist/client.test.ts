import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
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
        writeText: () => (shouldFail ? Promise.reject(new Error("Clipboard denied")) : Promise.resolve()),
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

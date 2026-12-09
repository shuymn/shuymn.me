import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";
import type { Element } from "hast";
import { select, selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { attr, distDir, htmlFiles, parseHtml } from "./helpers.ts";

const CLIENT_JS_BUDGET_BYTES = 2048;
const DATA_SCRIPT_TYPES = new Set(["application/ld+json", "speculationrules"]);

function reachableChunks(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const code = readFileSync(join(distDir, entry), "utf8");
  for (const match of code.matchAll(/(?:import|from)\s*\(?\s*["'](\.\/[^"']+\.js)["']/g)) {
    reachableChunks(
      join(entry, "..", match[1] ?? "")
        .split("\\")
        .join("/"),
      seen,
    );
  }
  return seen;
}

function inlineScripts(): string[] {
  return [
    ...new Set(
      htmlFiles().flatMap((file) =>
        selectAll("script:not([src])", parseHtml(file))
          .filter((s) => !DATA_SCRIPT_TYPES.has(attr(s, "type") ?? ""))
          .map((s) => toString(s)),
      ),
    ),
  ];
}

function runThemeScript(script: string, storage: { getItem(key: string): string | null }) {
  const dataset: Record<string, string> = {};
  runInNewContext(script, { localStorage: storage, document: { documentElement: { dataset } } });
  return dataset;
}

describe("CLAIM-27 client JS budget and early theme script", () => {
  it(`keeps inline scripts plus reachable chunks under ${CLIENT_JS_BUDGET_BYTES} bytes gzipped`, () => {
    const entries = new Set(
      htmlFiles().flatMap((file) =>
        selectAll("script[src]", parseHtml(file)).map((s) => (attr(s, "src") ?? "").slice(1)),
      ),
    );
    assert.ok(entries.size > 0);
    const chunks = new Set([...entries].flatMap((entry) => [...reachableChunks(entry)]));
    const inline = inlineScripts();
    assert.equal(inline.length, 1);
    const total =
      [...chunks].reduce((sum, chunk) => sum + gzipSync(readFileSync(join(distDir, chunk))).length, 0) +
      inline.reduce((sum, script) => sum + gzipSync(script).length, 0);
    console.log(`client JS gzipped total: ${total} bytes (${[...chunks].join(", ")} + ${inline.length} inline)`);
    assert.ok(total < CLIENT_JS_BUDGET_BYTES, `${total} bytes`);
  });

  it("places the inline theme script before the first stylesheet on every page", () => {
    for (const file of htmlFiles()) {
      const head = select("head", parseHtml(file));
      assert.ok(head);
      const order = head.children.filter((n): n is Element => n.type === "element");
      const script = order.findIndex(
        (n) => n.tagName === "script" && attr(n, "src") === undefined && attr(n, "type") === undefined,
      );
      const style = order.findIndex((n) => n.tagName === "link" && attr(n, "rel") === "stylesheet");
      assert.ok(script >= 0 && style > script, file);
    }
  });

  it("ships a static TOC without an intersection observer", () => {
    const entry = attr(select("script[src]", parseHtml("index.html")), "src");
    assert.ok(entry);
    for (const chunk of reachableChunks(entry.slice(1))) {
      assert.doesNotMatch(readFileSync(join(distDir, chunk), "utf8"), /IntersectionObserver/);
    }
  });

  it("applies stored themes and survives a throwing localStorage", () => {
    const [script = ""] = inlineScripts();
    assert.deepEqual(runThemeScript(script, { getItem: () => "dark" }), { theme: "dark" });
    assert.deepEqual(runThemeScript(script, { getItem: () => "light" }), { theme: "light" });
    assert.deepEqual(runThemeScript(script, { getItem: () => "neon" }), {});
    assert.deepEqual(runThemeScript(script, { getItem: () => null }), {});
    assert.deepEqual(
      runThemeScript(script, {
        getItem: () => {
          throw new Error("SecurityError");
        },
      }),
      {},
    );
  });

  it("ships buttons outside dialogs hidden and never disabled, and every dialog closed", () => {
    for (const file of ["posts/2021-09-29-alt-docker-for-mac.html", "posts/2021-02-18-two.html", "index.html"]) {
      const tree = parseHtml(file);
      const inDialogs = new Set(selectAll("dialog button", tree));
      const outside = selectAll("button", tree).filter((button) => !inDialogs.has(button));
      assert.ok(outside.length > 0, file);
      for (const button of outside) {
        assert.equal(button.properties["hidden"], true, file);
        assert.equal(button.properties["disabled"], undefined, file);
      }
      for (const dialog of selectAll("dialog", tree)) assert.equal(dialog.properties["open"], undefined, file);
    }
    assert.ok(selectAll("dialog", parseHtml("posts/2021-02-18-two.html")).length > 0);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { speculationRules } from "./head-checks.ts";
import { SITE, htmlFiles, parseHtml, urlPathForHtml } from "./helpers.ts";

const list = (input: unknown): unknown[] => (Array.isArray(input) ? input : [input]);

function matches(predicate: unknown, url: string, base: string): boolean {
  assert.ok(typeof predicate === "object" && predicate !== null && !Array.isArray(predicate));
  const entries: [string, unknown][] = Object.entries(predicate);
  const [entry] = entries;
  assert.ok(entry && entries.length === 1, `predicate ${JSON.stringify(predicate)} must have exactly one key`);
  const [key, value] = entry;
  if (key === "href_matches") {
    return list(value).some((pattern) => {
      assert.equal(typeof pattern, "string");
      return new URLPattern(String(pattern), base).test(url);
    });
  }
  if (key === "and") return list(value).every((p) => matches(p, url, base));
  if (key === "or") return list(value).some((p) => matches(p, url, base));
  if (key === "not") return !matches(value, url, base);
  return assert.fail(`unexpected predicate ${key}`);
}

const prefetched = [
  "/",
  "/articles",
  "/notes",
  "/posts/2021-02-18-two",
  "/posts/2021-02-18-two#tldr",
  "/en",
  "/en/posts/2024-03-01-pair",
];
const excluded = [
  "/posts/2021-02-18-two.md",
  "/en/posts/x.md",
  "/rss.xml",
  "/en/rss.xml",
  "/sitemap.xml",
  "/llms.txt",
  "/robots.txt",
  "https://github.com/shuymn",
  "https://example.com/posts/x",
];

describe("CLAIM-36 speculation rules", () => {
  for (const file of htmlFiles().filter((f) => f !== "404.html")) {
    it(`prefetches same-origin HTML pages and skips raw files from ${file}`, () => {
      const base = new URL(urlPathForHtml(file), SITE).href;
      const [rules] = speculationRules(parseHtml(file));
      assert.ok(typeof rules === "object" && rules !== null && "prefetch" in rules && Array.isArray(rules.prefetch));
      assert.equal("prerender" in rules, false);
      const [rule] = rules.prefetch as unknown[];
      assert.ok(typeof rule === "object" && rule !== null && "where" in rule);
      for (const path of prefetched) assert.equal(matches(rule.where, new URL(path, SITE).href, base), true, path);
      for (const path of excluded) assert.equal(matches(rule.where, new URL(path, SITE).href, base), false, path);
    });
  }
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HEADER_RULE_LIMIT, renderHeaders } from "./headers.ts";

const STATIC_FILES = [
  "index.html",
  "404.html",
  "robots.txt",
  "llms.txt",
  "assets/main-AbC123.js",
  "assets/main-DeF456.css",
  "assets/avatar-0123abcd.webp",
  "og/default-89abcdef.png",
  "favicon.ico",
];

function corpus(count: number, locales: readonly ("ja" | "en")[]): string[] {
  return Array.from({ length: count }, (_, i) => `2021-01-01-p${i}`).flatMap((slug) =>
    locales.flatMap((locale) => {
      const prefix = locale === "en" ? "en/" : "";
      return [`${prefix}posts/${slug}.html`, `${prefix}posts/${slug}.md`, `og/${locale}/${slug}-0123abcd.png`];
    }),
  );
}

const JA_RULE = ["/posts/:slug.md", '  Link: <https://shuymn.me/posts/:slug>; rel="canonical"', ""];
const EN_RULE = ["/en/posts/:slug.md", '  Link: <https://shuymn.me/en/posts/:slug>; rel="canonical"', ""];
const FIXED_RULES = [
  "/assets/avatar-0123abcd.webp",
  "  Cache-Control: public, max-age=31536000, immutable",
  "",
  "/assets/main-AbC123.js",
  "  Cache-Control: public, max-age=31536000, immutable",
  "",
  "/assets/main-DeF456.css",
  "  Cache-Control: public, max-age=31536000, immutable",
  "",
  "/llms.txt",
  "  Content-Type: text/plain; charset=utf-8",
  "",
  "/robots.txt",
  "  Content-Type: text/plain; charset=utf-8",
  "",
  "/*",
  "  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: strict-origin-when-cross-origin",
  "",
];

describe("dist/_headers generation", () => {
  it("emits one placeholder Link rule for JA Markdown, exact asset and text rules, and the global rule", () => {
    assert.equal(renderHeaders([...STATIC_FILES, ...corpus(2, ["ja"])]), [...JA_RULE, ...FIXED_RULES].join("\n"));
  });

  it("adds the EN placeholder Link rule only when EN Markdown exists", () => {
    assert.equal(
      renderHeaders([...STATIC_FILES, ...corpus(2, ["ja", "en"])]),
      [...JA_RULE, ...EN_RULE, ...FIXED_RULES].join("\n"),
    );
  });

  it("keeps the output independent of input order and corpus size", () => {
    for (const locales of [["ja"], ["ja", "en"]] as const) {
      const small = renderHeaders([...STATIC_FILES, ...corpus(1, locales)]);
      const large = [...STATIC_FILES, ...corpus(500, locales)];
      assert.equal(renderHeaders(large), small);
      assert.equal(renderHeaders(large.toReversed()), small);
      assert.equal(renderHeaders(large.toSorted((a, b) => a.length - b.length || (a < b ? 1 : -1))), small);
    }
  });

  it("rejects Markdown files that no placeholder rule covers", () => {
    for (const file of [
      "notes.md",
      "posts/a/b.md",
      "en/posts/a/b.md",
      "posts/README.md",
      "en/posts/README.md",
      "posts/2021-02-30-not-a-date.md",
      "assets/notice.md",
      "fr/posts/a.md",
    ]) {
      assert.throws(() => renderHeaders([...STATIC_FILES, file]), new RegExp(file.replaceAll(".", "\\.")), file);
    }
  });

  it("does not mark OGP images immutable", () => {
    assert.doesNotMatch(renderHeaders([...STATIC_FILES, ...corpus(3, ["ja", "en"])]), /^\/og\//m);
  });

  it("counts asset and plain text rules toward the Cloudflare rule limit", () => {
    const assets = Array.from({ length: HEADER_RULE_LIMIT - 3 }, (_, i) => `assets/chunk-${i}.js`);
    assert.doesNotThrow(() => renderHeaders([...assets, "llms.txt", "posts/2021-01-01-a.md"]));
    assert.throws(
      () => renderHeaders([...assets, "llms.txt", "robots.txt", "posts/2021-01-01-a.md"]),
      /101 rules.*100/,
    );
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HEADER_RULE_LIMIT, renderHeaders } from "./headers.ts";

describe("dist/_headers generation", () => {
  it("emits exact rules for Markdown, plain text, and hashed assets plus the global rule", () => {
    const text = renderHeaders([
      "index.html",
      "posts/2021-02-18-two.html",
      "posts/2021-02-18-two.md",
      "en/posts/2021-02-18-two.md",
      "robots.txt",
      "assets/main-AbC123.js",
      "og/ja/2021-02-18-two-0123abcd.png",
      "llms.txt",
      "assets/notice-EfG456.txt",
      "og/default-89abcdef.png",
      "favicon.ico",
    ]);
    assert.equal(
      text,
      [
        "/posts/2021-02-18-two.md",
        "  Content-Type: text/markdown; charset=utf-8",
        '  Link: <https://shuymn.me/posts/2021-02-18-two>; rel="canonical"',
        "",
        "/en/posts/2021-02-18-two.md",
        "  Content-Type: text/markdown; charset=utf-8",
        '  Link: <https://shuymn.me/en/posts/2021-02-18-two>; rel="canonical"',
        "",
        "/assets/main-AbC123.js",
        "  Cache-Control: public, max-age=31536000, immutable",
        "",
        "/assets/notice-EfG456.txt",
        "  Content-Type: text/plain; charset=utf-8",
        "  Cache-Control: public, max-age=31536000, immutable",
        "",
        "/llms.txt",
        "  Content-Type: text/plain; charset=utf-8",
        "",
        "/og/default-89abcdef.png",
        "  Cache-Control: public, max-age=31536000, immutable",
        "",
        "/og/ja/2021-02-18-two-0123abcd.png",
        "  Cache-Control: public, max-age=31536000, immutable",
        "",
        "/robots.txt",
        "  Content-Type: text/plain; charset=utf-8",
        "",
        "/*",
        "  X-Content-Type-Options: nosniff",
        "  Referrer-Policy: strict-origin-when-cross-origin",
        "",
      ].join("\n"),
    );
  });

  it("counts plain text rules toward the Cloudflare rule limit", () => {
    const markdown = Array.from({ length: HEADER_RULE_LIMIT - 2 }, (_, i) => `posts/2021-01-01-p${i}.md`);
    assert.doesNotThrow(() => renderHeaders([...markdown, "llms.txt"]));
    assert.throws(() => renderHeaders([...markdown, "llms.txt", "robots.txt"]), /101 rules.*100/);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MarkdownContractError } from "./contract.ts";
import { renderMarkdown } from "./render.ts";

async function rejects(markdown: string, pattern: RegExp) {
  for (const variant of ["page", "feed"] as const) {
    await assert.rejects(
      renderMarkdown(markdown, variant, { canonicalUrl: "https://shuymn.me/posts/x", sourcePath: "posts/x.md" }),
      (error: unknown) => {
        assert.ok(error instanceof MarkdownContractError, String(error));
        assert.match(error.message, /posts\/x\.md/);
        assert.match(error.message, pattern);
        return true;
      },
    );
  }
}

async function accepts(markdown: string) {
  return (await renderMarkdown(markdown, "page")).html;
}

describe("CLAIM-05 Markdown contract", () => {
  it("rejects inline raw HTML", async () => {
    await rejects("CO<sub>2</sub> level\n", /line 1: raw HTML/);
  });

  it("rejects block raw HTML", async () => {
    await rejects("Intro\n\n<div>\nblock\n</div>\n", /line 3: raw HTML/);
  });

  for (const url of [
    "javascript:alert(1)",
    "data:text/html,hi",
    "vbscript:msgbox",
    "JaVaScRiPt:alert(1)",
    "file:///etc/passwd",
  ]) {
    it(`rejects the disallowed link scheme ${url}`, async () => {
      await rejects(`[x](${url})\n`, /URL scheme/);
    });
  }

  it("rejects disallowed schemes in images, definitions, and autolinks", async () => {
    await rejects("![x](data:image/png;base64,AAAA)\n", /URL scheme/);
    await rejects("[x][ref]\n\n[ref]: javascript:alert(1)\n", /URL scheme/);
    await rejects("<javascript:alert(1)>\n", /URL scheme|raw HTML/);
  });

  it("accepts http, https, mailto, relative paths, and fragments", async () => {
    const html = await accepts(
      "[a](http://a.example) [b](https://b.example) [c](mailto:mail@shuymn.me) [d](../other) [e](/posts/x) [f](#frag) [g](./img.png)\n",
    );
    for (const href of [
      "http://a.example",
      "https://b.example",
      "mailto:mail@shuymn.me",
      "../other",
      "/posts/x",
      "#frag",
      "./img.png",
    ]) {
      assert.ok(html.includes(`href="${href}"`), href);
    }
  });

  it("rejects trailing spaces and tabs outside code", async () => {
    await rejects("line with spaces  \nnext\n", /line 1: trailing whitespace/);
    await rejects("first\n\nline with tab\t\n", /line 3: trailing whitespace/);
  });

  it("rejects an unescaped backslash that ends a paragraph or heading", async () => {
    await rejects("first line\\\nlast line\\\n\nnext\n", /line 2: an unescaped backslash/);
    await rejects("## Heading \\\n", /line 1: an unescaped backslash/);
    await rejects("odd \\\\\\\n", /backslash/);
  });

  it("rejects a block-final backslash in a setext heading", async () => {
    await rejects("Heading\\\n-------\n", /line 1: an unescaped backslash/);
    await rejects("Heading \\\n=======\n", /an unescaped backslash/);
  });

  it("accepts escaped punctuation at the end of a paragraph or heading", async () => {
    assert.ok((await accepts("text \\#\n")).includes("<p>text #</p>"));
    assert.ok((await accepts("## Title \\#\n")).includes(">Title #</h2>"));
  });

  it("keeps HTML-looking text in code, fenced whitespace, and escaped backslashes valid", async () => {
    const html = await accepts(
      [
        "Inline `<div>` code and `a\\` end.",
        "",
        "```html",
        "<div>  ",
        "\t",
        "</div>",
        "```",
        "",
        "Literal \\\\",
        "",
      ].join("\n"),
    );
    assert.ok(html.includes("&#x3C;div>") || html.includes("&lt;div&gt;"));
    assert.ok(html.includes("Literal \\</p>"));
  });

  it("allows a mid-paragraph backslash hard break", async () => {
    assert.ok((await accepts("one\\\ntwo\n")).includes("one<br>\ntwo"));
  });

  it("reports every violation with its line", async () => {
    await assert.rejects(renderMarkdown("a <b>x</b>\n\n[y](javascript:1)\n", "page"), (error: unknown) => {
      assert.ok(error instanceof MarkdownContractError);
      assert.equal(error.violations.length, 3);
      return true;
    });
  });
});

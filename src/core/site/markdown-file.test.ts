import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { renderMarkdownFile } from "./markdown-file.ts";

describe("raw Markdown output", () => {
  it("prepends expanded YAML frontmatter to the exact body bytes", () => {
    const body = "\n\n本文 with `code`  \\\nnext\n\n";
    const text = renderMarkdownFile({
      title: 'Quote "and" colon: yes',
      description: "説明",
      publishedOn: "2026-05-08",
      locale: "ja",
      canonicalUrl: "https://shuymn.me/posts/2026-05-08-x",
      body,
    });
    assert.ok(text.startsWith("---\n"));
    const end = text.indexOf("\n---\n", 4);
    assert.deepEqual(parse(text.slice(4, end + 1)), {
      title: 'Quote "and" colon: yes',
      description: "説明",
      published: "2026-05-08",
      lang: "ja",
      canonical: "https://shuymn.me/posts/2026-05-08-x",
    });
    assert.equal(text.slice(end + 5), body);
  });
});

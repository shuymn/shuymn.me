import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { select } from "hast-util-select";
import { parse } from "yaml";
import { SITE, attr, distDir, parseHtml, readSourcePosts } from "./helpers.ts";

describe("CLAIM-19 raw Markdown files", () => {
  for (const post of readSourcePosts()) {
    it(`reproduces the exact body bytes of ${post.slug}`, () => {
      const bytes = readFileSync(join(distDir, "posts", `${post.slug}.md`));
      const close = bytes.indexOf("\n---\n", 3);
      assert.ok(bytes.subarray(0, 4).equals(Buffer.from("---\n")));
      assert.ok(bytes.subarray(close + 5).equals(post.body), "body bytes");
      const frontmatter = parse(bytes.subarray(4, close + 1).toString("utf8"));
      assert.deepEqual(Object.keys(frontmatter), ["title", "description", "published", "lang", "canonical"]);
      assert.equal(frontmatter.title, post.title);
      assert.ok(String(frontmatter.description).length > 0);
      assert.equal(String(frontmatter.published), post.slug.slice(0, 10));
      assert.equal(frontmatter.lang, "ja");
      assert.equal(frontmatter.canonical, `${SITE}/posts/${post.slug}`);
      const head = parseHtml(`posts/${post.slug}.html`);
      assert.equal(attr(select('link[rel="alternate"][type="text/markdown"]', head), "href"), `/posts/${post.slug}.md`);
      assert.equal(attr(select('meta[name="description"]', head), "content"), frontmatter.description);
    });
  }

  it("keeps the leading blank line and final newline", () => {
    const post = readSourcePosts().find((p) => p.slug === "2020-12-24-ontology");
    assert.ok(post?.body.subarray(0, 1).equals(Buffer.from("\n")));
    assert.equal(post?.body.at(-1), 0x0a);
  });
});

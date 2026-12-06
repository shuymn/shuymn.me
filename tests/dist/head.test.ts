import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertHeadMetadata } from "./head-checks.ts";
import { distDir, htmlFiles, parseHtml, readSourcePosts } from "./helpers.ts";

const titles = new Map(readSourcePosts().map((p) => [p.slug, p.title]));
const pages = htmlFiles().filter((file) => file !== "404.html");
const listPages: Record<string, { title: string; ogTitle: string; jsonLdTypes: string[] }> = {
  "index.html": { title: "shuymn.me", ogTitle: "shuymn.me", jsonLdTypes: ["Person", "WebSite"] },
  "writing.html": { title: "Writing | shuymn.me", ogTitle: "Writing", jsonLdTypes: [] },
  "archive.html": { title: "Archive | shuymn.me", ogTitle: "Archive", jsonLdTypes: [] },
};

describe("CLAIM-16 / GOAL-09 head metadata", () => {
  it("walks every emitted public page", () => {
    assert.equal(pages.length, 26);
  });

  for (const file of pages) {
    it(`has complete metadata on ${file}`, () => {
      const tree = parseHtml(file);
      if (file.startsWith("posts/")) {
        const slug = file.slice("posts/".length, -".html".length);
        const title = titles.get(slug) ?? "";
        assertHeadMetadata(tree, {
          dir: distDir,
          file,
          locale: "ja",
          title: `${title} | shuymn.me`,
          ogTitle: title,
          article: { slug },
          jsonLdTypes: ["BlogPosting"],
        });
      } else {
        const expected = listPages[file];
        assert.ok(expected, file);
        assertHeadMetadata(tree, { dir: distDir, file, locale: "ja", ...expected });
      }
    });
  }
});

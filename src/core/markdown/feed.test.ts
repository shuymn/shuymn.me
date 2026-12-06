import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromHtml } from "hast-util-from-html";
import { selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { renderMarkdown } from "./render.ts";
import { corpusPost } from "./test-corpus.ts";

const canonicalUrl = "https://shuymn.me/posts/2021-09-29-alt-docker-for-mac";

describe("CLAIM-10 feed variant", () => {
  it("keeps body and code text as plain markup without page UI or styles", async () => {
    const p = await corpusPost("2021-09-29-alt-docker-for-mac");
    const { html } = await renderMarkdown(p.markdown, "feed", { canonicalUrl });
    const tree = fromHtml(html, { fragment: true });
    const codes = selectAll("pre > code.language-bash", tree);
    assert.equal(codes.length, 2);
    const sources = [...p.markdown.matchAll(/```bash\n([\s\S]*?)\n```/g)].map((m) => `${m[1]}\n`);
    assert.deepEqual(
      codes.map((c) => toString(c)),
      sources,
    );
    assert.ok(selectAll("h2", tree).length >= 3);
    assert.ok(toString(tree).includes("TL;DR"));
    for (const forbidden of ["--shiki", "style=", "<button", "heading-anchor", "<figure", "tabindex"]) {
      assert.equal(html.includes(forbidden), false, forbidden);
    }
  });

  it("resolves relative URLs and fragments against the article canonical URL", async () => {
    const markdown = [
      "See [details](#details), [sibling](./other), [root](/writing), [parent](../archive), and [ext](https://example.com/a?b#c).",
      "",
      "![local](/avatar.png) ![remote](https://i.gyazo.com/x.jpg)",
      "",
      "Note[^1].",
      "",
      "## Details",
      "",
      "[^1]: Footnote.",
      "",
    ].join("\n");
    const { html } = await renderMarkdown(markdown, "feed", { canonicalUrl });
    const tree = fromHtml(html, { fragment: true });
    const hrefs = selectAll("a", tree).map((a) => String(a.properties["href"]));
    assert.deepEqual(hrefs.slice(0, 5), [
      `${canonicalUrl}#details`,
      "https://shuymn.me/posts/other",
      "https://shuymn.me/writing",
      "https://shuymn.me/archive",
      "https://example.com/a?b#c",
    ]);
    for (const href of hrefs.slice(5)) assert.ok(href.startsWith(`${canonicalUrl}#`), href);
    assert.deepEqual(
      selectAll("img", tree).map((img) => img.properties["src"]),
      ["https://shuymn.me/avatar.png", "https://i.gyazo.com/x.jpg"],
    );
  });

  it("requires an absolute canonical URL", async () => {
    await assert.rejects(renderMarkdown("x\n", "feed", { canonicalUrl: "/posts/x" }), /canonical/i);
  });
});

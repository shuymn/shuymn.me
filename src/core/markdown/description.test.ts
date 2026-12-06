import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractDescription } from "./description.ts";
import { corpusPost } from "./test-corpus.ts";

const bodyOf = async (slug: string) => {
  const { markdown, title } = await corpusPost(slug);
  return { markdown, title };
};

const graphemes = (s: string) => [...new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(s)].length;

describe("CLAIM-11 description extraction", () => {
  it("prefers frontmatter description", () => {
    assert.equal(extractDescription({ markdown: "\nBody text.\n", title: "T", description: "Given" }), "Given");
  });

  it("falls back to the title when there is no paragraph (steam-sale)", async () => {
    assert.equal(extractDescription(await bodyOf("2021-11-27-steam-sale")), "Steamのオータムセールで買ったゲーム");
  });

  it("retains hyphens such as 14-inch", async () => {
    const description = extractDescription(await bodyOf("2021-11-23-m1-pro"));
    assert.ok(
      description.startsWith("最近発売されたMacBook Pro（14-inch, 2021）の吊るし最弱モデルを買った。"),
      description,
    );
  });

  for (const slug of [
    "2021-04-28-language-support",
    "2021-04-24-how-i-gather-techinical-information-in-english",
    "2021-09-29-alt-docker-for-mac",
    "2022-01-28-catch-up",
  ]) {
    it(`uses the first real paragraph after leading lists or headings (${slug})`, async () => {
      const p = await bodyOf(slug);
      const description = extractDescription(p);
      assert.notEqual(description, p.title);
      assert.ok(description.length > 0);
      assert.equal(/^[-#*]|\n/.test(description), false, description);
    });
  }

  it("skips headings, lists, images-only paragraphs and collapses whitespace", () => {
    const markdown =
      "\n## Heading\n\n- item\n\n![img](https://x.example/a.png)\n\nFirst\n  real   paragraph with [link](https://x.example) and `code`.\n";
    assert.equal(extractDescription({ markdown, title: "T" }), "First real paragraph with link and code.");
  });

  it("turns a backslash hard break into a space", () => {
    assert.equal(extractDescription({ markdown: "\none\\\ntwo\n", title: "T" }), "one two");
  });

  it("cuts after 120 graphemes to 119 plus an ellipsis without splitting clusters", () => {
    const family = "👨‍👩‍👧";
    const exact = `${"あ".repeat(119)}${family}`;
    assert.equal(extractDescription({ markdown: `\n${exact}\n`, title: "T" }), exact);
    const long = `${"あ".repeat(118)}${family}いう`;
    const cut = extractDescription({ markdown: `\n${long}\n`, title: "T" });
    assert.equal(cut, `${"あ".repeat(118)}${family}…`);
    assert.equal(graphemes(cut), 120);
  });
});

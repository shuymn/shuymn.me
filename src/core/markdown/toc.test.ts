import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { renderMarkdown } from "./render.ts";
import { corpusPost, loadCorpus, repoRoot } from "./test-corpus.ts";
import { nestToc, shouldShowToc } from "./toc.ts";

const legacySlugs: readonly string[] = JSON.parse(
  readFileSync(join(repoRoot, "tests/fixtures/legacy-baseline.json"), "utf8"),
).slugs;

function entry(id: string) {
  return { depth: 2 as const, id, text: id };
}

const eligible = [
  "2026-05-08-autonomy-needs-drive",
  "2026-04-23-why-interested-in-aituber",
  "2021-09-29-alt-docker-for-mac",
  "2021-04-28-language-support",
  "2021-04-24-how-i-gather-techinical-information-in-english",
  "2021-02-18-two",
  "2020-04-02-hello-world",
  "2020-12-30-good-bye-2020",
  "2021-02-21-anger-management",
  "2021-01-21-okamura-sylphy",
  "2022-01-28-catch-up",
  "2022-02-03-organize-mobile-lines",
];

describe("CLAIM-08 table of contents", () => {
  it("lists H2-H3 only, excluding H4, with exact labels and IDs", async () => {
    const p = await corpusPost("2021-01-21-okamura-sylphy");
    const { toc } = await renderMarkdown(p.markdown, "page");
    assert.deepEqual(toc, [
      { depth: 2, id: "バウヒュッテ-rs-950rr", text: "バウヒュッテ RS-950RR" },
      { depth: 3, id: "良いポイント", text: "良いポイント" },
      { depth: 3, id: "悪いポイント", text: "悪いポイント" },
      { depth: 2, id: "オカムラ-シルフィー", text: "オカムラ シルフィー" },
      { depth: 3, id: "良いポイント-1", text: "良いポイント" },
      { depth: 3, id: "悪いポイント-1", text: "悪いポイント" },
    ]);
  });

  it("nests H3 entries under their H2", () => {
    const tree = nestToc([
      { depth: 3, id: "orphan", text: "Orphan" },
      { depth: 2, id: "a", text: "A" },
      { depth: 3, id: "a1", text: "A1" },
      { depth: 3, id: "a2", text: "A2" },
      { depth: 2, id: "b", text: "B" },
    ]);
    assert.deepEqual(
      tree.map((n) => [n.id, n.children.map((c) => c.id)]),
      [
        ["orphan", []],
        ["a", ["a1", "a2"]],
        ["b", []],
      ],
    );
  });

  it("shows a TOC only with at least three entries", () => {
    assert.equal(shouldShowToc([entry("a"), entry("b")]), false);
    assert.equal(shouldShowToc([entry("a"), entry("b"), entry("c")]), true);
  });

  it("selects the 12 eligible legacy posts, none of the other 11, and matches >= 3 H2-H3 entries for all posts", async () => {
    const legacySet = new Set(legacySlugs);
    const corpus = await loadCorpus();
    const shownLegacy: string[] = [];
    for (const p of corpus) {
      const { toc } = await renderMarkdown(p.markdown, "page");
      const show = shouldShowToc(toc);
      assert.equal(show, toc.length >= 3, p.slug);
      if (legacySet.has(p.slug) && show) shownLegacy.push(p.slug);
    }
    assert.deepEqual(shownLegacy.toSorted(), eligible.toSorted());
    assert.equal(legacySlugs.length - shownLegacy.length, 11);
  });
});

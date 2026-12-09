import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fromHtml } from "hast-util-from-html";
import { selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { DOCUMENT_IDS, renderMarkdown } from "./render.ts";
import { corpusPost, loadCorpus, repoRoot } from "./test-corpus.ts";

type Baseline = {
  readonly slugs: readonly string[];
  readonly headings: Readonly<Record<string, readonly { readonly depth: number; readonly id: string }[]>>;
};

const baseline: Baseline = JSON.parse(readFileSync(join(repoRoot, "tests/fixtures/legacy-baseline.json"), "utf8"));

async function page(slug: string) {
  const p = await corpusPost(slug);
  return renderMarkdown(p.markdown, "page", { sourcePath: p.sourcePath });
}

async function ids(slug: string) {
  const { html } = await page(slug);
  return selectAll("h2, h3, h4", fromHtml(html, { fragment: true })).map((h) => h.properties["id"]);
}

describe("CLAIM-06 hard breaks and corpus GFM", () => {
  it("renders the ontology mid-paragraph break and lone-backslash line as exact double <br>", async () => {
    const { html } = await page("2020-12-24-ontology");
    const first = html.slice(html.indexOf("<p>"), html.indexOf("</p>") + 4);
    assert.equal(
      first,
      '<p>Rain Dropsのセカンドミニアルバム『<a href="https://www.universal-music.co.jp/raindrops/ontology/">オントロジー</a>』を買った。<br>\n<br>\n理由はちょっと普通ではなくて、以前ほんの少し関わらせていただいた縁でクレジットに名前を載せていただいていたからという利己的な？理由から。</p>',
    );
    assert.equal(html.includes("\\"), false);
  });

  it("keeps soft line breaks as plain newlines and escaped backslashes as literals", async () => {
    const { html } = await renderMarkdown("one\ntwo\n\nthree \\\\\n", "page");
    assert.equal(html, "<p>one\ntwo</p>\n<p>three \\</p>");
  });

  it("keeps two:16 bold domains as text and autolinks the plain URL on line 18", async () => {
    const { html } = await page("2021-02-18-two");
    assert.ok(html.includes("https://<strong>twitter.com</strong>/shuymn"));
    assert.ok(html.includes("https://<strong>two.shuymn.me</strong>/shuymn"));
    assert.equal(/<a[^>]*>[^<]*<strong>twitter\.com/.test(html), false);
    assert.ok(html.includes('<a href="https://two.shuymn.me">https://two.shuymn.me</a>'));
  });

  it("renders the renewal table with centered linked cells through CSS classes instead of obsolete align", async () => {
    const tree = fromHtml((await page("2020-12-22-renewal")).html, { fragment: true });
    const cells = selectAll("td", tree);
    assert.equal(cells.length, 6);
    for (const cell of [...cells, ...selectAll("th", tree)]) {
      assert.equal(cell.properties["align"], undefined);
      assert.deepEqual(cell.properties["className"], ["align-center"]);
    }
    const links = selectAll("td a", tree).map((a) => a.properties["href"]);
    assert.deepEqual(links, [
      "https://www.gatsbyjs.com/",
      "https://www.netlify.com/",
      "https://nextjs.org/",
      "https://vercel.com/",
    ]);
    assert.equal(selectAll("th", tree).length, 3);
  });

  it("keeps the five external image URLs exactly", async () => {
    const images: string[] = [];
    for (const slug of ["2020-04-02-hello-world", "2021-01-10-intake-vent-replace"]) {
      const tree = fromHtml((await page(slug)).html, { fragment: true });
      images.push(...selectAll("img", tree).map((img) => String(img.properties["src"])));
    }
    assert.deepEqual(images, [
      "https://pbs.twimg.com/media/EUh5fvRU8AAU3Pa?format=jpg&name=large",
      "https://pbs.twimg.com/media/EUhxaJGUwAIu_f9?format=jpg&name=large",
      "https://i.gyazo.com/cb97fcd462f18192aa6ff1b001cb6fcb.jpg",
      "https://i.gyazo.com/22dd93e040e23e7b97f5f5e7744bacca.jpg",
      "https://i.gyazo.com/50f44040855a0e81d08b58fe1c41f378.jpg",
    ]);
  });

  it("renders CO₂ as plain text", async () => {
    assert.ok((await page("2021-01-10-intake-vent-replace")).html.includes("CO₂濃度"));
  });
});

describe("CLAIM-07 legacy heading IDs", () => {
  it("preserves all 23 legacy slugs in the corpus", async () => {
    assert.equal(baseline.slugs.length, 23);
    const corpusSlugs = new Set((await loadCorpus()).map((p) => p.slug));
    for (const slug of baseline.slugs) {
      assert.ok(corpusSlugs.has(slug), `missing legacy slug ${slug}`);
    }
  });

  for (const slug of baseline.slugs) {
    it(`matches the legacy H2-H4 IDs for ${slug}`, async () => {
      const tree = fromHtml((await page(slug)).html, { fragment: true });
      const headings = selectAll("h2, h3, h4", tree).map((h) => ({
        depth: Number(h.tagName[1]),
        id: String(h.properties["id"]),
      }));
      assert.deepEqual(headings, baseline.headings[slug]);
      const allIds = selectAll("[id]", tree).map((n) => String(n.properties["id"]));
      assert.equal(new Set(allIds).size, allIds.length, "IDs are unique within the page");
      const anchors = selectAll("a.heading-anchor", tree).map((a) => String(a.properties["href"]));
      assert.deepEqual(
        anchors,
        headings.map((h) => `#${h.id}`),
      );
    });
  }

  it("keeps the representative legacy fragments", async () => {
    const sylphy = await ids("2021-01-21-okamura-sylphy");
    assert.ok(sylphy.includes("良いポイント") && sylphy.includes("良いポイント-1"));
    assert.ok(sylphy.includes("悪いポイント") && sylphy.includes("悪いポイント-1"));
    assert.ok(sylphy.includes("1-腰が痛くなったりしない"));
    assert.equal((await ids("2021-09-29-alt-docker-for-mac"))[0], "tldr");
    assert.equal((await ids("2022-01-28-catch-up"))[0], "tldr");
  });

  it("places heading anchors as siblings so the heading name stays clean", async () => {
    const tree = fromHtml((await page("2021-01-21-okamura-sylphy")).html, { fragment: true });
    for (const heading of selectAll("h2, h3, h4", tree)) {
      assert.equal(selectAll("a", heading).length, 0);
      assert.equal(toString(heading).includes("#"), false);
    }
  });
});

describe("CLAIM-07 / CLAIM-08 IDs that collide with page or footnote IDs", () => {
  it("gives empty heading slugs distinct fallback IDs, permalinks, and TOC targets", async () => {
    const { html, toc } = await renderMarkdown("## Section\n\n## !!!\n\n### ???\n", "page");
    const tree = fromHtml(html, { fragment: true });
    const headingIds = ["section", "section-1", "section-2"];
    assert.deepEqual(
      selectAll("h2, h3", tree).map((node) => node.properties["id"]),
      headingIds,
    );
    assert.deepEqual(
      selectAll("a.heading-anchor", tree).map((node) => node.properties["href"]),
      headingIds.map((id) => `#${id}`),
    );
    assert.deepEqual(
      toc.map((entry) => entry.id),
      headingIds,
    );
  });

  const markdown = [
    "## Main",
    "",
    "## footnote-label",
    "",
    "## user-content-fn-a",
    "",
    "## toc-label",
    "",
    "## share-dialog-title",
    "",
    "## share-host",
    "",
    "## share-host-error",
    "",
    "## share-host-hint",
    "",
    "Text[^a]",
    "",
    "[^a]: Note.",
    "",
  ].join("\n");

  it("suffixes authored headings that collide with document or footnote IDs and keeps footnotes paired", async () => {
    const { html, toc } = await renderMarkdown(markdown, "page");
    const tree = fromHtml(html, { fragment: true });
    const headings = selectAll("div.heading > h2", tree);
    assert.deepEqual(
      headings.map((h) => h.properties["id"]),
      [
        "main-1",
        "footnote-label-1",
        "user-content-fn-a-1",
        "toc-label-1",
        "share-dialog-title-1",
        "share-host-1",
        "share-host-error-1",
        "share-host-hint-1",
      ],
    );
    assert.deepEqual(
      toc.map((entry) => [entry.id, entry.text]),
      [
        ["main-1", "Main"],
        ["footnote-label-1", "footnote-label"],
        ["user-content-fn-a-1", "user-content-fn-a"],
        ["toc-label-1", "toc-label"],
        ["share-dialog-title-1", "share-dialog-title"],
        ["share-host-1", "share-host"],
        ["share-host-error-1", "share-host-error"],
        ["share-host-hint-1", "share-host-hint"],
      ],
    );
    const allIds = selectAll("[id]", tree).map((n) => String(n.properties["id"]));
    assert.equal(new Set(allIds).size, allIds.length, allIds.join(", "));
    for (const reserved of Object.values(DOCUMENT_IDS)) assert.equal(allIds.includes(reserved), false, reserved);
    const ref = selectAll("a[data-footnote-ref]", tree)[0];
    assert.equal(ref?.properties["href"], "#user-content-fn-a");
    assert.equal(selectAll('li[id="user-content-fn-a"]', tree).length, 1);
    const footnoteHeading = selectAll("section[data-footnotes] h2", tree)[0];
    assert.equal(footnoteHeading?.properties["id"], "footnote-label");
    assert.equal(selectAll('a.heading-anchor[href="#footnote-label"]', tree).length, 0);
  });
});

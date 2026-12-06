import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import { select, selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { attr, buildFixture, newestFirst, parseHtml, readSourcePosts, type Fixture } from "./helpers.ts";

const posts = readSourcePosts();
const main = newestFirst(posts.filter((p) => !p.archive));
const archive = newestFirst(posts.filter((p) => p.archive));
const dot = (slug: string) => slug.slice(0, 10).replaceAll("-", ".");
const tocPosts = new Set([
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
]);

describe("GOAL-02 list pages", () => {
  it("shows the counts from the corpus audit", () => {
    assert.equal(main.length, 8);
    assert.equal(archive.length, 15);
  });

  it("lists the latest 5 Main posts, All writing, and the derived Archive teaser on /", () => {
    const tree = parseHtml("index.html");
    const rows = selectAll(".home-writing .post-row a", tree).map((a) => attr(a, "href"));
    assert.deepEqual(
      rows,
      main.slice(0, 5).map((p) => `/posts/${p.slug}`),
    );
    assert.equal(attr(select('.home-writing a[href="/writing"]', tree), "href"), "/writing");
    const teaser = select(".archive-teaser a", tree);
    assert.equal(attr(teaser, "href"), "/archive");
    assert.equal(toString(teaser ?? tree), "2020–2022 · 15 →");
  });

  for (const [file, list, count] of [
    ["writing.html", main, "8 posts"],
    ["archive.html", archive, "2020–2022 · 15"],
  ] as const) {
    it(`groups ${file} by year newest first`, () => {
      const tree = parseHtml(file);
      assert.equal(toString(select(".page-count", tree) ?? tree), count);
      assert.deepEqual(
        selectAll(".post-row a", tree).map((a) => attr(a, "href")),
        list.map((p) => `/posts/${p.slug}`),
      );
      const years = selectAll(".year-label", tree).map((h) => toString(h));
      assert.deepEqual(years, [...new Set(list.map((p) => p.slug.slice(0, 4)))]);
      for (const group of selectAll(".year-group", tree)) {
        const year = toString(select(".year-label", group) ?? group);
        for (const a of selectAll(".post-row a", group)) assert.ok(attr(a, "href")?.startsWith(`/posts/${year}`));
      }
    });
  }
});

describe("CLAIM-08 / GOAL-03 article shell", () => {
  for (const post of posts) {
    it(`renders the article shell for ${post.slug}`, () => {
      const tree = parseHtml(`posts/${post.slug}.html`);
      assert.equal(toString(select(".meta-row time", tree) ?? tree), dot(post.slug));
      assert.equal(select(".meta-row .badge", tree) !== undefined, post.archive);
      assert.equal(attr(select('.meta-row a[type="text/markdown"]', tree), "href"), `/posts/${post.slug}.md`);
      assert.equal(toString(select("article h1", tree) ?? tree), post.title);
      assert.ok(select(".author-box", tree));
      const toc = select("nav.toc", tree);
      assert.equal(toc !== undefined, tocPosts.has(post.slug), "TOC presence");
      if (toc) {
        const tocHrefs = selectAll("a", toc).map((a) => attr(a, "href")?.slice(1));
        const headingIds = selectAll(".prose h2, .prose h3", tree).map((h) => attr(h, "id"));
        assert.deepEqual(tocHrefs, headingIds);
        for (const nested of selectAll("ol ol a", toc)) {
          const id = attr(nested, "href")?.slice(1) ?? "";
          assert.equal(select(`[id="${id}"]`, tree)?.tagName, "h3");
        }
      }
      const list = post.archive ? archive : main;
      const index = list.findIndex((p) => p.slug === post.slug);
      const older = list[index + 1];
      const newer = list[index - 1];
      assert.equal(attr(select('.post-nav a[rel="prev"]', tree), "href"), older ? `/posts/${older.slug}` : undefined);
      assert.equal(attr(select('.post-nav a[rel="next"]', tree), "href"), newer ? `/posts/${newer.slug}` : undefined);
      assert.equal(attr(select(".post-nav .back-link", tree), "href"), post.archive ? "/archive" : "/writing");
    });
  }

  it("keeps H4 headings out of the okamura-sylphy TOC while giving them anchors", () => {
    const tree = parseHtml("posts/2021-01-21-okamura-sylphy.html");
    assert.equal(selectAll("nav.toc a", tree).length, 6);
    assert.equal(selectAll(".prose h4", tree).length, 12);
    assert.equal(selectAll(".heading-h4 > a.heading-anchor", tree).length, 12);
  });

  it("does not mark parent nav items as current on article pages", () => {
    assert.equal(selectAll('header [aria-current="page"]', parseHtml("posts/2021-02-18-two.html")).length, 0);
    assert.deepEqual(
      selectAll('header [aria-current="page"]', parseHtml("writing.html")).map((a) => attr(a, "href")),
      ["/writing"],
    );
    assert.deepEqual(
      selectAll('header [aria-current="page"]', parseHtml("archive.html")).map((a) => attr(a, "href")),
      ["/archive"],
    );
    assert.equal(selectAll('[aria-current="page"]', parseHtml("index.html")).length, 0);
  });
});

describe("CLAIM-07 / CLAIM-08 complete-document IDs", () => {
  let fixture: Fixture | undefined;
  const slug = "2024-05-01-colliding-ids";
  const citationsSlug = "2024-05-02-colliding-citations";

  before(async () => {
    fixture = await buildFixture("ids", {
      [`${slug}.md`]: [
        "---",
        'title: "Colliding IDs"',
        "---",
        "",
        "## Main",
        "",
        "## footnote-label",
        "",
        "## user-content-fn-a",
        "",
        "Text[^a]",
        "",
        "[^a]: Note.",
        "",
      ].join("\n"),
      [`${citationsSlug}.md`]: [
        "---",
        'title: "Colliding citations"',
        "---",
        "",
        'A[^x] B[^x] C[^x-2] D[^%22] E[^"]',
        "",
        "[^x]: First note.",
        "",
        "[^x-2]: Second note.",
        "",
        "[^%22]: Third note.",
        "",
        '[^"]: Fourth note.',
        "",
      ].join("\n"),
    });
  });

  after(async () => {
    if (fixture) await rm(fixture.root, { recursive: true, force: true });
  });

  it("keeps every ID unique, pairs the footnote, and lists the three authored H2s in the TOC", () => {
    assert.ok(fixture);
    const tree = parseHtml(`posts/${slug}.html`, fixture.out);
    const ids = selectAll("[id]", tree).map((node) => attr(node, "id") ?? "");
    assert.equal(new Set(ids).size, ids.length, ids.join(", "));
    assert.equal(select("main", tree)?.properties["id"], "main");
    assert.equal(attr(select("a.skip-link", tree), "href"), "#main");
    const tocTargets = selectAll("nav.toc a", tree).map((a) => attr(a, "href"));
    assert.deepEqual(tocTargets, ["#main-1", "#footnote-label-1", "#user-content-fn-a-1"]);
    for (const target of tocTargets) assert.match(select(`[id="${target?.slice(1)}"]`, tree)?.tagName ?? "", /^h2$/);
    const ref = select("a[data-footnote-ref]", tree);
    assert.equal(select(`[id="${attr(ref, "href")?.slice(1)}"]`, tree)?.tagName, "li");
    const backref = select("a[data-footnote-backref]", tree);
    assert.equal(attr(backref, "href"), `#${attr(ref, "id")}`);
  });

  it("pairs each repeated or colliding citation with the backlinks from its own note", () => {
    assert.ok(fixture);
    const tree = parseHtml(`posts/${citationsSlug}.html`, fixture.out);
    const ids = selectAll("[id]", tree).map((node) => attr(node, "id"));
    assert.equal(new Set(ids).size, ids.length, ids.join(", "));
    const refs = selectAll("a[data-footnote-ref]", tree);
    assert.deepEqual(
      refs.map((ref) => toString(ref)),
      ["1", "1", "2", "3", "4"],
    );
    const notes = selectAll("section[data-footnotes] > ol > li", tree);
    assert.equal(notes.length, 4);
    for (const [index, note] of notes.entries()) {
      const number = String(index + 1);
      const citations = refs.filter((ref) => toString(ref) === number);
      for (const ref of citations) assert.equal(attr(ref, "href"), `#${attr(note, "id")}`);
      assert.deepEqual(
        selectAll("a[data-footnote-backref]", note).map((ref) => attr(ref, "href")),
        citations.map((ref) => `#${attr(ref, "id")}`),
      );
    }
  });
});

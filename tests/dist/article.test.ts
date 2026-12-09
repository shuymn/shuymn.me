import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import { select, selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { attr, buildFixture, newestFirst, parseHtml, readSourcePosts, type Fixture } from "./helpers.ts";

const posts = readSourcePosts();
const articles = newestFirst(posts.filter((p) => !p.notes));
const notes = newestFirst(posts.filter((p) => p.notes));
const dot = (slug: string) => slug.slice(0, 10).replaceAll("-", ".");

describe("GOAL-02 list pages", () => {
  it("preserves at least the baseline corpus counts and partitions every post", () => {
    assert.ok(articles.length >= 8);
    assert.ok(notes.length >= 15);
    assert.equal(articles.length + notes.length, posts.length);
  });

  it("lists five full-date posts and an all-posts link for each section on /", () => {
    const tree = parseHtml("index.html");
    const sections = selectAll("section.home-section", tree);
    assert.deepEqual(
      sections.map((section) => toString(select("h2.section-heading", section) ?? section)),
      ["Articles", "Notes"],
    );
    for (const [index, [path, list]] of (
      [
        ["articles", articles],
        ["notes", notes],
      ] as const
    ).entries()) {
      const section = sections[index];
      assert.ok(section);
      const more = select(".section-more-link", section);
      assert.equal(attr(more, "href"), `/${path}`);
      assert.equal(toString(more ?? section), `All ${path} →`);
      assert.deepEqual(
        selectAll(".post-row a", section).map((a) => attr(a, "href")),
        list.slice(0, 5).map((p) => `/posts/${p.slug}`),
      );
      assert.deepEqual(
        selectAll(".post-row time", section).map((time) => toString(time)),
        list.slice(0, 5).map((p) => dot(p.slug)),
      );
    }
    assert.deepEqual(
      selectAll(".site-header nav a", tree).map((a) => [toString(a), attr(a, "href")]),
      [
        ["Articles", "/articles"],
        ["Notes", "/notes"],
      ],
    );
  });

  for (const [file, list] of [
    ["articles.html", articles],
    ["notes.html", notes],
  ] as const) {
    it(`groups ${file} by year newest first`, () => {
      const tree = parseHtml(file);
      assert.equal(
        toString(select(".page-count", tree) ?? tree),
        `${list.length} ${list.length === 1 ? "post" : "posts"}`,
      );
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
      assert.ok(select("main.article-main", tree));
      assert.equal(toString(select(".meta-start time", tree) ?? tree), dot(post.slug));
      assert.equal(select(".meta-row .badge", tree), undefined);
      assert.ok(select(".article-header > h1:first-child + .meta-row", tree));
      assert.equal(attr(select('.meta-row a[type="text/markdown"]', tree), "href"), `/posts/${post.slug}.md`);
      assert.equal(toString(select("article h1", tree) ?? tree), post.title);
      assert.ok(select(".article-foot-meta + footer.author-box", tree));
      assert.ok(select("article > .prose ~ .article-footer", tree));
      assert.ok(select(".article-foot-meta > .share:first-child + a.muted-action", tree));
      assert.equal(toString(select(".author-name", tree) ?? tree), "Shu YAMANI");
      assert.equal(toString(select(".author-role", tree) ?? tree), "Software engineer");
      assert.equal(attr(select(".author-box .avatar", tree), "width"), "36");
      const history = select(".article-foot-meta a.muted-action", tree);
      assert.equal(attr(history, "href"), `https://github.com/shuymn/shuymn.me/commits/main/posts/${post.slug}.md`);
      assert.equal(toString(select(".article-foot-meta a.muted-action > span", tree) ?? tree), "History");
      assert.equal(attr(select(".article-foot-meta a.muted-action > svg", tree), "ariaHidden"), "true");
      assert.equal(attr(select(".article-foot-meta a.muted-action > svg", tree), "focusable"), "false");
      assert.equal(select("article a[href^='https://github.com/shuymn/shuymn.me/blob/main/posts/']", tree), undefined);
      const toc = select("nav.toc", tree);
      const headingIds = selectAll(".prose .heading > h2, .prose .heading > h3", tree).map((h) => attr(h, "id"));
      assert.equal(toc !== undefined, headingIds.length >= 3, "TOC presence");
      if (toc) {
        const tocHrefs = selectAll("a", toc).map((a) => attr(a, "href")?.slice(1));
        assert.deepEqual(tocHrefs, headingIds);
        for (const nested of selectAll("ol ol a", toc)) {
          const id = attr(nested, "href")?.slice(1) ?? "";
          assert.equal(select(`[id="${id}"]`, tree)?.tagName, "h3");
        }
      }
      const list = post.notes ? notes : articles;
      const index = list.findIndex((p) => p.slug === post.slug);
      const older = list[index + 1];
      const newer = list[index - 1];
      assert.equal(attr(select('.post-nav a[rel="prev"]', tree), "href"), older ? `/posts/${older.slug}` : undefined);
      assert.equal(attr(select('.post-nav a[rel="next"]', tree), "href"), newer ? `/posts/${newer.slug}` : undefined);
      assert.ok(select("article + nav.post-nav", tree));
      assert.deepEqual(
        selectAll(".post-nav > a .post-nav-label", tree).map((node) => toString(node)),
        [...(older ? ["← Previous"] : []), ...(newer ? ["Next →"] : [])],
      );
      assert.equal(select(".back-link", tree), undefined);
    });
  }

  it("keeps H4 headings out of the okamura-sylphy TOC while giving them anchors", () => {
    const tree = parseHtml("posts/2021-01-21-okamura-sylphy.html");
    assert.equal(selectAll("nav.toc a", tree).length, 6);
    assert.equal(selectAll(".prose h4", tree).length, 12);
    assert.equal(selectAll(".heading-h4 > a.heading-anchor", tree).length, 12);
    for (const anchor of selectAll(".heading-anchor", tree)) {
      assert.ok(attr(anchor, "ariaLabel"));
      assert.equal(toString(anchor), "");
      const svg = select("svg.heading-anchor-icon", anchor);
      assert.equal(attr(svg, "ariaHidden"), "true");
      assert.equal(attr(svg, "focusable"), "false");
      assert.equal(selectAll("line", svg ?? anchor).length, 4);
    }
  });

  it("does not mark parent nav items as current on article pages", () => {
    assert.equal(selectAll('header [aria-current="page"]', parseHtml("posts/2021-02-18-two.html")).length, 0);
    assert.deepEqual(
      selectAll('header [aria-current="page"]', parseHtml("articles.html")).map((a) => attr(a, "href")),
      ["/articles"],
    );
    assert.deepEqual(
      selectAll('header [aria-current="page"]', parseHtml("notes.html")).map((a) => attr(a, "href")),
      ["/notes"],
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
        "## share-host",
        "",
        "## share-dialog-title",
        "",
        "## share-host-error",
        "",
        "## share-host-hint",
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

  it("keeps every ID unique, pairs the footnote, and lists the authored H2s in the TOC", () => {
    assert.ok(fixture);
    const tree = parseHtml(`posts/${slug}.html`, fixture.out);
    const ids = selectAll("[id]", tree).map((node) => attr(node, "id") ?? "");
    assert.equal(new Set(ids).size, ids.length, ids.join(", "));
    assert.equal(select("main", tree)?.properties["id"], "main");
    assert.equal(attr(select("a.skip-link", tree), "href"), "#main");
    const tocTargets = selectAll("nav.toc a", tree).map((a) => attr(a, "href"));
    assert.deepEqual(tocTargets, [
      "#main-1",
      "#footnote-label-1",
      "#user-content-fn-a-1",
      "#share-host-1",
      "#share-dialog-title-1",
      "#share-host-error-1",
      "#share-host-hint-1",
    ]);
    for (const target of tocTargets) assert.match(select(`[id="${target?.slice(1)}"]`, tree)?.tagName ?? "", /^h2$/);
    const dialog = select("dialog.share-dialog", tree);
    assert.ok(dialog);
    const byId = (id: string) => select(`[id="${id}"]`, tree);
    assert.equal(byId(attr(dialog, "ariaLabelledBy") ?? ""), select("h2", dialog));
    const label = select("label", dialog);
    const input = byId(attr(label, "htmlFor") ?? "");
    assert.equal(input, select("input", dialog));
    assert.deepEqual(
      (attr(input, "ariaDescribedBy") ?? "").split(" ").map((id) => byId(id)),
      [select(".share-error", dialog), select(".share-hint", dialog)],
    );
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
    const footnotes = selectAll("section[data-footnotes] > ol > li", tree);
    assert.equal(footnotes.length, 4);
    for (const [index, note] of footnotes.entries()) {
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

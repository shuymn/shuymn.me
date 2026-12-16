import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { XMLParser } from "fast-xml-parser";
import { select, selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { parse } from "yaml";
import { assertHeadMetadata } from "./head-checks.ts";
import { SITE, attr, distDir, htmlFiles, listFiles, meta, parseHeaderRules, parseHtml, runBuild } from "./helpers.ts";
import {
  assertAvatarSources,
  assertFooterLinkPlacement,
  assertInternalLinksResolve,
  assertMarkdownLinkPlacement,
  assertPersonalLinkPlacement,
  loadTrees,
} from "./link-checks.ts";
import { assertShareGroup } from "./share-checks.ts";

const MD_RULES = {
  ja: [
    "/posts/:slug.md",
    ["Content-Type: text/markdown; charset=utf-8", `Link: <${SITE}/posts/:slug>; rel="canonical"`],
  ],
  en: [
    "/en/posts/:slug.md",
    ["Content-Type: text/markdown; charset=utf-8", `Link: <${SITE}/en/posts/:slug>; rel="canonical"`],
  ],
};

function markdownRules(dir: string): [string, string[]][] {
  return [...parseHeaderRules(readFileSync(join(dir, "_headers"), "utf8"))].filter(
    ([path, headers]) => path.endsWith(".md") || headers.some((h) => /^link:/i.test(h)),
  );
}

describe("CLAIM-18 zero EN posts in the real build", () => {
  it("emits no en path, /en link, or hreflang", () => {
    assert.equal(
      listFiles(distDir).some((file) => file === "en.html" || file.startsWith("en/") || file.startsWith("og/en/")),
      false,
    );
    for (const file of htmlFiles()) {
      const tree = parseHtml(file);
      assert.equal(selectAll("[hreflang]", tree).length, 0, file);
      assert.equal(selectAll('a[href^="/en"], link[href^="/en"]', tree).length, 0, file);
    }
  });
});

describe("CLAIM-18 EN fixture build", () => {
  let root = "";
  let posts = "";
  let out = "";
  const pair = "2024-03-01-pair";
  const lone = "2024-03-02-english-only";
  const control = "2024-02-01-ja-only";
  const enOld = "2023-06-01-en-older";
  const jaOld = "2023-05-01-ja-older";

  before(async () => {
    root = await mkdtemp(join(tmpdir(), "shuymn-i18n-"));
    posts = join(root, "posts");
    out = join(root, "dist");
    await mkdir(join(posts, "en"), { recursive: true });
    await writeFile(join(posts, `${pair}.md`), '---\ntitle: "対訳のある記事"\n---\n\n本文です。\n');
    await writeFile(join(posts, `${control}.md`), '---\ntitle: "日本語だけの記事"\n---\n\n日本語の本文。\n');
    await writeFile(join(posts, "en", `${pair}.md`), '---\ntitle: "A paired post"\n---\n\nEnglish body.\n');
    await writeFile(join(posts, "en", `${lone}.md`), '---\ntitle: "An English-only post"\n---\n\nStandalone body.\n');
    await writeFile(
      join(posts, "en", `${enOld}.md`),
      '---\ntitle: "An older English post"\n---\n\nOld English body.\n',
    );
    await writeFile(join(posts, `${jaOld}.md`), '---\ntitle: "古い記事"\n---\n\n古い本文。\n');
    await runBuild(posts, out);
  });

  after(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("emits /en, EN HTML, Markdown, feed, and OGP files", () => {
    const files = listFiles(out);
    for (const expected of [
      "en.html",
      `en/posts/${pair}.html`,
      `en/posts/${lone}.html`,
      `en/posts/${pair}.md`,
      "en/rss.xml",
    ]) {
      assert.ok(files.includes(expected), expected);
    }
    assert.ok(files.some((f) => new RegExp(`^og/en/${pair}-[0-9a-f]{8}\\.png$`).test(f)));
    const enHome = parseHtml("en.html", out);
    assert.equal(attr(select("html", enHome), "lang"), "en");
    assert.deepEqual(
      selectAll(".list > .year-group .post-row a", enHome).map((a) => attr(a, "href")),
      [`/en/posts/${lone}`, `/en/posts/${pair}`, `/en/posts/${enOld}`],
    );
    const article = parseHtml(`en/posts/${pair}.html`, out);
    assert.equal(attr(select("html", article), "lang"), "en");
    assert.equal(meta(article, "og:locale"), "en_US");
    assert.match(meta(article, "og:image") ?? "", new RegExp(`/og/en/${pair}-[0-9a-f]{8}\\.png$`));
    assert.equal(attr(select('link[type="application/rss+xml"]', article), "href"), "/en/rss.xml");
    const feed = new XMLParser({ ignoreAttributes: false, isArray: (n) => n === "item" }).parse(
      readFileSync(join(out, "en/rss.xml"), "utf8"),
    );
    assert.deepEqual(
      feed.rss.channel.item.map((i: { link: string }) => i.link),
      [`${SITE}/en/posts/${lone}`, `${SITE}/en/posts/${pair}`, `${SITE}/en/posts/${enOld}`],
    );
    const md = readFileSync(join(out, `en/posts/${pair}.md`), "utf8");
    assert.match(md, /^lang: en$/m);
    assert.match(md, new RegExp(`^canonical: ${SITE}/en/posts/${pair}$`, "m"));
  });

  it("adds the EN Markdown Link rule to _headers", () => {
    assert.deepEqual(markdownRules(out), [MD_RULES.ja, MD_RULES.en]);
  });

  it("lists every EN post under one Posts heading on /en and every JA post on /posts", () => {
    const enHome = parseHtml("en.html", out);
    assert.equal(select("#notes", enHome), undefined);
    assert.equal(selectAll("h3", enHome).length, 0);
    assert.equal(toString(select(".list > .page-header > h1", enHome) ?? enHome), "Posts");
    assert.equal(toString(select(".page-count", enHome) ?? enHome), "3 posts");
    assert.deepEqual(
      selectAll(".post-row a", enHome).map((a) => attr(a, "href")),
      [`/en/posts/${lone}`, `/en/posts/${pair}`, `/en/posts/${enOld}`],
    );
    assert.deepEqual(
      selectAll("h2.year-label", enHome).map((h) => toString(h)),
      ["2024", "2023"],
    );
    const ids = selectAll("[id]", enHome).map((n) => attr(n, "id"));
    assert.equal(new Set(ids).size, ids.length, ids.join(", "));
    assert.deepEqual(
      selectAll(".site-header nav a", enHome).map((a) => [toString(a), attr(a, "href")]),
      [["Posts", "/en"]],
    );
    assert.deepEqual(
      selectAll('header [aria-current="page"]', enHome).map((a) => attr(a, "href")),
      ["/en"],
    );
    assert.deepEqual(
      selectAll(".site-header nav a", parseHtml(`en/posts/${lone}.html`, out)).map((a) => attr(a, "href")),
      ["/en"],
    );
    assert.deepEqual(
      selectAll(".post-row a", parseHtml("posts.html", out)).map((a) => attr(a, "href")),
      [`/posts/${pair}`, `/posts/${control}`, `/posts/${jaOld}`],
    );
  });

  const postNav = (file: string) =>
    selectAll(".post-nav > a", parseHtml(file, out)).map((a) => [attr(a, "rel"), attr(a, "href")]);

  it("links adjacent posts across every post in the same locale", () => {
    assert.deepEqual(postNav(`en/posts/${lone}.html`), [["prev", `/en/posts/${pair}`]]);
    assert.deepEqual(postNav(`en/posts/${pair}.html`), [
      ["prev", `/en/posts/${enOld}`],
      ["next", `/en/posts/${lone}`],
    ]);
    assert.deepEqual(postNav(`en/posts/${enOld}.html`), [["next", `/en/posts/${pair}`]]);
    assert.deepEqual(postNav(`posts/${jaOld}.html`), [["next", `/posts/${control}`]]);
  });

  it("gives every EN page the full head metadata contract", () => {
    const articles: Record<string, string> = {
      [pair]: "A paired post",
      [lone]: "An English-only post",
      [enOld]: "An older English post",
    };
    const enPages = htmlFiles(out).filter((file) => file === "en.html" || file.startsWith("en/"));
    assert.deepEqual(enPages, [
      "en.html",
      ...Object.keys(articles)
        .map((slug) => `en/posts/${slug}.html`)
        .toSorted(),
    ]);
    assertHeadMetadata(parseHtml("en.html", out), {
      dir: out,
      file: "en.html",
      locale: "en",
      title: "shuymn.me",
      ogTitle: "shuymn.me",
      jsonLdTypes: ["Person", "WebSite"],
    });
    for (const [slug, title] of Object.entries(articles)) {
      const file = `en/posts/${slug}.html`;
      assertHeadMetadata(parseHtml(file, out), {
        dir: out,
        file,
        locale: "en",
        title: `${title} | shuymn.me`,
        ogTitle: title,
        article: { slug },
        jsonLdTypes: ["BlogPosting"],
      });
      assert.equal(
        attr(select('link[rel="alternate"][type="text/markdown"]', parseHtml(file, out)), "href"),
        `/en/posts/${slug}.md`,
      );
    }
  });

  it("localizes the share row and uses each locale's canonical URL", () => {
    for (const slug of [pair, lone, enOld]) {
      const file = `en/posts/${slug}.html`;
      assertShareGroup(parseHtml(file, out), "en", file);
    }
    for (const slug of [pair, control, jaOld]) {
      const file = `posts/${slug}.html`;
      assertShareGroup(parseHtml(file, out), "ja", file);
    }
    const share = select(".share", parseHtml(`en/posts/${pair}.html`, out));
    assert.equal(attr(share, "dataShareUrl"), `${SITE}/en/posts/${pair}`);
  });

  it("reproduces the exact EN source body bytes under the generated frontmatter", () => {
    for (const slug of [pair, lone, enOld]) {
      const source = readFileSync(join(posts, "en", `${slug}.md`));
      const emitted = readFileSync(join(out, "en/posts", `${slug}.md`));
      const sourceClose = source.indexOf("\n---\n", 3);
      const emittedClose = emitted.indexOf("\n---\n", 3);
      assert.ok(emitted.subarray(emittedClose + 5).equals(source.subarray(sourceClose + 5)), slug);
      const frontmatter = parse(emitted.subarray(4, emittedClose + 1).toString("utf8"));
      assert.deepEqual(Object.keys(frontmatter), ["title", "description", "published", "lang", "canonical"]);
      assert.equal(frontmatter.lang, "en");
      assert.equal(String(frontmatter.published), slug.slice(0, 10));
      assert.equal(frontmatter.canonical, `${SITE}/en/posts/${slug}`);
    }
  });

  it("keeps chrome links in place and resolves every internal link on JA and EN pages", () => {
    const trees = loadTrees(out);
    assertPersonalLinkPlacement(trees);
    assertFooterLinkPlacement(trees);
    assertMarkdownLinkPlacement(trees);
    assertAvatarSources(out, trees);
    assert.ok(assertInternalLinksResolve(out, trees) > 50);
  });

  it("emits exact reciprocal hreflang and visible switches only for the pair", () => {
    const expected = [
      ["ja", `${SITE}/posts/${pair}`],
      ["en", `${SITE}/en/posts/${pair}`],
      ["x-default", `${SITE}/posts/${pair}`],
    ];
    for (const [file, switchHref] of [
      [`posts/${pair}.html`, `/en/posts/${pair}`],
      [`en/posts/${pair}.html`, `/posts/${pair}`],
    ] as const) {
      const tree = parseHtml(file, out);
      assert.deepEqual(
        selectAll("link[hreflang]", tree).map((l) => [attr(l, "hrefLang"), attr(l, "href")]),
        expected,
        file,
      );
      assert.equal(attr(select(".meta-row a[hreflang]", tree), "href"), switchHref);
    }
    for (const file of [`posts/${control}.html`, `en/posts/${lone}.html`]) {
      const tree = parseHtml(file, out);
      assert.equal(selectAll("[hreflang]", tree).length, 0, file);
    }
  });

  it("removes stale EN outputs after the last EN source is deleted", async () => {
    await rm(join(posts, "en"), { recursive: true, force: true });
    await runBuild(posts, out);
    const files = listFiles(out);
    assert.equal(
      files.some((f) => f === "en.html" || f.startsWith("en/") || f.startsWith("og/en/")),
      false,
    );
    assert.equal(existsSync(join(out, "en")), false);
    assert.deepEqual(markdownRules(out), [MD_RULES.ja]);
    const headerPaths = [...parseHeaderRules(readFileSync(join(out, "_headers"), "utf8")).keys()];
    assert.deepEqual(
      headerPaths.filter((path) => path.startsWith("/en/")),
      [],
    );
    for (const file of files.filter((f) => f.endsWith(".html"))) {
      assert.equal(selectAll("[hreflang]", parseHtml(file, out)).length, 0, file);
    }
  });
});

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { XMLParser } from "fast-xml-parser";
import { select, selectAll } from "hast-util-select";
import { SITE, attr, distDir, htmlFiles, listFiles, meta, parseHtml, runBuild } from "./helpers.ts";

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

  before(async () => {
    root = await mkdtemp(join(tmpdir(), "shuymn-i18n-"));
    posts = join(root, "posts");
    out = join(root, "dist");
    await mkdir(join(posts, "en"), { recursive: true });
    await writeFile(join(posts, `${pair}.md`), '---\ntitle: "対訳のある記事"\n---\n\n本文です。\n');
    await writeFile(join(posts, `${control}.md`), '---\ntitle: "日本語だけの記事"\n---\n\n日本語の本文。\n');
    await writeFile(join(posts, "en", `${pair}.md`), '---\ntitle: "A paired post"\n---\n\nEnglish body.\n');
    await writeFile(join(posts, "en", `${lone}.md`), '---\ntitle: "An English-only post"\n---\n\nStandalone body.\n');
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
      selectAll(".post-row a", enHome).map((a) => attr(a, "href")),
      [`/en/posts/${lone}`, `/en/posts/${pair}`],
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
      [`${SITE}/en/posts/${lone}`, `${SITE}/en/posts/${pair}`],
    );
    const md = readFileSync(join(out, `en/posts/${pair}.md`), "utf8");
    assert.match(md, /^lang: en$/m);
    assert.match(md, new RegExp(`^canonical: ${SITE}/en/posts/${pair}$`, "m"));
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
    for (const file of files.filter((f) => f.endsWith(".html"))) {
      assert.equal(selectAll("[hreflang]", parseHtml(file, out)).length, 0, file);
    }
  });
});

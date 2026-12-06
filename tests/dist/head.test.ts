import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { select, selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import {
  SITE,
  attr,
  distDir,
  htmlFiles,
  meta,
  parseHtml,
  pngSize,
  readSourcePosts,
  urlPathForHtml,
} from "./helpers.ts";

const titles = new Map(readSourcePosts().map((p) => [p.slug, p.title]));
const pages = htmlFiles().filter((file) => file !== "404.html");

describe("CLAIM-16 / GOAL-09 head metadata", () => {
  it("walks every emitted public page", () => {
    assert.equal(pages.length, 26);
  });

  for (const file of pages) {
    it(`has complete metadata on ${file}`, () => {
      const tree = parseHtml(file);
      const url = new URL(urlPathForHtml(file), SITE).href;
      const article = file.startsWith("posts/");
      const slug = article ? file.slice("posts/".length, -".html".length) : "";
      assert.equal(meta(tree, "viewport"), "width=device-width, initial-scale=1");
      assert.equal(meta(tree, "color-scheme"), "light dark");
      assert.ok(select('meta[charset="utf-8"]', tree));
      assert.ok(select('link[rel="icon"][href="/favicon.ico"]', tree));
      const title = toString(select("title", tree) ?? tree);
      const pageTitles: Record<string, string> = {
        "index.html": "shuymn.me",
        "writing.html": "Writing | shuymn.me",
        "archive.html": "Archive | shuymn.me",
      };
      assert.equal(title, article ? `${titles.get(slug)} | shuymn.me` : pageTitles[file]);
      const description = meta(tree, "description") ?? "";
      assert.ok(description.trim().length > 0);
      assert.deepEqual(
        selectAll('link[rel="canonical"]', tree).map((l) => attr(l, "href")),
        [url],
      );
      assert.equal(meta(tree, "og:url"), url);
      assert.equal(meta(tree, "og:type"), article ? "article" : "website");
      assert.equal(meta(tree, "og:site_name"), "shuymn.me");
      assert.equal(meta(tree, "og:locale"), "ja_JP");
      const listTitles: Record<string, string> = {
        "index.html": "shuymn.me",
        "writing.html": "Writing",
        "archive.html": "Archive",
      };
      assert.equal(meta(tree, "og:title"), article ? titles.get(slug) : listTitles[file]);
      assert.equal(meta(tree, "og:description"), description);
      assert.equal(meta(tree, "og:image:width"), "1200");
      assert.equal(meta(tree, "og:image:height"), "630");
      assert.ok((meta(tree, "og:image:alt") ?? "").length > 0);
      const image = meta(tree, "og:image") ?? "";
      assert.match(
        image,
        article
          ? new RegExp(`^${SITE}/og/ja/${slug}-[0-9a-f]{8}\\.png$`)
          : new RegExp(`^${SITE}/og/default-[0-9a-f]{8}\\.png$`),
      );
      const png = join(distDir, new URL(image).pathname);
      assert.ok(existsSync(png), image);
      assert.deepEqual(pngSize(readFileSync(png)), { width: 1200, height: 630 });
      assert.equal(meta(tree, "twitter:card"), "summary_large_image");
      assert.equal(meta(tree, "twitter:title"), meta(tree, "og:title"));
      assert.equal(meta(tree, "twitter:description"), description);
      assert.equal(meta(tree, "twitter:image"), image);
      assert.equal(meta(tree, "twitter:creator"), "@shuymn");
      assert.equal(attr(select('link[rel="alternate"][type="application/rss+xml"]', tree), "href"), "/rss.xml");
      assert.equal(meta(tree, "article:published_time"), article ? `${slug.slice(0, 10)}T00:00:00+09:00` : undefined);
      const jsonLd = selectAll('script[type="application/ld+json"]', tree).map((s) => JSON.parse(toString(s)));
      const types = jsonLd.map((value: { "@type": string }) => value["@type"]);
      if (article) {
        assert.deepEqual(types, ["BlogPosting"]);
        const [posting] = jsonLd;
        assert.equal(posting.headline, titles.get(slug));
        assert.equal(posting.url, url);
        assert.equal(posting.mainEntityOfPage["@id"], url);
        assert.equal(posting.datePublished, `${slug.slice(0, 10)}T00:00:00+09:00`);
        assert.equal(posting.image, image);
        assert.equal(posting.inLanguage, "ja");
        assert.equal(posting.description, description);
        assert.equal(posting.author.name, "shuymn");
      } else if (file === "index.html") {
        assert.deepEqual(types, ["Person", "WebSite"]);
        assert.deepEqual(jsonLd[0].sameAs, ["https://github.com/shuymn", "https://x.com/shuymn"]);
      } else {
        assert.deepEqual(types, []);
      }
    });
  }
});

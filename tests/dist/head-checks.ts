import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Root } from "hast";
import { select, selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { SITE, attr, meta, pngSize, urlPathForHtml } from "./helpers.ts";

export type ExpectedHead = {
  readonly dir: string;
  readonly file: string;
  readonly locale: "ja" | "en";
  readonly title: string;
  readonly ogTitle: string;
  readonly article?: { readonly slug: string };
  readonly jsonLdTypes: readonly string[];
};

const ogLocales = { ja: "ja_JP", en: "en_US" } as const;

const PREFETCH_INCLUDE = "/*";
const PREFETCH_EXCLUDE = ["/*.md", "/*.xml", "/*.txt"];
const SPECULATION_RULES = {
  prefetch: [
    {
      where: { and: [{ href_matches: PREFETCH_INCLUDE }, { not: { href_matches: PREFETCH_EXCLUDE } }] },
      eagerness: "moderate",
    },
  ],
};
const PREFETCHED = [
  "/",
  "/articles",
  "/notes",
  "/posts/2021-02-18-two",
  "/posts/2021-02-18-two#tldr",
  "/en",
  "/en/posts/x",
];
const NOT_PREFETCHED = [
  "/posts/2021-02-18-two.md",
  "/en/posts/x.md",
  "/rss.xml",
  "/en/rss.xml",
  "/sitemap.xml",
  "/llms.txt",
  "/robots.txt",
  "https://github.com/shuymn",
  "https://example.com/posts/x",
];

function assertSpeculationRules(tree: Root, file: string, base: string): void {
  assert.deepEqual(speculationRules(tree), [SPECULATION_RULES], file);
  const prefetched = (target: string) => {
    const href = new URL(target, SITE).href;
    return (
      new URLPattern(PREFETCH_INCLUDE, base).test(href) &&
      !PREFETCH_EXCLUDE.some((pattern) => new URLPattern(pattern, base).test(href))
    );
  };
  for (const target of PREFETCHED) assert.equal(prefetched(target), true, `${file}: ${target}`);
  for (const target of NOT_PREFETCHED) assert.equal(prefetched(target), false, `${file}: ${target}`);
}

export function speculationRules(tree: Root): unknown[] {
  return selectAll('script[type="speculationrules"]', tree).map((s): unknown => JSON.parse(toString(s)));
}

export function assertIconLinks(tree: Root, file: string): void {
  assert.deepEqual(
    selectAll('link[rel="icon"], link[rel="apple-touch-icon"]', tree).map((l) => [
      attr(l, "rel"),
      attr(l, "type"),
      attr(l, "sizes"),
      attr(l, "href"),
    ]),
    [
      ["icon", undefined, "16x16 32x32 48x48", "/favicon.ico"],
      ["icon", "image/png", "192x192", "/icon-192.png"],
      ["apple-touch-icon", undefined, undefined, "/apple-touch-icon.png"],
    ],
    file,
  );
}

export function assertHeadMetadata(tree: Root, expected: ExpectedHead): void {
  const { dir, file, locale, article } = expected;
  const url = new URL(urlPathForHtml(file), SITE).href;
  assert.equal(meta(tree, "viewport"), "width=device-width, initial-scale=1", file);
  assert.equal(meta(tree, "color-scheme"), "light dark", file);
  assert.ok(select('meta[charset="utf-8"]', tree), file);
  assertIconLinks(tree, file);
  assertSpeculationRules(tree, file, url);
  assert.equal(attr(select("html", tree), "lang"), locale, file);
  assert.equal(toString(select("title", tree) ?? tree), expected.title, file);
  const description = meta(tree, "description") ?? "";
  assert.ok(description.trim().length > 0, file);
  assert.deepEqual(
    selectAll('link[rel="canonical"]', tree).map((l) => attr(l, "href")),
    [url],
    file,
  );
  assert.equal(meta(tree, "og:url"), url, file);
  assert.equal(meta(tree, "og:type"), article ? "article" : "website", file);
  assert.equal(meta(tree, "og:site_name"), "shuymn.me", file);
  assert.equal(meta(tree, "og:locale"), ogLocales[locale], file);
  assert.equal(meta(tree, "og:title"), expected.ogTitle, file);
  assert.equal(meta(tree, "og:description"), description, file);
  assert.equal(meta(tree, "og:image:width"), "1200", file);
  assert.equal(meta(tree, "og:image:height"), "630", file);
  assert.ok((meta(tree, "og:image:alt") ?? "").length > 0, file);
  const image = meta(tree, "og:image") ?? "";
  assert.match(
    image,
    article
      ? new RegExp(`^${SITE}/og/${locale}/${article.slug}-[0-9a-f]{8}\\.png$`)
      : new RegExp(`^${SITE}/og/default-[0-9a-f]{8}\\.png$`),
    file,
  );
  const png = join(dir, new URL(image).pathname);
  assert.ok(existsSync(png), image);
  assert.deepEqual(pngSize(readFileSync(png)), { width: 1200, height: 630 });
  assert.equal(meta(tree, "twitter:card"), "summary_large_image", file);
  assert.equal(meta(tree, "twitter:title"), expected.ogTitle, file);
  assert.equal(meta(tree, "twitter:description"), description, file);
  assert.equal(meta(tree, "twitter:image"), image, file);
  assert.equal(meta(tree, "twitter:creator"), "@shuymn", file);
  assert.equal(
    attr(select('link[rel="alternate"][type="application/rss+xml"]', tree), "href"),
    locale === "en" ? "/en/rss.xml" : "/rss.xml",
    file,
  );
  const published = article ? `${article.slug.slice(0, 10)}T00:00:00+09:00` : undefined;
  assert.equal(meta(tree, "article:published_time"), published, file);
  const jsonLd = selectAll('script[type="application/ld+json"]', tree).map((s) => JSON.parse(toString(s)));
  const identities = ["https://github.com/shuymn", "https://den.shuymn.me/@shuymn", "https://x.com/shuymn"];
  assert.deepEqual(
    jsonLd.map((value: { "@type": string }) => value["@type"]),
    expected.jsonLdTypes,
    file,
  );
  if (article) {
    const [posting] = jsonLd;
    assert.equal(posting.headline, expected.ogTitle, file);
    assert.equal(posting.url, url, file);
    assert.equal(posting.mainEntityOfPage["@id"], url, file);
    assert.equal(posting.datePublished, published, file);
    assert.equal(posting.image, image, file);
    assert.equal(posting.inLanguage, locale, file);
    assert.equal(posting.description, description, file);
    assert.equal(posting.author.name, "Shu YAMANI", file);
    assert.deepEqual(posting.author.sameAs, identities, file);
  } else if (expected.jsonLdTypes.includes("Person")) {
    assert.equal(jsonLd[0].name, "Shu YAMANI", file);
    assert.deepEqual(jsonLd[0].sameAs, identities, file);
  }
}

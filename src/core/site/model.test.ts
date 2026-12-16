import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { post } from "../content/test-helpers.ts";
import { ogAssets } from "../og/test-assets.ts";
import { copy } from "./copy.ts";
import { renderSiteFiles } from "./files.ts";
import { HOME_LATEST_COUNT, buildSiteModel, type OgCache } from "./model.ts";
import { postsPath } from "./routes.ts";

const empty = { posts: [] };
const brokenAssets = { ...ogAssets, fonts: { ...ogAssets.fonts, title: new Uint8Array([0]) } };

describe("dev OGP cache", () => {
  it("evicts a rejected render so the same cache recovers once the asset is fixed", async () => {
    const ogCache: OgCache = new Map();
    await assert.rejects(buildSiteModel(empty, { ogAssets: brokenAssets, ogCache }));
    assert.equal(ogCache.size, 0);
    const model = await buildSiteModel(empty, { ogAssets, ogCache });
    assert.equal(model.defaultOg.png.length > 0, true);
    assert.equal(ogCache.size, 1);
  });

  it("keys cached cards by asset bytes so a changed font or avatar renders again", async () => {
    const ogCache: OgCache = new Map();
    const first = await buildSiteModel(empty, { ogAssets, ogCache });
    const again = await buildSiteModel(empty, { ogAssets, ogCache });
    assert.equal(again.defaultOg, first.defaultOg);
    const copiedAvatar = { ...ogAssets, avatarPng: ogAssets.avatarPng.slice() };
    const sameBytes = await buildSiteModel(empty, { ogAssets: copiedAvatar, ogCache });
    assert.equal(sameBytes.defaultOg, first.defaultOg);
    const swappedFont = { ...ogAssets, fonts: { ...ogAssets.fonts, date: ogAssets.fonts.brand } };
    const changed = await buildSiteModel(empty, { ogAssets: swappedFont, ogCache });
    assert.notEqual(changed.defaultOg, first.defaultOg);
    assert.equal(ogCache.size, 2);
  });
});

const feedLinks = (xml: unknown) => [...String(xml).matchAll(/<link>(.*?)<\/link>/g)].map((m) => m[1]).slice(1);

describe("CLAIM-32 / CLAIM-13 / CLAIM-15 single Posts collection", () => {
  const jaSlugs = [
    "2024-01-07-g",
    "2024-01-06-f",
    "2024-01-05-e",
    "2023-12-31-d",
    "2023-12-30-c",
    "2023-12-29-b",
    "2023-12-29-a",
  ];
  const enSlugs = ["2024-02-02-y", "2024-02-01-x"];
  const snapshot = {
    posts: [
      ...jaSlugs.toReversed().map((slug) => post({ slug })),
      ...enSlugs.map((slug) => post({ slug, locale: "en" })),
    ],
  };
  const modelPromise = buildSiteModel(snapshot, { ogAssets });

  it("maps each locale to one list path", () => {
    assert.equal(postsPath("ja"), "/posts");
    assert.equal(postsPath("en"), "/en");
  });

  it("shows the latest five JA posts on Home and every post on /posts and /en", async () => {
    const model = await modelPromise;
    const home = model.pages.find((page) => page.kind === "home");
    assert.ok(home?.kind === "home");
    assert.deepEqual(
      home.latestPosts.map((view) => view.post.slug),
      jaSlugs.slice(0, HOME_LATEST_COUNT),
    );
    const lists = model.pages.filter((page) => page.kind === "list");
    assert.deepEqual(
      lists.map((page) => [page.path, page.locale, page.heading, page.count]),
      [
        ["/posts", "ja", "Posts", jaSlugs.length],
        ["/en", "en", "Posts", enSlugs.length],
      ],
    );
    const [ja, en] = lists;
    assert.deepEqual(
      ja?.groups.map((group) => [group.year, group.posts.map((view) => view.post.slug)]),
      [
        ["2024", jaSlugs.slice(0, 3)],
        ["2023", jaSlugs.slice(3)],
      ],
    );
    assert.deepEqual(
      en?.groups.flatMap((group) => group.posts.map((view) => view.post.slug)),
      enSlugs,
    );
    assert.equal(ja?.head.kind === "public" ? ja.head.description : undefined, copy.ja.postsDescription);
  });

  it("feeds and indexes every post in its locale", async () => {
    const files = renderSiteFiles(await modelPromise);
    assert.deepEqual(
      feedLinks(files.get("rss.xml")),
      jaSlugs.map((slug) => `https://shuymn.me/posts/${slug}`),
    );
    assert.deepEqual(
      feedLinks(files.get("en/rss.xml")),
      enSlugs.map((slug) => `https://shuymn.me/en/posts/${slug}`),
    );
    const llms = String(files.get("llms.txt"));
    const headings = [...llms.matchAll(/^## (.*)$/gm)].map((m) => m[1]);
    assert.deepEqual(headings, ["Posts", "English"]);
    const urls = [...llms.matchAll(/\]\((https:\/\/[^)]+)\)/g)].map((m) => m[1]);
    assert.deepEqual(urls, [
      ...jaSlugs.map((slug) => `https://shuymn.me/posts/${slug}.md`),
      ...enSlugs.map((slug) => `https://shuymn.me/en/posts/${slug}.md`),
    ]);
  });
});

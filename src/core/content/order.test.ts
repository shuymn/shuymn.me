import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { neighbors, postsFor, sortPosts } from "./order.ts";
import { post } from "./test-helpers.ts";
import type { ContentSnapshot } from "./types.ts";

const snapshot: ContentSnapshot = {
  posts: [
    post({ slug: "2021-01-06-happy-new-year" }),
    post({ slug: "2021-01-06-toy-problem" }),
    post({ slug: "2021-01-06-the-journey-of-elaina" }),
    post({ slug: "2022-02-03-journal" }),
    post({ slug: "2022-02-03-organize-mobile-lines" }),
    post({ slug: "2021-02-18-two" }),
    post({ slug: "2020-12-22-renewal" }),
    post({ slug: "2021-02-18-two", locale: "en" }),
    post({ slug: "2021-03-01-english-only", locale: "en" }),
  ],
};

function find(slug: string, locale = "ja") {
  const found = snapshot.posts.find((p) => p.slug === slug && p.locale === locale);
  assert.ok(found);
  return found;
}

const slugs = (posts: readonly { slug: string }[]) => posts.map((p) => p.slug);

const jaOrder = [
  "2022-02-03-organize-mobile-lines",
  "2022-02-03-journal",
  "2021-02-18-two",
  "2021-01-06-toy-problem",
  "2021-01-06-the-journey-of-elaina",
  "2021-01-06-happy-new-year",
  "2020-12-22-renewal",
];

describe("CLAIM-04 ordering and neighbors", () => {
  it("sorts by publishedOn descending then slug descending", () => {
    assert.deepEqual(slugs(sortPosts(snapshot.posts.filter((p) => p.locale === "ja"))), jaOrder);
  });

  it("lists every post of a locale in one order", () => {
    assert.deepEqual(slugs(postsFor(snapshot, "ja")), jaOrder);
    assert.deepEqual(slugs(postsFor(snapshot, "en")), ["2021-03-01-english-only", "2021-02-18-two"]);
  });

  it("links neighbors across every post of the locale, including same-day posts", () => {
    for (const [index, slug] of jaOrder.entries()) {
      const { previous, next } = neighbors(snapshot, find(slug));
      assert.equal(previous?.slug, jaOrder[index + 1], `${slug} previous`);
      assert.equal(next?.slug, index > 0 ? jaOrder[index - 1] : undefined, `${slug} next`);
    }
  });

  it("stays inside the locale", () => {
    const en = neighbors(snapshot, find("2021-02-18-two", "en"));
    assert.equal(en.previous, undefined);
    assert.equal(en.next?.slug, "2021-03-01-english-only");
    assert.equal(en.next?.locale, "en");
  });
});

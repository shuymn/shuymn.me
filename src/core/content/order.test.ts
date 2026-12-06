import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { neighbors, postsFor, sortPosts } from "./order.ts";
import { post } from "./test-helpers.ts";
import type { ContentSnapshot } from "./types.ts";

const snapshot: ContentSnapshot = {
  posts: [
    post({ slug: "2021-01-06-happy-new-year", section: "archive" }),
    post({ slug: "2021-01-06-toy-problem" }),
    post({ slug: "2021-01-06-the-journey-of-elaina", section: "archive" }),
    post({ slug: "2022-02-03-journal", section: "archive" }),
    post({ slug: "2022-02-03-organize-mobile-lines", section: "archive" }),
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

describe("CLAIM-04 ordering and neighbors", () => {
  it("sorts by publishedOn descending then slug descending", () => {
    assert.deepEqual(slugs(sortPosts(snapshot.posts.filter((p) => p.locale === "ja"))), [
      "2022-02-03-organize-mobile-lines",
      "2022-02-03-journal",
      "2021-02-18-two",
      "2021-01-06-toy-problem",
      "2021-01-06-the-journey-of-elaina",
      "2021-01-06-happy-new-year",
      "2020-12-22-renewal",
    ]);
  });

  it("filters by locale and section", () => {
    assert.deepEqual(slugs(postsFor(snapshot, "ja", "archive")), [
      "2022-02-03-organize-mobile-lines",
      "2022-02-03-journal",
      "2021-01-06-the-journey-of-elaina",
      "2021-01-06-happy-new-year",
    ]);
    assert.deepEqual(slugs(postsFor(snapshot, "en", "writing")), ["2021-03-01-english-only", "2021-02-18-two"]);
  });

  it("links same-day archive neighbors in both directions", () => {
    const elaina = neighbors(snapshot, find("2021-01-06-the-journey-of-elaina"));
    assert.equal(elaina.previous?.slug, "2021-01-06-happy-new-year");
    assert.equal(elaina.next?.slug, "2022-02-03-journal");
    const journal = neighbors(snapshot, find("2022-02-03-journal"));
    assert.equal(journal.previous?.slug, "2021-01-06-the-journey-of-elaina");
    assert.equal(journal.next?.slug, "2022-02-03-organize-mobile-lines");
  });

  it("stays inside the section at the endpoints", () => {
    const toy = neighbors(snapshot, find("2021-01-06-toy-problem"));
    assert.equal(toy.previous?.slug, "2020-12-22-renewal");
    assert.equal(toy.next?.slug, "2021-02-18-two");
    assert.equal(neighbors(snapshot, find("2020-12-22-renewal")).previous, undefined);
    assert.equal(neighbors(snapshot, find("2021-02-18-two")).next, undefined);
    assert.equal(neighbors(snapshot, find("2022-02-03-organize-mobile-lines")).next, undefined);
    assert.equal(neighbors(snapshot, find("2021-01-06-happy-new-year")).previous, undefined);
  });

  it("stays inside the locale", () => {
    const en = neighbors(snapshot, find("2021-02-18-two", "en"));
    assert.equal(en.previous, undefined);
    assert.equal(en.next?.slug, "2021-03-01-english-only");
    assert.equal(en.next?.locale, "en");
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { post } from "./test-helpers.ts";
import { translationOf } from "./translations.ts";

describe("translation pairs", () => {
  const ja = post({ slug: "2024-01-02-pair" });
  const en = post({ slug: "2024-01-02-pair", locale: "en" });
  const lone = post({ slug: "2024-01-03-lone", locale: "en" });
  const snapshot = { posts: [ja, en, lone, post({ slug: "2024-01-04-ja-only" })] };

  it("pairs posts that share a slug across locales", () => {
    assert.equal(translationOf(snapshot, ja), en);
    assert.equal(translationOf(snapshot, en), ja);
  });

  it("allows standalone EN and JA posts without a pair", () => {
    assert.equal(translationOf(snapshot, lone), undefined);
    assert.equal(translationOf(snapshot, snapshot.posts[3] ?? ja), undefined);
  });
});

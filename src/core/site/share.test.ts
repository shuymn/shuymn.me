import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shareLinks } from "./share.ts";

const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
const graphemes = (text: string) => [...segmenter.segment(text)].length;
const JA_URL = "https://shuymn.me/posts/2024-01-02-share";
const EN_URL = "https://shuymn.me/en/posts/2024-01-02-share";

describe("CLAIM-39 share text and intent URLs", () => {
  it("encodes each value with encodeURIComponent for X, Bluesky, and Mastodon-family", () => {
    const title = "A & B? #1 100% 日本語";
    const share = shareLinks(title, JA_URL);
    assert.equal(share.url, JA_URL);
    assert.equal(
      share.x,
      "https://x.com/intent/tweet?text=A%20%26%20B%3F%20%231%20100%25%20%E6%97%A5%E6%9C%AC%E8%AA%9E&url=https%3A%2F%2Fshuymn.me%2Fposts%2F2024-01-02-share",
    );
    const encodedText =
      "A%20%26%20B%3F%20%231%20100%25%20%E6%97%A5%E6%9C%AC%E8%AA%9E%0Ahttps%3A%2F%2Fshuymn.me%2Fposts%2F2024-01-02-share";
    assert.equal(share.bluesky, `https://bsky.app/intent/compose?text=${encodedText}`);
    assert.equal(share.fediversePath, `/share?text=${encodedText}`);
  });

  it("uses the EN canonical URL unchanged", () => {
    const share = shareLinks("An English post", EN_URL);
    assert.equal(share.url, EN_URL);
    assert.match(share.x, /&url=https%3A%2F%2Fshuymn\.me%2Fen%2Fposts%2F2024-01-02-share$/);
    assert.ok(share.fediversePath.endsWith("%0Ahttps%3A%2F%2Fshuymn.me%2Fen%2Fposts%2F2024-01-02-share"));
  });

  it("gives Bluesky the full title and URL verbatim, even past 300 graphemes with a long slug", () => {
    const url = `https://shuymn.me/en/posts/2024-01-03-${"a".repeat(264)}`;
    for (const title of ["Hello", "An unusually long English title that keeps going ".repeat(4).trim()]) {
      const text = `${title}\n${url}`;
      const share = shareLinks(title, url);
      assert.equal(share.bluesky, `https://bsky.app/intent/compose?text=${encodeURIComponent(text)}`);
      assert.equal(share.fediversePath, `/share?text=${encodeURIComponent(text)}`);
      assert.ok(graphemes(text) > 300);
    }
  });
});

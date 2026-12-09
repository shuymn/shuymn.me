import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BLUESKY_MAX_GRAPHEMES, shareLinks } from "./share.ts";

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

  it("keeps a Bluesky draft of exactly 300 graphemes intact", () => {
    const title = "あ".repeat(BLUESKY_MAX_GRAPHEMES - 1 - graphemes(JA_URL));
    const share = shareLinks(title, JA_URL);
    assert.equal(graphemes(`${title}\n${JA_URL}`), 300);
    assert.equal(share.bluesky, `https://bsky.app/intent/compose?text=${encodeURIComponent(`${title}\n${JA_URL}`)}`);
  });

  it("truncates the title with an ellipsis at 301 graphemes and never the URL or other targets", () => {
    const title = "あ".repeat(BLUESKY_MAX_GRAPHEMES - graphemes(JA_URL));
    const share = shareLinks(title, JA_URL);
    const text = decodeURIComponent(share.bluesky.slice("https://bsky.app/intent/compose?text=".length));
    assert.equal(graphemes(text), 300);
    assert.ok(text.endsWith(`…\n${JA_URL}`), text);
    assert.equal(share.fediversePath, `/share?text=${encodeURIComponent(`${title}\n${JA_URL}`)}`);
    assert.ok(share.x.includes(encodeURIComponent(title)));
  });

  it("counts grapheme clusters, not code units, for ZWJ emoji at the boundary", () => {
    const title = "👩‍💻".repeat(BLUESKY_MAX_GRAPHEMES - 1 - graphemes(JA_URL));
    const share = shareLinks(title, JA_URL);
    assert.equal(decodeURIComponent(share.bluesky.split("?text=")[1] ?? ""), `${title}\n${JA_URL}`);
  });

  it("fits a long English title with a very long slug within 300 graphemes", () => {
    const url = `https://shuymn.me/en/posts/2024-01-02-${"long-slug-".repeat(12)}end`;
    const title = "An unusually long English title that keeps going ".repeat(4).trim();
    const share = shareLinks(title, url);
    const text = decodeURIComponent(share.bluesky.split("?text=")[1] ?? "");
    assert.ok(graphemes(`${title}\n${url}`) > 300);
    assert.equal(graphemes(text), 300);
    assert.ok(text.endsWith(`…\n${url}`));
  });
});

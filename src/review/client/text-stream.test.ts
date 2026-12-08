import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  captureAnchorFromOffsets,
  createTextStream,
  hasLoneSurrogate,
  mapOffsetsToSegments,
  resolveAnchorOffset,
} from "./text-stream.ts";

describe("CLAIM-R05 pure text-stream & TextQuoteSelector engine", () => {
  it("slices surrogate-pair-safe prefix and suffix without lone surrogates", () => {
    const emojiLead = "🚀".repeat(20); // 40 UTF-16 code units
    const emojiTail = "𠮷".repeat(20); // 40 UTF-16 code units
    const stream = createTextStream([
      { node: "n1", text: emojiLead },
      { node: "n2", text: "TARGET" },
      { node: "n3", text: emojiTail },
    ]);

    const startOffset = emojiLead.length;
    const endOffset = startOffset + "TARGET".length;
    // Odd contextLength (15) lands in the middle of a surrogate pair if not guarded!
    const captured = captureAnchorFromOffsets(stream, startOffset, endOffset, 15);
    assert.ok(captured);
    assert.equal(captured.quote.exact, "TARGET");
    assert.equal(hasLoneSurrogate(captured.quote.prefix), false);
    assert.equal(hasLoneSurrogate(captured.quote.suffix), false);
    assert.ok(captured.quote.prefix.length <= 15);
    assert.ok(captured.quote.suffix.length <= 15);
    assert.ok(captured.quote.prefix.endsWith("🚀"));
    assert.ok(captured.quote.suffix.startsWith("𠮷"));
  });

  it("restores exact UTF-16 offsets on matching textHash even for identical repeated passages", () => {
    const identical = "同じ段落のテキストがここにあります。";
    const full = `共通前文 ${identical} 共通後文\n\n共通前文 ${identical} 共通後文`;
    const stream = createTextStream([{ node: "body", text: full }]);

    const secondStart = full.lastIndexOf(identical);
    const secondEnd = secondStart + identical.length;
    const captured = captureAnchorFromOffsets(stream, secondStart, secondEnd, 4);
    assert.ok(captured);
    assert.equal(captured.quoteAmbiguous, true);

    const restored = resolveAnchorOffset(stream, captured);
    assert.deepEqual(restored, { startOffset: secondStart, endOffset: secondEnd });
  });

  it("refuses to re-anchor an ambiguous quote when textHash changes (Amendment 5)", () => {
    const repeated = "Duplicate block.";
    const original = createTextStream([{ node: "a", text: `Start ${repeated} Middle ${repeated} End` }]);
    const firstStart = original.text.indexOf(repeated);
    const captured = captureAnchorFromOffsets(original, firstStart, firstStart + repeated.length, 0);
    assert.ok(captured);
    assert.equal(captured.quoteAmbiguous, true);

    // Suppose the first duplicate was deleted so only the second remains:
    const edited = createTextStream([{ node: "a", text: `Start Middle ${repeated} End` }]);
    assert.notEqual(edited.textHash, original.textHash);
    // Must stay unanchored rather than jumping to the surviving second duplicate!
    assert.equal(resolveAnchorOffset(edited, captured), null);
  });

  it("falls back to TextQuoteSelector on changed textHash only when uniquely matched", () => {
    const original = createTextStream([
      { node: "p1", text: "Intro paragraph. " },
      { node: "p2", text: "Unique key sentence to review." },
      { node: "p3", text: " Closing remarks." },
    ]);
    const start = original.text.indexOf("Unique key sentence");
    const end = start + "Unique key sentence".length;
    const captured = captureAnchorFromOffsets(original, start, end, 12);
    assert.ok(captured);
    assert.equal(captured.quoteAmbiguous, false);

    // Edit earlier in the document shifts offsets and changes textHash
    const shifted = createTextStream([
      { node: "p0", text: "Added preface! " },
      { node: "p1", text: "Intro paragraph. " },
      { node: "p2", text: "Unique key sentence to review." },
      { node: "p3", text: " Closing remarks." },
    ]);
    assert.notEqual(shifted.textHash, original.textHash);
    const restored = resolveAnchorOffset(shifted, captured);
    assert.ok(restored);
    assert.equal(shifted.text.slice(restored.startOffset, restored.endOffset), "Unique key sentence");

    // If edited document now duplicates the exact same context + quote, returns null (ambiguous)
    const duplicated = createTextStream([
      {
        node: "all",
        text: "Intro paragraph. Unique key sentence to review. Closing remarks. Intro paragraph. Unique key sentence to review. Closing remarks.",
      },
    ]);
    assert.equal(resolveAnchorOffset(duplicated, captured), null);
  });

  it("maps cross-segment offsets accurately to per-node slices", () => {
    const stream = createTextStream([
      { node: "t1", text: "Hello " },
      { node: "t2", text: "bold" },
      { node: "t3", text: " world!" },
    ]);
    const slices = mapOffsetsToSegments(stream, { startOffset: 3, endOffset: 13 });
    assert.deepEqual(slices, [
      { node: "t1", start: 3, end: 6 },
      { node: "t2", start: 0, end: 4 },
      { node: "t3", start: 0, end: 3 },
    ]);
  });

  it("rejects whitespace-only, invalid, or lone-surrogate-splitting offset selections", () => {
    const stream = createTextStream([{ node: "t1", text: "Hello 🚀 world" }]);
    assert.equal(captureAnchorFromOffsets(stream, 5, 6), null);
    assert.equal(captureAnchorFromOffsets(stream, 5, 5), null);
    assert.equal(captureAnchorFromOffsets(stream, -1, 3), null);
    assert.equal(captureAnchorFromOffsets(stream, 0, 999), null);
    // "🚀" occupies UTF-16 indices 6 and 7; splitting it on either boundary must be rejected
    assert.equal(captureAnchorFromOffsets(stream, 7, 13), null);
    assert.equal(captureAnchorFromOffsets(stream, 0, 7), null);
    // Selecting full surrogate pair succeeds without lone surrogates
    const valid = captureAnchorFromOffsets(stream, 6, 8);
    assert.ok(valid);
    assert.equal(valid.quote.exact, "🚀");
    assert.equal(hasLoneSurrogate(valid.quote.exact), false);
  });
});

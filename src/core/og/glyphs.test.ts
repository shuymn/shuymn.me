import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderOgCard } from "./card.ts";
import { parseFont } from "./font.ts";
import { assertGlyphs, MissingGlyphError } from "./glyphs.ts";
import { ogAssets } from "./test-assets.ts";

const noto = parseFont(ogAssets.fonts.title);
const mono = parseFont(ogAssets.fonts.date);

describe("CLAIM-22 glyph coverage", () => {
  it("reads the cmap of the committed subsets", () => {
    for (const char of ["あ", "漢", "「", "＝", "A", "é", "…", "ー"]) {
      assert.equal(noto.hasGlyph(char.codePointAt(0) ?? 0), true, char);
    }
    for (const char of ["0", "9", ".", "s", "é"]) assert.equal(mono.hasGlyph(char.codePointAt(0) ?? 0), true, char);
    assert.equal(noto.hasGlyph(0x20bb7), false);
    assert.equal(noto.hasGlyph(0x1f600), false);
    assert.equal(mono.hasGlyph("あ".codePointAt(0) ?? 0), false);
  });

  it("fails with the source path and every missing code point", () => {
    assert.throws(
      () =>
        assertGlyphs([{ text: "𠮷野家 😀 ok", face: noto, faceName: "Noto Sans JP Bold" }], "posts/2024-01-02-x.md"),
      (error: unknown) => {
        assert.ok(error instanceof MissingGlyphError);
        assert.match(error.message, /posts\/2024-01-02-x\.md/);
        assert.match(error.message, /U\+20BB7/);
        assert.match(error.message, /U\+1F600/);
        assert.match(error.message, /Noto Sans JP Bold/);
        return true;
      },
    );
  });

  it("ignores whitespace and accepts covered text", () => {
    assert.doesNotThrow(() => assertGlyphs([{ text: "自律 AI\tペルソナ\n", face: noto, faceName: "Noto" }], "x"));
  });

  it("rejects a card whose title has a glyph outside the subset", async () => {
    await assert.rejects(
      renderOgCard(
        {
          kind: "post",
          locale: "ja",
          slug: "2024-01-02-x",
          title: "𠮷",
          date: "2024.01.02",
          sourcePath: "posts/2024-01-02-x.md",
        },
        ogAssets,
      ),
      /posts\/2024-01-02-x\.md.*U\+20BB7/s,
    );
  });
});

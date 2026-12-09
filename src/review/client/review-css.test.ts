import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { contrastRatio } from "../../design/contrast.ts";
import { colors } from "../../design/tokens.ts";

const cssPath = fileURLToPath(new URL("./review.css", import.meta.url));

function parseHex(hex: string): [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function mixHex(a: string, b: string, weightA: number): string {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  const channel = (x: number, y: number) =>
    Math.round(x * weightA + y * (1 - weightA))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(ar, br)}${channel(ag, bg)}${channel(ab, bb)}`;
}

describe("review.css design token compliance", () => {
  const css = readFileSync(cssPath, "utf8");

  it("contains zero raw hex, rgb, rgba, hsl, or hsla color literals", () => {
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, "raw hex color found in review.css");
    assert.doesNotMatch(css, /\b(?:rgb|rgba|hsl|hsla)\s*\(/i, "raw rgb/hsl color found in review.css");
  });

  it("contains zero box-shadow declarations and zero 999px pill radii", () => {
    assert.doesNotMatch(css, /\bbox-shadow\s*:/i, "box-shadow found in review.css");
    assert.doesNotMatch(css, /\b999px\b/, "pill 999px border-radius found in review.css");
  });

  it("uses semantic design tokens for highlights and meets WCAG >= 4.5:1 contrast in light and dark modes", () => {
    assert.match(css, /::highlight\(shuymn-review-comment\)/);
    assert.match(css, /::highlight\(shuymn-review-active\)/);
    assert.match(css, /background-color:\s*color-mix\(in srgb,\s*var\(--accent\)\s+16%,\s*var\(--bg-page\)\)/);
    assert.match(css, /background-color:\s*color-mix\(in srgb,\s*var\(--accent\)\s+28%,\s*var\(--bg-page\)\)/);

    for (const mode of ["light", "dark"] as const) {
      const savedBg = mixHex(colors.accent[mode], colors["bg-page"][mode], 0.16);
      const activeBg = mixHex(colors.accent[mode], colors["bg-page"][mode], 0.28);
      const fg = colors["text-primary"][mode];
      assert.ok(contrastRatio(fg, savedBg) >= 4.5, `${mode} saved highlight contrast ${contrastRatio(fg, savedBg)}`);
      assert.ok(contrastRatio(fg, activeBg) >= 4.5, `${mode} active highlight contrast ${contrastRatio(fg, activeBg)}`);
    }
  });
});

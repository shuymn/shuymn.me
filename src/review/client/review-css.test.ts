import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { contrastRatio } from "../../design/contrast.ts";
import { colors } from "../../design/tokens.ts";

const cssPath = fileURLToPath(new URL("./review.css", import.meta.url));

type Mode = "light" | "dark";

const colorTable = new Map<string, { readonly light: string; readonly dark: string }>(Object.entries(colors));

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

function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function stripCssComments(css: string): string {
  return css.replaceAll(/\/\*[\s\S]*?\*\//g, "");
}

function extractRuleBlock(css: string, selector: string): string {
  const pattern = new RegExp(`(?:^|\\n)\\s*${escapeRegExp(selector)}\\s*\\{([^}]*)\\}`, "gm");
  const blocks: string[] = [];
  for (const match of stripCssComments(css).matchAll(pattern)) {
    if (match[1]) blocks.push(match[1]);
  }
  assert.ok(blocks.length > 0, `missing CSS rule block for ${selector}`);
  return blocks.join("\n");
}

function extractDeclarations(block: string, property: string): string[] {
  const pattern = new RegExp(`(?:^|;|\\n)\\s*${escapeRegExp(property)}\\s*:\\s*([^;]+);`, "g");
  const values: string[] = [];
  for (const match of block.matchAll(pattern)) {
    if (match[1]) values.push(match[1].trim());
  }
  return values;
}

function resolveColorToken(name: string, mode: Mode): string {
  const entry = colorTable.get(name);
  if (!entry) {
    throw new assert.AssertionError({ message: `unknown color token --${name}` });
  }
  return entry[mode];
}

function resolveCssColor(expr: string, mode: Mode): string {
  const direct = expr.match(/^var\(--([a-z0-9-]+)\)$/);
  if (direct?.[1]) {
    return resolveColorToken(direct[1], mode);
  }
  const mixed = expr.match(
    /^color-mix\(\s*in\s+srgb\s*,\s*var\(--([a-z0-9-]+)\)\s+(\d+(?:\.\d+)?)%\s*,\s*var\(--([a-z0-9-]+)\)\s*\)$/,
  );
  if (mixed?.[1] && mixed[2] && mixed[3]) {
    const weight = Number.parseFloat(mixed[2]) / 100;
    return mixHex(resolveColorToken(mixed[1], mode), resolveColorToken(mixed[3], mode), weight);
  }
  throw new assert.AssertionError({ message: `unsupported CSS color expression: ${expr}` });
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

  it("resolves declared highlight foreground and background colors and meets WCAG >= 4.5:1 contrast", () => {
    for (const selector of ["::highlight(shuymn-review-comment)", "::highlight(shuymn-review-active)"]) {
      const block = extractRuleBlock(css, selector);
      const fgDecls = extractDeclarations(block, "color");
      const bgDecls = extractDeclarations(block, "background-color");
      assert.ok(fgDecls.length > 0, `${selector} must declare color`);
      assert.ok(bgDecls.length > 0, `${selector} must declare background-color`);
      const fgExpr = fgDecls.at(-1)!;

      for (const mode of ["light", "dark"] as const) {
        const fg = resolveCssColor(fgExpr, mode);
        for (const bgExpr of bgDecls) {
          const bg = resolveCssColor(bgExpr, mode);
          const ratio = contrastRatio(fg, bg);
          assert.ok(
            ratio >= 4.5,
            `${selector} (${mode}) ${fgExpr} on ${bgExpr} contrast ${ratio.toFixed(2)}:1 < 4.5:1`,
          );
        }
      }
    }
  });

  it("meets WCAG 1.4.11 >= 3:1 non-text contrast for .rv-textarea boundary in light and dark modes", () => {
    const block = extractRuleBlock(css, ".rv-textarea");
    const borderDecls: string[] = [];
    for (const match of block.matchAll(/(?:^|;|\n)\s*(?:border|border-color)\s*:\s*([^;]+);/g)) {
      if (match[1]) borderDecls.push(match[1].trim());
    }
    assert.ok(borderDecls.length > 0, ".rv-textarea must declare border or border-color");
    const borderToken = borderDecls.at(-1)!.match(/var\(--[a-z0-9-]+\)/)?.[0];
    assert.ok(borderToken, ".rv-textarea border must reference a color token");

    for (const mode of ["light", "dark"] as const) {
      const borderColor = resolveCssColor(borderToken, mode);
      for (const surface of ["bg-page", "bg-subtle"] as const) {
        const ratio = contrastRatio(borderColor, colors[surface][mode]);
        assert.ok(
          ratio >= 3,
          `.rv-textarea border ${borderToken} on --${surface} (${mode}) contrast ${ratio.toFixed(2)}:1 < 3:1`,
        );
      }
    }
  });
});

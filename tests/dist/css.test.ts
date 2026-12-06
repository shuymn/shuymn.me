import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { selectAll } from "hast-util-select";
import { colors } from "../../src/design/tokens.ts";
import { attr, distDir, htmlFiles, parseHtml } from "./helpers.ts";

const stylesheets = new Set(
  htmlFiles().flatMap((file) => selectAll('link[rel="stylesheet"]', parseHtml(file)).map((l) => attr(l, "href") ?? "")),
);
const [href] = stylesheets;
const css = readFileSync(join(distDir, href ?? ""), "utf8");

function block(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blocks = [...css.matchAll(new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^{}]*)\\}`, "g"))];
  return blocks.map((m) => m[1] ?? "").join(";");
}

describe("CLAIM-26 emitted CSS", () => {
  it("links one hashed stylesheet from every page", () => {
    assert.equal(stylesheets.size, 1);
    assert.match(href ?? "", /^\/assets\/site-[\w-]+\.css$/);
  });

  it("declares color-scheme: light dark on :root and pins it per data-theme", () => {
    assert.match(block(":root"), /color-scheme:\s*light dark/);
    assert.match(
      `${block(':root[data-theme="light"]')};${block(":root[data-theme=light]")}`,
      /color-scheme:\s*light\b/,
    );
    assert.match(`${block(':root[data-theme="dark"]')};${block(":root[data-theme=dark]")}`, /color-scheme:\s*dark\b/);
  });

  it("resolves every semantic color token with light-dark() over distinct light and dark values", () => {
    for (const [name, pair] of Object.entries(colors)) {
      assert.match(
        css,
        new RegExp(`--${name}:\\s*light-dark\\(var\\(--${name}-light\\),\\s*var\\(--${name}-dark\\)\\)`),
        name,
      );
      assert.match(css, new RegExp(`--${name}-light:\\s*${pair.light}`, "i"), `${name} light`);
      assert.match(css, new RegExp(`--${name}-dark:\\s*${pair.dark}`, "i"), `${name} dark`);
      assert.notEqual(pair.light.toLowerCase(), pair.dark.toLowerCase(), name);
    }
  });

  it("uses the semantic tokens for page colors and Shiki variables for code", () => {
    assert.match(css, /background:\s*var\(--bg-page\)/);
    assert.match(css, /color:\s*var\(--text-primary\)/);
    assert.match(css, /color:\s*light-dark\(var\(--shiki-light\),\s*var\(--shiki-dark\)\)/);
  });

  it("keeps light-dark() unlowered so the cascade follows color-scheme", () => {
    assert.equal(css.includes("--lightningcss-light"), false);
  });

  it("registers no <color> @property for theme tokens", () => {
    assert.equal(/@property[^{]*\{[^}]*syntax:\s*["']<color>["']/.test(css), false);
  });

  it("satisfies the visual contract rules", () => {
    assert.match(css, /:focus-visible\s*\{[^}]*outline:[^}]*var\(--focus-ring\)[^}]*outline-offset/);
    assert.match(css, /overflow-x:\s*auto/);
    assert.match(css, /text-wrap:\s*balance/);
    assert.match(css, /text-wrap:\s*pretty/);
    assert.match(css, /min-inline-size:\s*1\.5rem/);
    assert.match(css, /min-block-size:\s*1\.5rem/);
    for (const selector of [".header-inner", ".footer-inner", ".code-header"]) {
      assert.equal(/(?:^|;)\s*(?:height|block-size):/.test(block(selector)), false, selector);
      assert.match(block(selector), /padding/);
    }
    assert.equal(/font-size:\s*\d+px/.test(css), false, "font sizes use rem");
  });
});

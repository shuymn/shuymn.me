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

function block(selector: string, source = css): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blocks = [...source.matchAll(new RegExp(`(?:^|[{}\\s])${escaped}\\s*\\{([^{}]*)\\}`, "g"))];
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

  it("emits the article body color with light-dark() and light and dark fallbacks", () => {
    assert.match(css, /--text-body:\s*light-dark\(var\(--text-body-light\),\s*var\(--text-body-dark\)\)/);
    const fallback = css.split(/@supports\s+not\s*\(color:\s*light-dark\(white,\s*black\)\)\s*\{/)[1] ?? "";
    assert.match(block(":root", fallback), /--text-body:\s*var\(--text-body-light\)/);
    assert.match(block(":root:not([data-theme=light])", fallback), /--text-body:\s*var\(--text-body-dark\)/);
    assert.match(block(":root[data-theme=dark]", fallback), /--text-body:\s*var\(--text-body-dark\)/);
  });

  it("styles article prose and preserves the heading hierarchy in the 45rem column", () => {
    assert.match(block(":root"), /--layout-content:\s*45rem/);
    assert.match(css, /\.prose p,\s*\.prose li\s*\{[^}]*color:\s*var\(--text-body\)/);
    assert.match(css, /h1,\s*h2,\s*h3,\s*h4\s*\{[^}]*text-spacing-trim:\s*trim-start/);
    assert.match(block(".heading h2"), /font-size:\s*var\(--text-xl\)/);
    assert.match(block(".heading h2"), /letter-spacing:\s*-0?\.01em/);
    assert.match(block(".heading h3"), /font-size:\s*var\(--text-lg\)/);
    assert.match(block(".heading h4"), /font-size:\s*var\(--text-base\)/);
    assert.match(block(".prose .heading-h2 .heading-anchor"), /font-size:\s*var\(--text-lg\)/);
    assert.match(block(".heading-h2"), /margin-block-start:\s*var\(--space-8\)/);
    assert.match(block(".heading-h2"), /padding-block:\s*0 var\(--space-2\)/);
    assert.match(css, /\.prose\s*>\s*\.heading-h2:first-child\s*\{[^}]*margin-block-start:\s*var\(--space-2\)/);
  });

  it("centers the article title and metadata on desktop and start-aligns them on mobile", () => {
    const [desktop = "", mobile = ""] = css.split(/(?=@media\s*\(width\s*<\s*40rem\))/);
    const header = block(".article-header", desktop);
    const metaRow = block(".meta-row", desktop);
    const separator = block(".meta-end:before", desktop) + block(".meta-end::before", desktop);
    assert.match(header, /align-items:\s*center/);
    assert.match(header, /text-align:\s*center/);
    assert.match(header, /gap:\s*var\(--space-4\)/);
    assert.match(header, /padding-block:\s*var\(--space-4\) var\(--space-2\)/);
    assert.match(metaRow, /justify-content:\s*center/);
    assert.match(metaRow, /gap:\s*var\(--space-3\)/);
    assert.match(separator, /content:\s*["']·["']/);
    assert.match(separator, /color:\s*var\(--text-muted\)/);
    assert.match(block(".article-header", mobile), /align-items:\s*stretch/);
    assert.match(block(".article-header", mobile), /text-align:\s*start/);
    assert.match(block(".article-header", mobile), /padding-block:\s*0/);
    assert.match(block(".meta-row", mobile), /justify-content:\s*space-between/);
    assert.match(block(".meta-end:before", mobile) + block(".meta-end::before", mobile), /display:\s*none/);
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

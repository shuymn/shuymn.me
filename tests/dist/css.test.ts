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
const [desktop = "", mobile = ""] = css.split(/(?=@media\s*\(width\s*<\s*40rem\))/);

function normalizeSelector(selector: string): string {
  return selector.trim().replaceAll(/\s*([>+])\s*/g, "$1");
}

function block(selector: string, source = css): string {
  const normalized = normalizeSelector(selector);
  return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors = ""]) => selectors.split(",").some((part) => normalizeSelector(part) === normalized))
    .map(([, , declarations]) => declarations)
    .join(";");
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
    assert.match(block(".heading-h2"), /margin-block-start:\s*var\(--space-8\)/);
    assert.match(block(".heading-h2"), /padding-block:\s*0 var\(--space-2\)/);
    assert.match(css, /\.prose\s*>\s*\.heading-h2:first-child\s*\{[^}]*margin-block-start:\s*var\(--space-2\)/);
  });

  it("centers the article title and metadata on desktop and start-aligns them on mobile", () => {
    const header = block(".article-header", desktop);
    const metaRow = block(".meta-row", desktop);
    const separator = block(".meta-end:before", desktop) + block(".meta-end::before", desktop);
    assert.match(header, /align-items:\s*center/);
    assert.match(header, /text-align:\s*center/);
    assert.match(header, /gap:\s*var\(--space-3\)/);
    assert.match(header, /padding-block:\s*0/);
    assert.match(block(".article"), /gap:\s*var\(--space-8\)/);
    assert.match(block(".article-main", desktop), /padding-block:\s*var\(--space-10\) var\(--space-14\)/);
    assert.match(block(".article-main", mobile), /padding-block:\s*var\(--space-8\) var\(--space-12\)/);
    assert.match(metaRow, /justify-content:\s*center/);
    assert.match(metaRow, /gap:\s*var\(--space-3\)/);
    assert.match(separator, /content:\s*["']·["']/);
    assert.match(separator, /color:\s*var\(--text-muted\)/);
    assert.match(block(".article-header", mobile), /align-items:\s*stretch/);
    assert.match(block(".article-header", mobile), /text-align:\s*start/);
    assert.match(block(".meta-row", mobile), /justify-content:\s*space-between/);
    assert.match(block(".meta-end:before", mobile) + block(".meta-end::before", mobile), /display:\s*none/);
  });

  it("centers heading icons on the first line at every heading size", () => {
    assert.match(block(".heading"), /align-items:\s*flex-start/);
    assert.match(block(".prose .heading-anchor"), /align-items:\s*center/);
    assert.match(block(".prose .heading-anchor"), /transform:\s*translateY\(0?\.05em\)/i);
    for (const [level, size, iconSize] of [
      [2, "xl", "1.0625"],
      [3, "lg", ".9375"],
      [4, "base", ".8125"],
    ] as const) {
      const height = block(`.prose .heading-h${level} .heading-anchor`).replaceAll(/\s/g, "");
      assert.ok(height.includes(`calc(var(--text-${size})*var(--leading-snug))`), height);
      assert.ok(block(`.heading-h${level} .heading-anchor-icon`).includes(`${iconSize}rem`));
    }
  });

  it("uses one list style on both axes and a single Home posts section", () => {
    assert.match(block(".post-row", desktop), /grid-template-columns:\s*var\(--layout-date-col\)\s+minmax\(0,\s*1fr\)/);
    assert.match(block(".post-row", mobile), /flex-direction:\s*column/);
    assert.match(block(".post-row a", mobile), /align-self:\s*start/);
    assert.match(block(".post-row a"), /color:\s*var\(--text-primary\)/);
    assert.match(block(".post-row a"), /font-weight:\s*500/);
    assert.doesNotMatch(css, /\.list-(articles|archive|notes)\b/);
    assert.doesNotMatch(css, /\.home-lists\b|\.home-section\s*\+|\.notes-section\b/);
    assert.match(block("main"), /gap:\s*var\(--space-12\)/);
    assert.match(block(".home-section"), /flex-direction:\s*column/);
    assert.match(block(".home-section"), /gap:\s*var\(--space-3\)/);
    assert.match(block(".section-heading"), /font-weight:\s*700/);
  });

  it("uses sans for labels and mono for identifiers, dates, counts, and code", () => {
    for (const selector of [
      "body",
      ".section-heading",
      ".section-label",
      ".section-more-link",
      ".author-role",
      ".muted-action",
      ".post-nav-label",
      ".footer-meta",
      ".share-label",
      ".share-copy-status",
    ]) {
      assert.match(block(selector), /font-family:\s*var\(--font-sans\)/, selector);
    }
    for (const selector of [
      ".brand",
      ".footer-links",
      ".post-row time",
      ".year-label",
      ".meta-row time",
      ".prose :not(pre) > code",
      ".code-block pre",
      ".code-header",
      ".page-count",
      ".share-input",
    ]) {
      assert.match(block(selector), /font-family:\s*var\(--font-mono\)/, selector);
    }
    for (const selector of [".post-row time", ".year-label", ".meta-row time", ".page-count"]) {
      assert.match(block(selector), /font-variant-numeric:\s*tabular-nums/, selector);
    }
    assert.doesNotMatch(css, /\.toc a\[aria-current/);
  });

  it("aligns icon controls, footer text, and adjacent posts across the breakpoint", () => {
    assert.match(block(".icon-link"), /min-inline-size:\s*1\.75rem/);
    assert.match(block(".icon-link"), /min-block-size:\s*1\.75rem/);
    assert.match(block(".icon-link svg"), /flex:\s*none/);
    assert.match(block(".intro .icon-links", desktop), /margin-inline-start:\s*-0?\.375rem/);
    assert.match(block(".author-box .icon-links", desktop), /margin-inline-end:\s*-0?\.375rem/);
    const mobileIcons = block(".author-box .icon-links", mobile);
    if (/(?:^|;)\s*margin-inline:/.test(mobileIcons)) {
      assert.match(mobileIcons, /margin-inline:\s*-0?\.375rem 0/);
    } else {
      assert.match(mobileIcons, /margin-inline-start:\s*-0?\.375rem/);
      assert.match(mobileIcons, /margin-inline-end:\s*0/);
    }
    assert.match(block(".nav-list li"), /display:\s*flex/);
    assert.match(block(".nav-list li"), /align-items:\s*center/);
    assert.match(block(".nav-list a"), /display:\s*block/);
    assert.match(block(".footer-meta"), /display:\s*inline-flex/);
    assert.match(block(".footer-meta"), /align-items:\s*center/);
    for (const selector of [".brand span", ".nav-list a", ".footer-name", ".footer-license", ".muted-action span"]) {
      assert.match(block(selector), /text-box:\s*trim-both cap alphabetic/, selector);
    }
    assert.match(block(".article-foot-meta"), /flex-wrap:\s*wrap/);
    assert.match(block(".muted-action"), /margin-inline-start:\s*auto/);
    assert.match(block(".share-link"), /min-inline-size:\s*1\.5rem/);
    assert.match(block(".share-link"), /min-block-size:\s*1\.5rem/);
    assert.match(block(".share-link svg"), /flex:\s*none/);
    assert.match(block(".post-nav", desktop), /grid-template-columns:\s*minmax\(0,\s*1fr\) minmax\(0,\s*1fr\)/);
    assert.match(block(".post-nav-next", desktop), /grid-column:\s*2/);
    assert.match(block(".post-nav-next", desktop), /text-align:\s*end/);
    assert.match(block(".post-nav", mobile), /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    assert.match(block(".post-nav-next", mobile), /grid-column:\s*auto/);
  });

  it("contains dialog overscroll and never sets display on a closed dialog", () => {
    assert.match(block("dialog:modal"), /overscroll-behavior:\s*contain/);
    assert.match(block("dialog::backdrop"), /overflow:\s*hidden/);
    assert.match(block("dialog::backdrop"), /overscroll-behavior:\s*contain/);
    assert.match(block(".share-dialog::backdrop"), /background:\s*var\(--backdrop\)/);
    let dialogRules = 0;
    for (const [, selectors = "", declarations = ""] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const part of selectors.split(",")) {
        const subject =
          part
            .trim()
            .split(/[\s>+~]+/)
            .at(-1) ?? "";
        if (!/(?:^|[^-\w])dialog(?![-\w])|\.share-dialog(?![-\w])/.test(subject)) continue;
        dialogRules++;
        if (/\[open\]|:modal|::backdrop/.test(subject.replaceAll(/:not\([^)]*\)/g, ""))) continue;
        assert.doesNotMatch(declarations, /(?:^|;)\s*display\s*:/, part.trim());
      }
    }
    assert.ok(dialogRules >= 3, String(dialogRules));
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
    assert.doesNotMatch(css, /font-size:\s*[\d.]+px/, "font sizes use rem");
  });
});

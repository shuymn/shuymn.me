import assert from "node:assert/strict";
import { unescape as percentDecode } from "node:querystring";
import type { Element, Root } from "hast";
import { selectAll } from "hast-util-select";
import { SITE, attr, htmlFiles, listFiles, meta, parseHtml, urlPathForHtml } from "./helpers.ts";

export const PERSONAL_LINKS = ["https://github.com/shuymn", "https://x.com/shuymn", "mailto:mail@shuymn.me"];

export function loadTrees(dir: string): Map<string, Root> {
  return new Map(htmlFiles(dir).map((file) => [file, parseHtml(file, dir)]));
}

export function isArticle(file: string): boolean {
  return /^(?:en\/)?posts\/[^/]+\.html$/.test(file);
}

function feedFor(file: string): string {
  return file === "en.html" || file.startsWith("en/") ? "/en/rss.xml" : "/rss.xml";
}

function chromeAnchors(tree: Root): Element[] {
  const prose = new Set(selectAll(".prose a", tree));
  return selectAll("body a[href]", tree).filter((a) => !prose.has(a));
}

function within(tree: Root, node: Element, selector: string): boolean {
  return selectAll(selector, tree).some((container) => selectAll("a", container).includes(node));
}

export function assertPersonalLinkPlacement(trees: ReadonlyMap<string, Root>): void {
  for (const [file, tree] of trees) {
    for (const anchor of chromeAnchors(tree)) {
      if (PERSONAL_LINKS.includes(attr(anchor, "href") ?? "")) {
        assert.ok(within(tree, anchor, ".intro, .author-box"), `${file}: ${attr(anchor, "href")}`);
      }
    }
    if (isArticle(file)) {
      assert.deepEqual(
        selectAll(".author-box .link-row:first-child a", tree).map((a) => attr(a, "href")),
        PERSONAL_LINKS,
        file,
      );
    }
  }
}

export function assertFooterLinkPlacement(trees: ReadonlyMap<string, Root>): void {
  for (const [file, tree] of trees) {
    const feed = feedFor(file);
    const anchors = chromeAnchors(tree).filter((a) =>
      ["/rss.xml", "/en/rss.xml", "/llms.txt"].includes(attr(a, "href") ?? ""),
    );
    for (const anchor of anchors) assert.ok(within(tree, anchor, "footer.site-footer"), file);
    assert.deepEqual(
      selectAll("footer.site-footer a", tree).map((a) => attr(a, "href")),
      [feed, "/llms.txt"],
      file,
    );
  }
}

export function assertMarkdownLinkPlacement(trees: ReadonlyMap<string, Root>): void {
  for (const [file, tree] of trees) {
    const md = chromeAnchors(tree).filter((a) => /^\/.*\.md$/.test(attr(a, "href") ?? ""));
    for (const anchor of md) assert.ok(within(tree, anchor, ".meta-row"), file);
    assert.deepEqual(
      md.map((a) => attr(a, "href")),
      isArticle(file) ? [`/${file.slice(0, -".html".length)}.md`] : [],
      file,
    );
  }
}

export function servedFile(files: ReadonlySet<string>, pathname: string): string | undefined {
  const path = decodeURIComponent(pathname).replace(/^\//, "");
  const candidates = path === "" ? ["index.html"] : [path, `${path}.html`, `${path}/index.html`];
  return candidates.find((candidate) => files.has(candidate));
}

export function assertInternalLinksResolve(dir: string, trees: ReadonlyMap<string, Root>): number {
  const files = new Set(listFiles(dir));
  let checked = 0;
  for (const [file, tree] of trees) {
    const base = file === "404.html" ? `${SITE}/404` : new URL(urlPathForHtml(file), SITE).href;
    const references = [
      ...selectAll("a[href], link[href]", tree).map((n) => attr(n, "href") ?? ""),
      ...selectAll("img[src], script[src]", tree).map((n) => attr(n, "src") ?? ""),
      ...[meta(tree, "og:image"), meta(tree, "twitter:image")].filter((v): v is string => v !== undefined),
    ];
    for (const reference of references) {
      const url = new URL(reference, base);
      if (url.origin !== SITE) continue;
      const target = servedFile(files, url.pathname);
      assert.ok(target, `${file}: ${reference}`);
      checked += 1;
      if (url.hash) {
        const fragment = url.hash.slice(1);
        const targetTree = trees.get(target) ?? parseHtml(target, dir);
        const ids = selectAll("[id]", targetTree).map((node) => attr(node, "id"));
        assert.ok(ids.includes(fragment) || ids.includes(percentDecode(fragment)), `${file}: ${reference}`);
      }
    }
  }
  return checked;
}

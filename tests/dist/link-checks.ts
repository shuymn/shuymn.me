import assert from "node:assert/strict";
import { unescape as percentDecode } from "node:querystring";
import type { Element, Root } from "hast";
import { select, selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { SITE, attr, htmlFiles, listFiles, meta, parseHtml, urlPathForHtml } from "./helpers.ts";

const identities = [
  ["GitHub", "https://github.com/shuymn", "me"],
  ["Kopje", "https://den.shuymn.me/@shuymn", "me"],
  ["X", "https://x.com/shuymn", "me"],
  ["Email", "mailto:mail@shuymn.me", undefined],
] as const;
const identityIconSizes = ["16", "16", "15", "16"] as const;
export const PERSONAL_LINKS = identities.map(([, href]): string => href);
const LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";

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
    const selector = file === "index.html" ? ".intro" : isArticle(file) ? ".author-box" : undefined;
    const links = selectAll(".icon-links .icon-link", tree);
    if (selector) {
      assert.deepEqual(links, selectAll(`${selector} .icon-links .icon-link`, tree), file);
      assert.deepEqual(
        links.map((a) => [attr(a, "ariaLabel"), attr(a, "href"), attr(a, "rel")]),
        identities,
        file,
      );
      for (const [index, a] of links.entries()) {
        assert.equal(attr(a, "title"), identities[index]?.[0], file);
        const size = identityIconSizes[index];
        assert.ok(size);
        assertIcon(a, file, size, size, "0 0 24 24");
      }
    } else {
      assert.deepEqual(links, [], file);
    }
  }
}

function assertIcon(anchor: Element, file: string, width: string, height: string, viewBox: string): void {
  const [svg] = selectAll("svg", anchor);
  assert.ok(svg, file);
  assert.equal(attr(svg, "ariaHidden"), "true", file);
  assert.equal(attr(svg, "focusable"), "false", file);
  assert.equal(attr(svg, "width"), width, file);
  assert.equal(attr(svg, "height"), height, file);
  assert.equal(attr(svg, "viewBox"), viewBox, file);
}

export function assertFooterLinkPlacement(trees: ReadonlyMap<string, Root>): void {
  for (const [file, tree] of trees) {
    const feed = feedFor(file);
    const anchors = chromeAnchors(tree).filter((a) =>
      ["/rss.xml", "/en/rss.xml", "/llms.txt"].includes(attr(a, "href") ?? ""),
    );
    for (const anchor of anchors) assert.ok(within(tree, anchor, "footer.site-footer"), file);
    assert.deepEqual(
      selectAll("footer.site-footer .footer-links a", tree).map((a) => attr(a, "href")),
      [feed, "/llms.txt"],
      file,
    );
    const license = select("footer.site-footer .footer-meta a[rel=license]", tree);
    assert.equal(toString(select("footer.site-footer .footer-meta", tree) ?? tree), "© Shu YAMANI · CC BY 4.0", file);
    assert.equal(attr(license, "href"), LICENSE_URL, file);
    assert.deepEqual(selectAll(`body a[href="${LICENSE_URL}"]`, tree), [license], file);
  }
}

export function assertMarkdownLinkPlacement(trees: ReadonlyMap<string, Root>): void {
  for (const [file, tree] of trees) {
    const md = chromeAnchors(tree).filter((a) => /^\/.*\.md$/.test(attr(a, "href") ?? ""));
    for (const anchor of md) {
      assert.ok(within(tree, anchor, ".meta-row .meta-end"), file);
      assert.equal(attr(anchor, "type"), "text/markdown", file);
      assert.equal(attr(anchor, "title"), "Raw Markdown (.md)", file);
      assert.equal(
        attr(anchor, "ariaLabel"),
        file.startsWith("en/") ? "Markdown source of this post" : "この記事の Markdown",
        file,
      );
      assertIcon(anchor, file, "20", "13", "0 0 208 128");
    }
    assert.deepEqual(
      md.map((a) => attr(a, "href")),
      isArticle(file) ? [`/${file.slice(0, -".html".length)}.md`] : [],
      file,
    );
  }
}

export function avatarAsset(dir: string): string {
  const avatars = listFiles(dir).filter((f) => /(?:^|\/)avatar[.-]/.test(f));
  assert.equal(avatars.length, 1, avatars.join(", "));
  const [avatar = ""] = avatars;
  assert.match(avatar, /^assets\/avatar-[0-9a-f]{8}\.webp$/);
  return avatar;
}

export function assertAvatarSources(dir: string, trees: ReadonlyMap<string, Root>): void {
  const src = `/${avatarAsset(dir)}`;
  for (const [file, tree] of trees) {
    const avatars = selectAll("img.avatar", tree);
    assert.ok(avatars.length > 0, file);
    for (const img of avatars) assert.equal(attr(img, "src"), src, file);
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

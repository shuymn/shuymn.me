import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { Element, Root } from "hast";
import { select, selectAll } from "hast-util-select";
import { SITE, attr, distDir, htmlFiles, meta, parseHtml, urlPathForHtml } from "./helpers.ts";

const personal = ["https://github.com/shuymn", "https://x.com/shuymn", "mailto:mail@shuymn.me"];
const trees = new Map(htmlFiles().map((file) => [file, parseHtml(file)]));

function chromeAnchors(tree: Root): Element[] {
  const prose = new Set(selectAll(".prose a", tree));
  return selectAll("body a[href]", tree).filter((a) => !prose.has(a));
}

function within(tree: Root, node: Element, selector: string): boolean {
  return selectAll(selector, tree).some((container) => selectAll("a", container).includes(node));
}

function fileForPath(pathname: string): string | undefined {
  const path = decodeURIComponent(pathname).replace(/^\//, "");
  return [path, path === "" ? "index.html" : `${path}.html`].find(
    (candidate) => candidate !== "" && existsSync(join(distDir, candidate)),
  );
}

describe("CLAIM-28 chrome link placement", () => {
  it("puts GitHub / X / Email only in the Home intro and the article author row", () => {
    for (const [file, tree] of trees) {
      for (const anchor of chromeAnchors(tree)) {
        if (personal.includes(attr(anchor, "href") ?? "")) {
          assert.ok(within(tree, anchor, ".intro, .author-box"), `${file}: ${attr(anchor, "href")}`);
        }
      }
    }
    const home = trees.get("index.html");
    assert.ok(home);
    assert.deepEqual(
      selectAll(".intro a", home).map((a) => attr(a, "href")),
      personal,
    );
    for (const [file, tree] of trees) {
      if (!file.startsWith("posts/")) continue;
      assert.deepEqual(
        selectAll(".author-box .link-row:first-child a", tree).map((a) => attr(a, "href")),
        personal,
        file,
      );
    }
  });

  it("puts RSS and llms.txt only in the footer, on every page", () => {
    for (const [file, tree] of trees) {
      const anchors = chromeAnchors(tree).filter((a) => ["/rss.xml", "/llms.txt"].includes(attr(a, "href") ?? ""));
      for (const anchor of anchors) assert.ok(within(tree, anchor, "footer.site-footer"), file);
      assert.deepEqual(
        selectAll("footer.site-footer a", tree).map((a) => attr(a, "href")),
        ["/rss.xml", "/llms.txt"],
        file,
      );
    }
  });

  it("puts .md links only in the article meta row", () => {
    for (const [file, tree] of trees) {
      const md = chromeAnchors(tree).filter((a) => /^\/.*\.md$/.test(attr(a, "href") ?? ""));
      for (const anchor of md) assert.ok(within(tree, anchor, ".meta-row"), file);
      assert.equal(md.length, file.startsWith("posts/") ? 1 : 0, file);
    }
  });

  it("keeps authored article links such as the repository link in two:7", () => {
    const tree = trees.get("posts/2021-02-18-two.html");
    assert.ok(tree);
    assert.ok(selectAll(".prose a", tree).some((a) => attr(a, "href") === "https://github.com/shuymn/two"));
  });
});

describe("CLAIM-29 internal link resolution", () => {
  it("resolves every internal href, src, fragment, and discovery link to an emitted file or element", () => {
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
        const target = fileForPath(url.pathname);
        assert.ok(target, `${file}: ${reference}`);
        checked += 1;
        if (url.hash) {
          const id = decodeURIComponent(url.hash.slice(1));
          const targetTree = trees.get(target) ?? parseHtml(target);
          assert.ok(select(`[id="${id.replaceAll('"', '\\"')}"]`, targetTree), `${file}: ${reference}`);
        }
      }
    }
    assert.ok(checked > 500, `checked ${checked} references`);
  });
});

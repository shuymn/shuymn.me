import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fromHtml } from "hast-util-from-html";
import { select, selectAll } from "hast-util-select";
import { runnerImport } from "vite";
import type { Post } from "../../src/core/content/types.ts";
import { ogAssets } from "../../src/core/og/test-assets.ts";
import type { renderSite as RenderSite } from "../../src/render.ts";
import { attr, distDir, htmlFiles, parseHtml, readSourcePosts, repoRoot } from "./helpers.ts";
import { assertShareGroup, elementChildren } from "./share-checks.ts";

describe("CLAIM-40 share row on post pages", () => {
  const posts = readSourcePosts();

  for (const post of posts) {
    it(`renders the share group before History for ${post.slug}`, () => {
      const file = `posts/${post.slug}.html`;
      const tree = parseHtml(file);
      assertShareGroup(tree, "ja", file);
      const row = select(".article-foot-meta", tree);
      assert.ok(row);
      assert.deepEqual(
        elementChildren(row).map((child) => attr(child, "className")),
        ["share", "muted-action"],
      );
    });
  }

  it("CLAIM-43 loads nothing from another origin and makes no request before a share action", () => {
    const fetching = new Set(["stylesheet", "prefetch", "preload", "preconnect", "dns-prefetch", "modulepreload"]);
    for (const file of htmlFiles()) {
      const tree = parseHtml(file);
      for (const node of selectAll("script[src], link[href], iframe[src]", tree)) {
        const rel = (attr(node, "rel") ?? "").toLowerCase().split(/\s+/);
        if (node.tagName === "link" && !rel.some((token) => fetching.has(token))) continue;
        const url = attr(node, "src") ?? attr(node, "href") ?? "";
        assert.equal(new URL(url, "https://shuymn.me/").origin, "https://shuymn.me", `${file}: ${url}`);
      }
    }
    const src = attr(select("script[src]", parseHtml("posts/2021-02-18-two.html")), "src") ?? "";
    const script = readFileSync(join(distDir, src), "utf8");
    assert.doesNotMatch(script, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|new Image/);
  });

  it("keeps share actions off every non-post page", () => {
    for (const file of htmlFiles().filter((f) => !f.startsWith("posts/"))) {
      const tree = parseHtml(file);
      assert.equal(
        select(".share, dialog, a[href^='https://x.com/intent'], a[href^='https://bsky.app']", tree),
        undefined,
        file,
      );
    }
  });

  it("renders the share row without History when a post has no repository path", async () => {
    const post: Post = {
      locale: "ja",
      slug: "2024-01-02-no-history",
      publishedOn: "2024-01-02",
      title: "履歴のない記事 & more",
      section: "articles",
      markdown: "本文です。\n",
      sourcePath: "/work/posts/2024-01-02-no-history.md",
    };
    const { module } = await runnerImport<{ renderSite: typeof RenderSite }>(join(repoRoot, "src/render.ts"), {
      configFile: join(repoRoot, "vite.config.ts"),
      root: repoRoot,
      logLevel: "warn",
    });
    const files = await module.renderSite({
      snapshot: { posts: [post] },
      ogAssets,
      avatarWebp: new Uint8Array(readFileSync(join(repoRoot, "assets/avatar.webp"))),
      assets: { scripts: [], styles: [] },
    });
    const html = files.get(`posts/${post.slug}.html`);
    assert.equal(typeof html, "string");
    const tree = fromHtml(String(html));
    assertShareGroup(tree, "ja", post.slug);
    const row = select(".article-foot-meta", tree);
    assert.ok(row);
    assert.deepEqual(
      elementChildren(row).map((child) => attr(child, "className")),
      ["share"],
    );
    assert.equal(select(".muted-action", tree), undefined);
  });
});

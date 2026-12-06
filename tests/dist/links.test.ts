import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { selectAll } from "hast-util-select";
import { attr, distDir, listFiles } from "./helpers.ts";
import {
  PERSONAL_LINKS,
  assertFooterLinkPlacement,
  assertInternalLinksResolve,
  assertMarkdownLinkPlacement,
  assertPersonalLinkPlacement,
  loadTrees,
  servedFile,
} from "./link-checks.ts";

const trees = loadTrees(distDir);

describe("CLAIM-28 chrome link placement", () => {
  it("puts GitHub / X / Email only in the Home intro and the article author row", () => {
    assertPersonalLinkPlacement(trees);
    const home = trees.get("index.html");
    assert.ok(home);
    assert.deepEqual(
      selectAll(".intro a", home).map((a) => attr(a, "href")),
      PERSONAL_LINKS,
    );
  });

  it("puts RSS and llms.txt only in the footer, on every page", () => {
    assertFooterLinkPlacement(trees);
  });

  it("puts .md links only in the article meta row", () => {
    assertMarkdownLinkPlacement(trees);
  });

  it("keeps authored article links such as the repository link in two:7", () => {
    const tree = trees.get("posts/2021-02-18-two.html");
    assert.ok(tree);
    assert.ok(selectAll(".prose a", tree).some((a) => attr(a, "href") === "https://github.com/shuymn/two"));
  });
});

describe("CLAIM-29 internal link resolution", () => {
  it("serves only emitted files and their configured HTML aliases, never a bare directory", () => {
    const files = new Set(listFiles(distDir));
    assert.equal(servedFile(files, "/"), "index.html");
    assert.equal(servedFile(files, "/writing"), "writing.html");
    assert.equal(servedFile(files, "/posts/2021-02-18-two.md"), "posts/2021-02-18-two.md");
    assert.equal(servedFile(files, "/posts"), undefined);
    assert.equal(servedFile(files, "/og"), undefined);
    assert.equal(servedFile(files, "/writing/"), undefined);
  });

  it("resolves every internal href, src, fragment, and discovery link to an emitted file or element", () => {
    const checked = assertInternalLinksResolve(distDir, trees);
    assert.ok(checked > 500, `checked ${checked} references`);
  });
});

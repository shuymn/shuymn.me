import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { select } from "hast-util-select";
import { assertIconLinks, speculationRules } from "./head-checks.ts";
import { meta, parseHtml } from "./helpers.ts";

describe("CLAIM-17 404 page file", () => {
  const tree = parseHtml("404.html");
  it("is noindex, nofollow without canonical or social metadata", () => {
    assert.equal(meta(tree, "robots"), "noindex, nofollow");
    assert.equal(select('link[rel="canonical"]', tree), undefined);
    assert.equal(meta(tree, "og:url"), undefined);
    assert.equal(select('link[rel="alternate"]', tree), undefined);
    assert.ok(select('meta[name="viewport"]', tree));
  });

  it("links the avatar-derived icons without speculation rules", () => {
    assertIconLinks(tree, "404.html");
    assert.deepEqual(speculationRules(tree), []);
  });
});

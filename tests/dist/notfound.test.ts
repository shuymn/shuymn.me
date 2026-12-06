import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { select } from "hast-util-select";
import { meta, parseHtml } from "./helpers.ts";

describe("CLAIM-17 404 page file", () => {
  const tree = parseHtml("404.html");
  it("is noindex, nofollow without canonical or social metadata", () => {
    assert.equal(meta(tree, "robots"), "noindex, nofollow");
    assert.equal(select('link[rel="canonical"]', tree), undefined);
    assert.equal(meta(tree, "og:url"), undefined);
    assert.equal(select('link[rel="alternate"]', tree), undefined);
    assert.ok(select('meta[name="viewport"]', tree));
    assert.ok(select('link[rel="icon"][href="/favicon.ico"]', tree));
  });
});

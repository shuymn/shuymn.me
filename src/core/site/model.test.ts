import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ogAssets } from "../og/test-assets.ts";
import { buildSiteModel, type OgCache } from "./model.ts";

const empty = { posts: [] };
const brokenAssets = { ...ogAssets, fonts: { ...ogAssets.fonts, title: new Uint8Array([0]) } };

describe("dev OGP cache", () => {
  it("evicts a rejected render so the same cache recovers once the asset is fixed", async () => {
    const ogCache: OgCache = new Map();
    await assert.rejects(buildSiteModel(empty, { ogAssets: brokenAssets, ogCache }));
    assert.equal(ogCache.size, 0);
    const model = await buildSiteModel(empty, { ogAssets, ogCache });
    assert.equal(model.defaultOg.png.length > 0, true);
    assert.equal(ogCache.size, 1);
  });

  it("keys cached cards by asset bytes so a changed font or avatar renders again", async () => {
    const ogCache: OgCache = new Map();
    const first = await buildSiteModel(empty, { ogAssets, ogCache });
    const again = await buildSiteModel(empty, { ogAssets, ogCache });
    assert.equal(again.defaultOg, first.defaultOg);
    const copiedAvatar = { ...ogAssets, avatarPng: ogAssets.avatarPng.slice() };
    const sameBytes = await buildSiteModel(empty, { ogAssets: copiedAvatar, ogCache });
    assert.equal(sameBytes.defaultOg, first.defaultOg);
    const swappedFont = { ...ogAssets, fonts: { ...ogAssets.fonts, date: ogAssets.fonts.brand } };
    const changed = await buildSiteModel(empty, { ogAssets: swappedFont, ogCache });
    assert.notEqual(changed.defaultOg, first.defaultOg);
    assert.equal(ogCache.size, 2);
  });
});

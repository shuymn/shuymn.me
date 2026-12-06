import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { distDir, pngSize } from "./helpers.ts";
import { assertAvatarSources, avatarAsset, loadTrees } from "./link-checks.ts";

const AVATAR_BUDGET_BYTES = 4096;

function icoSizes(bytes: Buffer): number[][] {
  assert.deepEqual([bytes.readUInt16LE(0), bytes.readUInt16LE(2)], [0, 1], "not an ICO");
  return Array.from({ length: bytes.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + i * 16;
    return [bytes.readUInt8(entry) || 256, bytes.readUInt8(entry + 1) || 256];
  });
}

describe("CLAIM-35 hashed WebP avatar", () => {
  it("emits one content-hashed WebP avatar within budget and no /avatar.png", () => {
    assert.equal(existsSync(join(distDir, "avatar.png")), false);
    const avatar = avatarAsset(distDir);
    const bytes = readFileSync(join(distDir, avatar));
    assert.equal(avatar, `assets/avatar-${createHash("sha256").update(bytes).digest("hex").slice(0, 8)}.webp`);
    assert.deepEqual([bytes.toString("latin1", 0, 4), bytes.toString("latin1", 8, 12)], ["RIFF", "WEBP"]);
    assert.ok(bytes.length <= AVATAR_BUDGET_BYTES, `${bytes.length} bytes`);
  });

  it("points every img.avatar on every page, including 404, at that file", () => {
    assertAvatarSources(distDir, loadTrees(distDir));
  });
});

describe("CLAIM-37 avatar-derived icons", () => {
  it("emits a 16/32/48 favicon.ico and 180px and 192px PNG icons", () => {
    assert.deepEqual(icoSizes(readFileSync(join(distDir, "favicon.ico"))), [
      [16, 16],
      [32, 32],
      [48, 48],
    ]);
    assert.deepEqual(pngSize(readFileSync(join(distDir, "apple-touch-icon.png"))), { width: 180, height: 180 });
    assert.deepEqual(pngSize(readFileSync(join(distDir, "icon-192.png"))), { width: 192, height: 192 });
  });
});

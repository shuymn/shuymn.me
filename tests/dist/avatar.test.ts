import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { distDir } from "./helpers.ts";
import { validIcoSizes, validPngSize, validWebpSize } from "./image-checks.ts";
import { assertAvatarSources, avatarAsset, loadTrees } from "./link-checks.ts";

const AVATAR_BUDGET_BYTES = 4096;
const PNG_ICON_BUDGET_BYTES = 20_000;

describe("CLAIM-35 hashed WebP avatar", () => {
  it("emits one content-hashed, well-formed 112×112 WebP avatar within budget and no /avatar.png", () => {
    assert.equal(existsSync(join(distDir, "avatar.png")), false);
    const avatar = avatarAsset(distDir);
    const bytes = readFileSync(join(distDir, avatar));
    assert.equal(avatar, `assets/avatar-${createHash("sha256").update(bytes).digest("hex").slice(0, 8)}.webp`);
    assert.deepEqual(validWebpSize(bytes, avatar), { width: 112, height: 112 });
    assert.ok(bytes.length <= AVATAR_BUDGET_BYTES, `${bytes.length} bytes`);
  });

  it("points every img.avatar on every page, including 404, at that file", () => {
    assertAvatarSources(distDir, loadTrees(distDir));
  });
});

describe("CLAIM-37 avatar-derived icons", () => {
  it("emits a well-formed 16/32/48 favicon.ico", () => {
    assert.deepEqual(validIcoSizes(readFileSync(join(distDir, "favicon.ico")), "favicon.ico"), [
      { width: 16, height: 16 },
      { width: 32, height: 32 },
      { width: 48, height: 48 },
    ]);
  });

  for (const [file, side] of [
    ["apple-touch-icon.png", 180],
    ["icon-192.png", 192],
  ] as const) {
    it(`emits a well-formed ${side}px ${file} within ${PNG_ICON_BUDGET_BYTES} bytes`, () => {
      const bytes = readFileSync(join(distDir, file));
      assert.deepEqual(validPngSize(bytes, file), { width: side, height: side });
      assert.ok(bytes.length <= PNG_ICON_BUDGET_BYTES, `${file}: ${bytes.length} bytes`);
    });
  }
});

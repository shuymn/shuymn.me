import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { listFiles, postsDir, runBuild } from "./helpers.ts";

function manifest(dir: string): string[] {
  return listFiles(dir).map(
    (file) =>
      `${file} ${createHash("sha256")
        .update(readFileSync(join(dir, file)))
        .digest("hex")}`,
  );
}

describe("CLAIM-30 / GOAL-16 deterministic clean builds", () => {
  let root = "";

  before(async () => {
    root = await mkdtemp(join(tmpdir(), "shuymn-determinism-"));
  });

  after(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("produces identical sorted (path, sha256) manifests from two clean builds", async () => {
    await runBuild(postsDir, join(root, "a"));
    await runBuild(postsDir, join(root, "b"));
    const a = manifest(join(root, "a"));
    assert.ok(a.length > 80);
    assert.deepEqual(manifest(join(root, "b")), a);
  });

  it("removes stale outputs when an input is removed", async () => {
    const posts = join(root, "posts");
    await cp(postsDir, posts, { recursive: true });
    const slug = "2021-11-27-steam-sale";
    const existing = listFiles(join(root, "a")).filter((f) => f.includes(slug));
    assert.equal(existing.length, 3);
    await rm(join(posts, `${slug}.md`));
    await runBuild(posts, join(root, "a"));
    assert.deepEqual(
      listFiles(join(root, "a")).filter((f) => f.includes(slug)),
      [],
    );
    const sitemap = readFileSync(join(root, "a", "sitemap.xml"), "utf8");
    assert.equal(sitemap.includes(slug), false);
  });
});

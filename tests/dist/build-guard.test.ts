import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { listFiles, runBuild } from "./helpers.ts";

describe("build output guard", () => {
  let root = "";
  let posts = "";
  const post = "2024-01-01-guarded.md";

  before(async () => {
    root = await mkdtemp(join(tmpdir(), "shuymn-guard-"));
    posts = join(root, "posts");
    await mkdir(join(posts, "en"), { recursive: true });
    await writeFile(join(posts, post), '---\ntitle: "Guarded"\n---\n\nBody.\n');
    await writeFile(join(posts, "en", post), '---\ntitle: "Guarded"\n---\n\nBody.\n');
    await symlink(posts, join(root, "posts-link"), "dir");
  });

  after(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  const cases: readonly (readonly [string, () => readonly [string, string]])[] = [
    ["--out equal to the posts directory", () => [posts, posts]],
    ["--out inside the posts directory", () => [posts, join(posts, "en")]],
    ["--out containing the posts directory", () => [posts, root]],
    ["--out under a symlink to the posts directory", () => [posts, join(root, "posts-link", "dist")]],
    ["--out naming a symlink to the posts directory", () => [posts, join(root, "posts-link")]],
    ["--posts given through a symlink", () => [join(root, "posts-link"), join(posts, "dist")]],
  ];

  for (const [name, paths] of cases) {
    it(`refuses ${name} without deleting any file`, async () => {
      const [postsArg, outArg] = paths();
      await assert.rejects(runBuild(postsArg, outArg), /Refusing to clean output directory/);
      assert.deepEqual(listFiles(posts), [post, `en/${post}`]);
    });
  }
});

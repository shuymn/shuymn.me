import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import { listFiles, repoRoot, runBuild } from "./helpers.ts";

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

describe("build output guard for both corpora", () => {
  const file = "2024-01-01-guarded.md";
  const source = '---\ntitle: "Guarded"\n---\n\nBody.\n';
  const exec = promisify(execFile);

  for (const [selected, output] of [
    ["other", "posts"],
    ["other", "translations"],
    ["other", "other-translations"],
  ] as const) {
    it(`refuses --posts ${selected} --out ${output} before altering either corpus`, async (t) => {
      const root = await mkdtemp(join(tmpdir(), "shuymn-guard-repo-"));
      t.after(() => rm(root, { recursive: true, force: true }));
      const sources = ["posts", "other", "translations", "other-translations"];
      for (const dir of ["scripts", ...sources]) await mkdir(join(root, dir));
      for (const dir of ["src", "node_modules"]) await symlink(join(repoRoot, dir), join(root, dir), "dir");
      await symlink(join(repoRoot, "scripts/site-inputs.ts"), join(root, "scripts/site-inputs.ts"), "file");
      await copyFile(join(repoRoot, "scripts/build.ts"), join(root, "scripts/build.ts"));
      await symlink("../translations", join(root, "posts/en"), "dir");
      await symlink("../other-translations", join(root, "other/en"), "dir");
      for (const dir of sources) await writeFile(join(root, dir, file), source);

      const result = await exec(process.execPath, ["scripts/build.ts", "--posts", selected, "--out", output], {
        cwd: root,
      }).catch((error: unknown) => error);

      for (const dir of ["posts", "posts/en", "other", "other/en"]) {
        assert.equal(await readFile(join(root, dir, file), "utf8"), source, dir);
      }
      assert.ok(result instanceof Error);
      assert.match(result.message, /Refusing to clean output directory/);
    });
  }
});

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { post } from "../core/content/test-helpers.ts";
import {
  ReviewTargetError,
  prepareAtomicOutput,
  resolveReviewTarget,
  siteRoutesForSnapshot,
  validateOutputPath,
} from "./target.ts";

const tempDirs: string[] = [];

async function makeWorkspace() {
  const root = await mkdtemp(join(tmpdir(), "shuymn-review-target-"));
  tempDirs.push(root);
  const postsDir = join(root, "posts");
  const enDir = join(postsDir, "en");
  const distDir = join(root, "dist");
  const outsideDir = await mkdtemp(join(tmpdir(), "shuymn-review-outside-"));
  tempDirs.push(outsideDir);
  await mkdir(enDir, { recursive: true });
  await mkdir(distDir, { recursive: true });
  await writeFile(join(postsDir, "2020-04-02-hello-world.md"), "---\ntitle: Hello\n---\n\nBody\n");
  await writeFile(join(enDir, "2020-04-02-hello-world.md"), "---\ntitle: Hello EN\n---\n\nBody EN\n");
  await writeFile(join(enDir, "2026-01-02-english-only.md"), "---\ntitle: EN Only\n---\n\nBody\n");
  await writeFile(join(outsideDir, "2020-04-02-escaped.md"), "---\ntitle: Escaped\n---\n\nBody\n");
  await symlink(join(outsideDir, "2020-04-02-escaped.md"), join(postsDir, "2020-04-02-escaped.md"));

  const routes = new Set([
    "/",
    "/posts",
    "/en",
    "/posts/2020-04-02-hello-world",
    "/en/posts/2020-04-02-hello-world",
    "/en/posts/2026-01-02-english-only",
  ]);
  return { root, postsDir, distDir, outsideDir, routes };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("CLAIM-R01 resolveReviewTarget and validateOutputPath", () => {
  it("maps omitted target to /", async () => {
    const ws = await makeWorkspace();
    assert.equal(resolveReviewTarget({ repoRoot: ws.root, postsDir: ws.postsDir, routes: ws.routes }), "/");
  });

  it("maps JA and EN post file paths to canonical routes", async () => {
    const ws = await makeWorkspace();
    assert.equal(
      resolveReviewTarget({
        target: "posts/2020-04-02-hello-world.md",
        repoRoot: ws.root,
        postsDir: ws.postsDir,
        routes: ws.routes,
      }),
      "/posts/2020-04-02-hello-world",
    );
    assert.equal(
      resolveReviewTarget({
        target: "posts/en/2020-04-02-hello-world.md",
        repoRoot: ws.root,
        postsDir: ws.postsDir,
        routes: ws.routes,
      }),
      "/en/posts/2020-04-02-hello-world",
    );
    assert.equal(
      resolveReviewTarget({
        target: join(ws.postsDir, "en/2026-01-02-english-only.md"),
        repoRoot: ws.root,
        postsDir: ws.postsDir,
        routes: ws.routes,
      }),
      "/en/posts/2026-01-02-english-only",
    );
  });

  it("maps bare slugs with JA precedence and EN fallback", async () => {
    const ws = await makeWorkspace();
    assert.equal(
      resolveReviewTarget({
        target: "2020-04-02-hello-world",
        repoRoot: ws.root,
        postsDir: ws.postsDir,
        routes: ws.routes,
      }),
      "/posts/2020-04-02-hello-world",
    );
    assert.equal(
      resolveReviewTarget({
        target: "2026-01-02-english-only",
        repoRoot: ws.root,
        postsDir: ws.postsDir,
        routes: ws.routes,
      }),
      "/en/posts/2026-01-02-english-only",
    );
  });

  it("registers Home, the single /posts list, /en only with EN posts, and every post route", () => {
    const ja = post({ slug: "2020-04-02-hello-world" });
    assert.deepEqual([...siteRoutesForSnapshot({ posts: [ja] })].toSorted(), [
      "/",
      "/posts",
      "/posts/2020-04-02-hello-world",
    ]);
    const en = post({ slug: "2026-01-02-english-only", locale: "en" });
    assert.deepEqual([...siteRoutesForSnapshot({ posts: [ja, en] })].toSorted(), [
      "/",
      "/en",
      "/en/posts/2026-01-02-english-only",
      "/posts",
      "/posts/2020-04-02-hello-world",
    ]);
  });

  it("maps valid site paths against actual routes", async () => {
    const ws = await makeWorkspace();
    for (const route of ["/", "/posts", "/en", "/posts/2020-04-02-hello-world"]) {
      assert.equal(
        resolveReviewTarget({ target: route, repoRoot: ws.root, postsDir: ws.postsDir, routes: ws.routes }),
        route,
      );
    }
  });

  it("rejects missing slugs/routes, encoded separators, traversal, and symlink escapes", async () => {
    const ws = await makeWorkspace();
    const invalidTargets = [
      "",
      "   ",
      "/nonexistent",
      "/articles",
      "/notes",
      "/posts/2020-04-02-missing",
      "2020-04-02-missing",
      "/posts/2020-04-02-hello-world%2f..",
      "/posts/%2e%2e/articles",
      "/posts/..%5csecret",
      "/../articles",
      "posts/2020-04-02-escaped.md",
      "posts/../posts/2020-04-02-hello-world.md",
      "../outside.md",
      "posts/2020-04-02-hello-world.md?x=1",
    ];
    for (const target of invalidTargets) {
      assert.throws(
        () => resolveReviewTarget({ target, repoRoot: ws.root, postsDir: ws.postsDir, routes: ws.routes }),
        ReviewTargetError,
        `expected target "${target}" to be rejected`,
      );
    }
  });

  it("validateOutputPath rejects dist/, posts/, existing files, directories, and dangling symlinks", async () => {
    const ws = await makeWorkspace();
    const existingFile = join(ws.root, "existing.md");
    await writeFile(existingFile, "keep");
    const danglingLink = join(ws.root, "dangling.md");
    await symlink(join(ws.root, "does-not-exist.md"), danglingLink);

    for (const bad of [
      "",
      join(ws.distDir, "review.md"),
      ws.distDir,
      join(ws.postsDir, "review.md"),
      join(ws.postsDir, "en", "review.md"),
      existingFile,
      ws.root,
      danglingLink,
      join(ws.root, "missing-dir", "review.md"),
    ]) {
      assert.throws(
        () =>
          validateOutputPath(bad, {
            repoRoot: ws.root,
            distDir: ws.distDir,
            postsDir: ws.postsDir,
          }),
        ReviewTargetError,
        `expected outPath "${bad}" to be rejected`,
      );
    }

    const okPath = join(ws.root, "review-output.md");
    assert.equal(validateOutputPath(okPath, { repoRoot: ws.root, distDir: ws.distDir, postsDir: ws.postsDir }), okPath);

    // Passing a custom postsDir must still protect the default repo posts/ directory too
    const customPosts = join(ws.root, "custom-posts");
    await mkdir(customPosts, { recursive: true });
    assert.throws(
      () =>
        validateOutputPath(join(ws.postsDir, "2099-01-01-review-output.md"), {
          repoRoot: ws.root,
          distDir: ws.distDir,
          postsDir: customPosts,
        }),
      ReviewTargetError,
    );
    assert.throws(
      () =>
        validateOutputPath(join(customPosts, "2099-01-01-review-output.md"), {
          repoRoot: ws.root,
          distDir: ws.distDir,
          postsDir: customPosts,
        }),
      ReviewTargetError,
    );

    // Symlinked posts/en pointing outside postsDir must protect both the symlink path and resolved target dir
    const externalEnTarget = await mkdtemp(join(tmpdir(), "shuymn-review-en-target-"));
    tempDirs.push(externalEnTarget);
    const linkedEn = join(customPosts, "en");
    await symlink(externalEnTarget, linkedEn);
    assert.throws(
      () =>
        validateOutputPath(join(linkedEn, "2099-01-01-review-output.md"), {
          repoRoot: ws.root,
          distDir: ws.distDir,
          postsDir: customPosts,
        }),
      ReviewTargetError,
    );
    assert.throws(
      () =>
        validateOutputPath(join(externalEnTarget, "2099-01-01-review-output.md"), {
          repoRoot: ws.root,
          distDir: ws.distDir,
          postsDir: customPosts,
        }),
      ReviewTargetError,
    );
  });

  it("prepareAtomicOutput publishes atomically and never overwrites existing files", async () => {
    const ws = await makeWorkspace();
    const outPath = join(ws.root, "feedback.json");
    const first = await prepareAtomicOutput(outPath, '{"ok":true}\n');
    await first.publish();
    const second = await prepareAtomicOutput(outPath, '{"overwrite":true}\n');
    await assert.rejects(() => second.publish());
    assert.equal(await readFile(outPath, "utf8"), '{"ok":true}\n');
  });

  it("prepareAtomicOutput cleanup removes unpublished temp files and never unlinks an already-published target", async () => {
    const outDir = await mkdtemp(join(tmpdir(), "shuymn-review-atomic-"));
    tempDirs.push(outDir);

    // Before publish: cleanup removes the sibling temp file
    const unpublishedPath = join(outDir, "unpublished.json");
    const unpublished = await prepareAtomicOutput(unpublishedPath, '{"pending":true}\n');
    assert.equal((await readdir(outDir)).length, 1);
    await unpublished.cleanup();
    assert.deepEqual(await readdir(outDir), []);

    // After publish: cleanup never unlinks the published target file
    const publishedPath = join(outDir, "published.json");
    const published = await prepareAtomicOutput(publishedPath, '{"published":true}\n');
    await published.publish();
    await published.cleanup();
    assert.equal(await readFile(publishedPath, "utf8"), '{"published":true}\n');
    assert.deepEqual(await readdir(outDir), ["published.json"]);
  });
});

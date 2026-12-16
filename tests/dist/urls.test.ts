import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { distDir, repoRoot } from "./helpers.ts";

const baseline: { slugs: string[] } = JSON.parse(
  readFileSync(join(repoRoot, "tests/fixtures/legacy-baseline.json"), "utf8"),
);

describe("CLAIM-20 legacy URLs", () => {
  it("emits all 23 legacy /posts/<slug> paths", () => {
    assert.equal(baseline.slugs.length, 23);
    for (const slug of baseline.slugs) assert.ok(existsSync(join(distDir, "posts", `${slug}.html`)), slug);
  });

  it("emits the new list routes and drops the retired routes", () => {
    assert.ok(existsSync(join(distDir, "posts.html")));
    for (const slug of ["articles", "notes", "writing", "archive"])
      assert.equal(existsSync(join(distDir, `${slug}.html`)), false, slug);
  });

  it("redirects the legacy sitemap and list URLs permanently", () => {
    assert.deepEqual(readFileSync(join(distDir, "_redirects"), "utf8").trim().split("\n"), [
      "/sitemap-index.xml /sitemap.xml 301",
      "/sitemap-0.xml /sitemap.xml 301",
      "/articles /posts 301",
      "/notes /posts 301",
    ]);
  });
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { type Fixture, buildFixture, distDir, listFiles } from "./helpers.ts";

const POST_COUNT = 101;

describe("CLAIM-38 corpus-independent dist/_headers", { timeout: 300_000 }, () => {
  let fixture: Fixture | undefined;

  before(async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < POST_COUNT; i++) {
      files[`2024-01-01-post-${i}.md`] = `---\ntitle: "Post ${i}"\n---\n\nBody ${i}.\n`;
    }
    fixture = await buildFixture("headers", files);
  });

  after(async () => {
    if (fixture) await rm(fixture.root, { recursive: true, force: true });
  });

  it(`builds ${POST_COUNT} posts with the same _headers as the real corpus`, () => {
    assert.ok(fixture);
    const out = fixture.out;
    assert.equal(listFiles(out).filter((f) => /^posts\/[^/]+\.md$/.test(f)).length, POST_COUNT);
    assert.equal(readFileSync(join(out, "_headers"), "utf8"), readFileSync(join(distDir, "_headers"), "utf8"));
  });
});

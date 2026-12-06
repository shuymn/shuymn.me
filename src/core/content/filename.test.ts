import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FileContentSource } from "./file-source.ts";
import { parsePostFileName } from "./filename.ts";
import { withPostsDir } from "./test-helpers.ts";

describe("CLAIM-02 filename parsing", () => {
  it("derives the dated slug and publication date from a real corpus filename", () => {
    assert.deepEqual(parsePostFileName("2026-05-08-autonomy-needs-drive.md"), {
      slug: "2026-05-08-autonomy-needs-drive",
      publishedOn: "2026-05-08",
    });
  });

  it("accepts a valid leap day", () => {
    assert.equal(parsePostFileName("2024-02-29-leap.md").publishedOn, "2024-02-29");
  });

  it("keeps years 0000-0099 instead of mapping them to 1900-1999", () => {
    assert.equal(parsePostFileName("0004-02-29-leap.md").publishedOn, "0004-02-29");
    assert.throws(() => parsePostFileName("0100-02-29-not-leap.md"), /calendar date/);
  });

  it("accepts every slug the documented pattern allows, including consecutive hyphens", () => {
    assert.equal(parsePostFileName("2026-04-24-a--b.md").slug, "2026-04-24-a--b");
    assert.equal(parsePostFileName("2026-04-24-trailing-.md").slug, "2026-04-24-trailing-");
  });

  for (const name of [
    "2021-02-30-impossible.md",
    "2023-02-29-not-leap.md",
    "2021-13-01-month.md",
    "2021-00-10-zero.md",
  ]) {
    it(`rejects the impossible date in ${name}`, () => {
      assert.throws(() => parsePostFileName(name), /calendar date/);
    });
  }

  for (const name of [
    "2021-01-01-Upper.md",
    "2021-01-01-under_score.md",
    "2021-01-01-.md",
    "21-01-01-short.md",
    "2021-01-01-ok.txt",
  ]) {
    it(`rejects the malformed name ${name}`, () => {
      assert.throws(() => parsePostFileName(name), /slug|\.md/);
    });
  }

  it("ignores date-like frontmatter and keeps the filename date", async () => {
    await assert.rejects(
      withPostsDir({ "2021-01-01-x.md": "---\ntitle: X\npublishedOn: 2020-01-01\n---\nBody\n" }, (postsDir) =>
        new FileContentSource({ postsDir }).load(),
      ),
      /publishedOn/,
    );
    const snapshot = await withPostsDir({ "2021-01-01-x.md": "---\ntitle: X\n---\nBody\n" }, (postsDir) =>
      new FileContentSource({ postsDir }).load(),
    );
    assert.equal(snapshot.posts[0]?.publishedOn, "2021-01-01");
    assert.equal(snapshot.posts[0]?.slug, "2021-01-01-x");
  });
});

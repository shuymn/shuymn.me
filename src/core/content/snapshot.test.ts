import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { FileContentSource } from "./file-source.ts";
import { loadSnapshot, validateSnapshot } from "./snapshot.ts";
import { post, withPostsDir } from "./test-helpers.ts";
import type { ContentSnapshot, ContentSource } from "./types.ts";

class MemorySource implements ContentSource {
  readonly #snapshot: ContentSnapshot;
  constructor(snapshot: ContentSnapshot) {
    this.#snapshot = snapshot;
  }
  load(): Promise<ContentSnapshot> {
    return Promise.resolve(this.#snapshot);
  }
}

const memory = (...posts: ContentSnapshot["posts"]) => loadSnapshot(new MemorySource({ posts }));

describe("CLAIM-03 snapshot validation", () => {
  it("accepts a valid JA/EN pair that shares a slug", async () => {
    const snapshot = await memory(
      post({ slug: "2024-01-02-pair" }),
      post({ slug: "2024-01-02-pair", locale: "en", sourcePath: "memory:en" }),
    );
    assert.equal(snapshot.posts.length, 2);
  });

  it("rejects colliding slugs within one locale from an in-memory source", async () => {
    await assert.rejects(
      memory(
        post({ slug: "2024-01-02-a", sourcePath: "memory:one" }),
        post({ slug: "2024-01-02-a", sourcePath: "memory:two" }),
      ),
      /memory:two: duplicate slug "2024-01-02-a"/,
    );
  });

  it("rejects colliding slugs from the file adapter", async () => {
    await assert.rejects(
      withPostsDir({ "2024-01-02-a.md": "---\ntitle: A\n---\nBody\n" }, async (postsDir) => {
        const source = new FileContentSource({ postsDir });
        const loaded = await source.load();
        const first = loaded.posts[0];
        assert.ok(first);
        return validateSnapshot({ posts: [first, { ...first, sourcePath: "copy" }] });
      }),
      /duplicate slug/,
    );
  });

  it("rejects a publishedOn that differs from the slug prefix", async () => {
    await assert.rejects(memory(post({ slug: "2024-01-02-a", publishedOn: "2024-01-03" })), /publishedOn.*2024-01-03/);
  });

  it("rejects an invalid slug or calendar date", async () => {
    await assert.rejects(memory(post({ slug: "2024-02-30-a" })), /calendar date/);
    await assert.rejects(memory(post({ slug: "Bad-Slug", publishedOn: "2024-01-01" })), /slug/);
  });

  for (const [field, value] of [
    ["title", "  "],
    ["title", " padded "],
    ["description", ""],
    ["statusNote", "\t"],
    ["markdown", "\n \n"],
  ] as const) {
    it(`rejects a blank or untrimmed ${field} (${JSON.stringify(value)})`, async () => {
      await assert.rejects(memory(post({ slug: "2024-01-02-a", [field]: value })), new RegExp(field));
    });
  }

  it("rejects an unknown locale or section", async () => {
    const base = post({ slug: "2024-01-02-a" });
    await assert.rejects(memory(Object.assign({}, base, { locale: "fr" })), /locale/);
    await assert.rejects(memory(Object.assign({}, base, { section: "drafts" })), /section/);
  });
});

describe("CLAIM-03 XML-safe source text", () => {
  for (const field of ["title", "description", "statusNote", "markdown"] as const) {
    for (const value of ["one\u0001two", "tab\u000Bvertical", "end￾", "lone\uD800surrogate"]) {
      it(`rejects the XML-illegal character in ${field} (${JSON.stringify(value)})`, async () => {
        await assert.rejects(
          memory(post({ slug: "2024-01-02-a", sourcePath: "memory:xml", [field]: value })),
          new RegExp(`memory:xml: ${field} contains a character that XML 1\\.0 forbids`),
        );
      });
    }
  }

  it("keeps tabs, newlines, and astral characters valid", async () => {
    const snapshot = await memory(post({ slug: "2024-01-02-a", markdown: "\nTab\there 𝕏 😀\n" }));
    assert.equal(snapshot.posts.length, 1);
  });

  it("rejects a control character that arrives through the file adapter", async () => {
    await assert.rejects(
      withPostsDir({ "2024-01-02-a.md": '---\ntitle: "one\\u0001two"\n---\n\nBody.\n' }, (postsDir) =>
        loadSnapshot(new FileContentSource({ postsDir })),
      ),
      /2024-01-02-a\.md: invalid frontmatter: title: contains a character that XML 1\.0 forbids \(U\+0001\)/,
    );
  });

  it("rejects malformed UTF-8 with the file path instead of decoding it to U+FFFD", async () => {
    await assert.rejects(
      withPostsDir({}, async (postsDir) => {
        await writeFile(
          join(postsDir, "2024-01-02-a.md"),
          Buffer.concat([Buffer.from("---\ntitle: Bad\n---\n\nBroken "), Buffer.from([0xff]), Buffer.from("\n")]),
        );
        return new FileContentSource({ postsDir }).load();
      }),
      /2024-01-02-a\.md: must be valid UTF-8/,
    );
  });
});

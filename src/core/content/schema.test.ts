import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FileContentSource } from "./file-source.ts";
import { withPostsDir } from "./test-helpers.ts";

const NAME = "2024-01-02-sample.md";

async function load(source: string, name = NAME) {
  return withPostsDir({ [name]: source }, (postsDir) => new FileContentSource({ postsDir }).load());
}

async function rejects(source: string, pattern: RegExp) {
  await assert.rejects(load(source), (error: Error) => {
    assert.match(error.message, new RegExp(`posts/${NAME.replaceAll(".", "\\.")}`));
    assert.match(error.message, pattern);
    return true;
  });
}

describe("CLAIM-01 frontmatter schema", () => {
  it("accepts every optional field and preserves values", async () => {
    const snapshot = await load(
      '---\ntitle: "  Hello  "\ndescription: Summary\nsection: notes\nstatusNote: Outdated\n---\n\nBody\n',
    );
    const [p] = snapshot.posts;
    assert.ok(p);
    assert.equal(p.title, "Hello");
    assert.equal(p.description, "Summary");
    assert.equal(p.section, "notes");
    assert.equal(p.statusNote, "Outdated");
  });

  it("defaults section to articles and leaves optional fields absent", async () => {
    const [p] = (await load("---\ntitle: Hello\n---\nBody\n")).posts;
    assert.ok(p);
    assert.equal(p.section, "articles");
    assert.equal("description" in p, false);
    assert.equal("statusNote" in p, false);
  });

  it("rejects unknown keys such as tags", async () => {
    await rejects("---\ntitle: Hello\ntags: [a]\n---\nBody\n", /tags/);
  });

  it("rejects a missing title", async () => {
    await rejects("---\ndescription: x\n---\nBody\n", /title/);
  });

  it("rejects a blank title", async () => {
    await rejects('---\ntitle: "   "\n---\nBody\n', /title/);
  });

  for (const section of ["drafts", "writing", "archive"]) {
    it(`rejects section ${section}`, async () => {
      await rejects(`---\ntitle: Hello\nsection: ${section}\n---\nBody\n`, /section/);
    });
  }

  it("rejects a blank optional description", async () => {
    await rejects('---\ntitle: Hello\ndescription: " "\n---\nBody\n', /description/);
  });

  for (const field of ["title", "description", "statusNote"]) {
    it(`rejects an XML-illegal control before trimming ${field}`, async () => {
      const title = field === "title" ? "" : "title: Hello\n";
      await rejects(
        `---\n${title}${field}: "\\x0BEarly"\n---\nBody\n`,
        new RegExp(`${field}: .*XML 1\\.0 forbids.*U\\+000B`),
      );
    });
  }

  it("rejects duplicate YAML keys", async () => {
    await rejects("---\ntitle: One\ntitle: Two\n---\nBody\n", /unique|duplicate/i);
  });

  it("rejects a file without frontmatter delimiters", async () => {
    await rejects("title: Hello\n\nBody\n", /frontmatter/i);
  });

  it("rejects CRLF line endings and a BOM", async () => {
    await rejects("---\r\ntitle: Hello\r\n---\r\nBody\r\n", /LF/);
    await rejects("﻿---\ntitle: Hello\n---\nBody\n", /BOM/);
  });
});

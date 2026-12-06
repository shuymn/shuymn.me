import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { SITE, distDir, newestFirst, readSourcePosts } from "./helpers.ts";

describe("CLAIM-15 llms.txt", () => {
  const text = readFileSync(join(distDir, "llms.txt"), "utf8");
  const links = [...text.matchAll(/^- \[(.+)\]\((\S+)\): (.+)$/gm)].map((m) => ({
    title: m[1],
    url: m[2] ?? "",
    description: m[3],
  }));

  it("starts with the llms.txt title and summary", () => {
    assert.match(text, /^# shuymn\.me\n\n> .+\n/);
    assert.match(text, /^## Writing$/m);
  });

  it("links exactly the Main posts' .md URLs with their descriptions", () => {
    const main = newestFirst(readSourcePosts().filter((p) => !p.archive));
    assert.deepEqual(
      links.map((l) => l.url),
      main.map((p) => `${SITE}/posts/${p.slug}.md`),
    );
    for (const link of links) {
      const file = join(distDir, new URL(link.url).pathname);
      assert.ok(existsSync(file), link.url);
      const md = readFileSync(file, "utf8");
      const frontmatter = parse(md.slice(4, md.indexOf("\n---\n", 4)));
      assert.equal(link.description, frontmatter.description);
      assert.equal(link.title, frontmatter.title);
    }
  });
});

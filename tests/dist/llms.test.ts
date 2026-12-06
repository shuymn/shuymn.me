import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { toString } from "mdast-util-to-string";
import { parse } from "yaml";
import { parseMarkdown } from "../../src/core/markdown/parse.ts";
import { SITE, buildFixture, distDir, newestFirst, readSourcePosts, type Fixture } from "./helpers.ts";

type Entry = { readonly title: string; readonly url: string; readonly description: string };

function sections(text: string): Map<string, Entry[]> {
  const result = new Map<string, Entry[]>();
  let current = "";
  for (const node of parseMarkdown(text).children) {
    if (node.type === "heading" && node.depth === 2) current = toString(node);
    if (node.type !== "list") continue;
    const entries = node.children.map((item) => {
      const [paragraph, ...others] = item.children;
      assert.ok(paragraph?.type === "paragraph" && others.length === 0, toString(item));
      const [link, ...rest] = paragraph.children;
      assert.ok(link?.type === "link", toString(paragraph));
      const tail = toString({ ...paragraph, children: rest });
      assert.ok(tail.startsWith(": "), tail);
      return { title: toString(link), url: link.url, description: tail.slice(2) };
    });
    result.set(current, [...(result.get(current) ?? []), ...entries]);
  }
  return result;
}

function frontmatterOf(dir: string, url: string): { title: string; description: string } {
  const file = join(dir, new URL(url).pathname);
  assert.ok(existsSync(file), url);
  const md = readFileSync(file, "utf8");
  return parse(md.slice(4, md.indexOf("\n---\n", 4)));
}

describe("CLAIM-15 llms.txt", () => {
  const text = readFileSync(join(distDir, "llms.txt"), "utf8");

  it("starts with the llms.txt title and summary", () => {
    assert.match(text, /^# shuymn\.me\n\n> .+\n/);
    assert.match(text, /^## Articles$/m);
  });

  it("links exactly the Articles' .md URLs with their titles and descriptions", () => {
    const main = newestFirst(readSourcePosts().filter((p) => !p.notes));
    const parsed = sections(text);
    assert.deepEqual([...parsed.keys()], ["Articles"]);
    const entries = parsed.get("Articles") ?? [];
    assert.deepEqual(
      entries.map((e) => e.url),
      main.map((p) => `${SITE}/posts/${p.slug}.md`),
    );
    for (const entry of entries) {
      const frontmatter = frontmatterOf(distDir, entry.url);
      assert.equal(entry.title, frontmatter.title);
      assert.equal(entry.description, frontmatter.description);
    }
  });
});

describe("CLAIM-15 llms.txt with link-label syntax, multiline descriptions, and EN posts", () => {
  let fixture: Fixture | undefined;

  before(async () => {
    fixture = await buildFixture("llms", {
      "2024-04-24-review-fixture.md":
        '---\ntitle: "A ] B"\ndescription: |-\n  First line.\n  Second line.\n---\n\nBody.\n',
      "2024-04-20-note.md": '---\ntitle: "A note"\nsection: notes\n---\n\nBody.\n',
      "en/2024-04-25-english.md":
        '---\ntitle: "[EN] *star* post"\ndescription: |-\n  English line one.\n  English line two.\n---\n\nBody.\n',
      "en/2024-04-21-english-note.md": '---\ntitle: "An English note"\nsection: notes\n---\n\nEnglish body.\n',
    });
  });

  after(async () => {
    if (fixture) await rm(fixture.root, { recursive: true, force: true });
  });

  it("parses into exact labels, URLs, and single-line descriptions for JA and EN", () => {
    assert.ok(fixture);
    const parsed = sections(readFileSync(join(fixture.out, "llms.txt"), "utf8"));
    assert.deepEqual(Object.fromEntries(parsed), {
      Articles: [
        {
          title: "A ] B",
          url: `${SITE}/posts/2024-04-24-review-fixture.md`,
          description: "First line. Second line.",
        },
      ],
      English: [
        {
          title: "[EN] *star* post",
          url: `${SITE}/en/posts/2024-04-25-english.md`,
          description: "English line one. English line two.",
        },
      ],
    });
    for (const entry of [...parsed.values()].flat()) {
      assert.equal(frontmatterOf(fixture.out, entry.url).title, entry.title);
    }
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toString } from "mdast-util-to-string";
import { parseMarkdown } from "../markdown/parse.ts";
import { llmsEntry } from "./files.ts";

function parseEntry(line: string): { label: string; url: string; rest: string } {
  const tree = parseMarkdown(`${line}\n`);
  assert.equal(tree.children.length, 1, line);
  const [list] = tree.children;
  assert.ok(list?.type === "list" && list.children.length === 1, line);
  const [paragraph] = list.children[0]?.children ?? [];
  assert.ok(paragraph?.type === "paragraph", line);
  const [link, ...rest] = paragraph.children;
  assert.ok(link?.type === "link", line);
  return { label: toString(link), url: link.url, rest: toString({ ...paragraph, children: rest }) };
}

describe("CLAIM-15 llms.txt entries", () => {
  it("escapes link-label syntax so the parsed label equals the title", () => {
    for (const title of ["A ] B", "[draft] notes", "back\\slash", "*not* _emphasis_ `code`", "a <b> & c ~~d~~"]) {
      const url = "https://shuymn.me/posts/2026-04-24-review-fixture.md";
      const parsed = parseEntry(llmsEntry({ title, url, description: "Plain." }));
      assert.equal(parsed.label, title);
      assert.equal(parsed.url, url);
      assert.equal(parsed.rest, ": Plain.");
    }
  });

  it("collapses multiline titles and descriptions into one list item", () => {
    const entry = llmsEntry({
      title: "Two\nlines",
      url: "https://shuymn.me/en/posts/2026-04-24-x.md",
      description: "First line.\nSecond line.\n\n  Third\tline.",
    });
    assert.equal(entry.includes("\n"), false);
    assert.deepEqual(parseEntry(entry), {
      label: "Two lines",
      url: "https://shuymn.me/en/posts/2026-04-24-x.md",
      rest: ": First line. Second line. Third line.",
    });
  });

  it("preserves literal inline Markdown and entities in descriptions", () => {
    const description = "*text* &copy; [label](https://example.com) ![image](https://example.com/image.png)";
    const url = "https://shuymn.me/posts/2026-04-24-review-fixture.md";
    const entry = llmsEntry({ title: "Example", url, description });
    assert.deepEqual(parseEntry(entry), { label: "Example", url, rest: `: ${description}` });
  });
});

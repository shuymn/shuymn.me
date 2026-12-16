import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromHtml } from "hast-util-from-html";
import { select, selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { renderMarkdown } from "./render.ts";
import { corpusPost } from "./test-corpus.ts";

function figures(html: string) {
  return selectAll("figure.code-block", fromHtml(html, { fragment: true }));
}

describe("CLAIM-09 page code blocks", () => {
  it("highlights both real bash blocks with dual-theme variables and accessible chrome", async () => {
    const p = await corpusPost("2021-09-29-alt-docker-for-mac");
    const sources = [...p.markdown.matchAll(/```bash\n([\s\S]*?)\n```/g)].map((m) => m[1]);
    const blocks = figures((await renderMarkdown(p.markdown, "page")).html);
    assert.equal(blocks.length, 2);
    blocks.forEach((figure, index) => {
      assert.equal(toString(select(".code-lang", figure) ?? figure), "bash");
      const button = select("button.copy-button", figure);
      assert.ok(button);
      assert.equal(button.properties["type"], "button");
      assert.equal(button.properties["hidden"], true);
      assert.equal(button.properties["disabled"], undefined);
      assert.equal(button.properties["ariaLive"], undefined);
      assert.equal(button.properties["ariaLabel"], undefined);
      assert.equal(toString(button), `Copy bash code ${index + 1}`);
      assert.equal(button.children[0]?.type === "text" && button.children[0].value, "Copy");
      assert.equal(selectAll(".copy-button > :not(.sr-only)", figure).length, 0);
      const status = select(".code-copy-status", figure);
      assert.ok(status);
      assert.equal(status.properties["role"], "status");
      assert.equal(toString(status), "");
      assert.equal(selectAll("button [role], button [aria-live]", figure).length, 0);
      const pre = select("pre", figure);
      assert.ok(pre);
      assert.equal(pre.properties["tabIndex"], 0);
      assert.equal(pre.properties["role"], "region");
      assert.equal(pre.properties["ariaLabel"], "bash code");
      assert.equal(pre.properties["style"], undefined);
      const code = select("pre > code", figure);
      assert.ok(code);
      assert.equal(toString(code), sources[index]);
      const styled = selectAll("span[style]", code).map((s) => String(s.properties["style"]));
      assert.ok(styled.length > 0);
      for (const style of styled) assert.match(style, /^--shiki-light:#[0-9A-F]{6};--shiki-dark:#[0-9A-F]{6}$/i);
    });
  });

  it("highlights toml blocks with dual-theme variables and distinct token colors", async () => {
    const source = ["```toml", "schema_version = 2", "", "[[module]]", 'name = "node"', "```", ""].join("\n");
    const [figure] = figures((await renderMarkdown(source, "page")).html);
    assert.ok(figure);
    assert.equal(toString(select(".code-lang", figure) ?? figure), "toml");
    const code = select("pre > code", figure);
    assert.ok(code);
    const styled = selectAll("span[style]", code).map((s) => String(s.properties["style"]));
    assert.ok(styled.length > 0);
    for (const style of styled) assert.match(style, /^--shiki-light:#[0-9A-F]{6};--shiki-dark:#[0-9A-F]{6}$/i);
    assert.ok(
      new Set(styled).size >= 2,
      `expected distinct token colors for toml, got ${[...new Set(styled)].join(",")}`,
    );
  });

  it("renders unknown and missing languages as plain text with their label", async () => {
    const { html } = await renderMarkdown("```mermaid\ngraph TD; A-->B\n```\n\n```\nplain <text>\n```\n", "page");
    const [mermaid, plain] = figures(html);
    assert.ok(mermaid && plain);
    assert.equal(toString(select(".code-lang", mermaid) ?? mermaid), "mermaid");
    assert.equal(select("pre", mermaid)?.properties["ariaLabel"], "mermaid code");
    assert.equal(toString(select("code", mermaid) ?? mermaid), "graph TD; A-->B");
    assert.equal(toString(select(".code-lang", plain) ?? plain), "text");
    assert.equal(toString(select("code", plain) ?? plain), "plain <text>");
    assert.equal(toString(select("button", mermaid) ?? mermaid), "Copy mermaid code");
    assert.equal(toString(select("button", plain) ?? plain), "Copy text code");
  });
});

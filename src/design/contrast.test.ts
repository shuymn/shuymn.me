import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderMarkdown } from "../core/markdown/render.ts";
import { contrastRatio } from "./contrast.ts";
import { themeForegrounds, shikiThemes } from "./shiki-themes.ts";
import { backgroundTokens, colors, nonTextTokens, textTokens } from "./tokens.ts";

const modes = ["light", "dark"] as const;

describe("CLAIM-25 contrast", () => {
  it("computes the WCAG ratio for black on white", () => {
    assert.equal(contrastRatio("#000000", "#FFFFFF"), 21);
  });

  it("includes article body text in the contrast matrix", () => {
    assert.ok(new Set<string>(textTokens).has("text-body"));
  });

  for (const mode of modes) {
    it(`keeps every text token at >= 4.5:1 on every background (${mode})`, () => {
      for (const text of textTokens) {
        for (const bg of backgroundTokens) {
          const ratio = contrastRatio(colors[text][mode], colors[bg][mode]);
          assert.ok(ratio >= 4.5, `${text} on ${bg} (${mode}) is ${ratio.toFixed(2)}`);
        }
      }
    });

    it(`keeps border-strong and focus-ring at >= 3:1 on every background (${mode})`, () => {
      for (const token of nonTextTokens) {
        for (const bg of backgroundTokens) {
          const ratio = contrastRatio(colors[token][mode], colors[bg][mode]);
          assert.ok(ratio >= 3, `${token} on ${bg} (${mode}) is ${ratio.toFixed(2)}`);
        }
      }
    });

    it(`keeps every Shiki theme foreground at >= 4.5:1 on every background (${mode})`, () => {
      const foregrounds = themeForegrounds(shikiThemes[mode]);
      assert.ok(foregrounds.length >= 3);
      for (const fg of foregrounds) {
        for (const bg of backgroundTokens) {
          const ratio = contrastRatio(fg, colors[bg][mode]);
          assert.ok(ratio >= 4.5, `${fg} on ${bg} (${mode}) is ${ratio.toFixed(2)}`);
        }
      }
    });
  }

  it("keeps the colors Shiki actually emits for real bash code at >= 4.5:1 in both modes", async () => {
    const source = [
      "```bash",
      "# install the runtime",
      'brew install --cask "rancher" && echo $HOME 42',
      "```",
      "",
    ].join("\n");
    const { html } = await renderMarkdown(source, "page");
    const emitted = { light: new Set<string>(), dark: new Set<string>() };
    for (const match of html.matchAll(/--shiki-(light|dark):(#[0-9A-Fa-f]{6})/g)) {
      const color = match[2];
      if (color !== undefined) emitted[match[1] === "dark" ? "dark" : "light"].add(color);
    }
    for (const mode of modes) {
      assert.ok(emitted[mode].size >= 3, `expected several ${mode} token colors, got ${[...emitted[mode]].join(",")}`);
      for (const fg of emitted[mode]) {
        for (const bg of backgroundTokens) {
          assert.ok(contrastRatio(fg, colors[bg][mode]) >= 4.5, `${fg} on ${bg} (${mode})`);
        }
      }
    }
  });
});

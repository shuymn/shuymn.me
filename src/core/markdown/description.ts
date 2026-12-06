import { toString } from "mdast-util-to-string";
import { visit } from "unist-util-visit";
import { parseMarkdown } from "./parse.ts";

export const DESCRIPTION_MAX_GRAPHEMES = 120;
const ELLIPSIS = "…";
const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

export type DescriptionSource = {
  readonly markdown: string;
  readonly title: string;
  readonly description?: string;
};

export function truncateGraphemes(text: string, max: number): string {
  const graphemes = Array.from(segmenter.segment(text), (s) => s.segment);
  return graphemes.length <= max ? text : `${graphemes.slice(0, max - 1).join("")}${ELLIPSIS}`;
}

export function extractDescription(source: DescriptionSource): string {
  if (source.description !== undefined) return source.description;
  for (const node of parseMarkdown(source.markdown).children) {
    if (node.type !== "paragraph") continue;
    visit(node, "break", (_, index, parent) => {
      if (parent && index !== undefined) parent.children[index] = { type: "text", value: " " };
    });
    const text = toString(node, { includeImageAlt: false, includeHtml: false }).replace(/\s+/g, " ").trim();
    if (text.length > 0) return truncateGraphemes(text, DESCRIPTION_MAX_GRAPHEMES);
  }
  return source.title;
}

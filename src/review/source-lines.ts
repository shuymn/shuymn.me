import type { Content, Root } from "mdast";
import { toString as mdastToString } from "mdast-util-to-string";
import { parseMarkdown } from "../core/markdown/parse.ts";
import type { SourceLineRange, TextQuote } from "./types.ts";

const FRONTMATTER_OPEN = "---\n";
const FRONTMATTER_CLOSE = "\n---\n";
const FENCE_LINE = /^\s*(?:>\s*)*(?:`{3,}|~{3,})/;

type RawChar = {
  readonly char: string;
  readonly line: number;
  readonly heading: string | undefined;
  readonly isSep: boolean;
};

type NormalizedStream = {
  readonly text: string;
  readonly chars: readonly RawChar[];
};

export function stripFrontmatterWithLineOffset(
  rawFile: string,
): { readonly body: string; readonly lineOffset: number } | undefined {
  if (!rawFile.startsWith(FRONTMATTER_OPEN)) return undefined;
  const closeIdx = rawFile.indexOf(FRONTMATTER_CLOSE, FRONTMATTER_OPEN.length - 1);
  if (closeIdx === -1) return undefined;
  const header = rawFile.slice(0, closeIdx + FRONTMATTER_CLOSE.length);
  let lineOffset = 0;
  for (let i = 0; i < header.length; i++) {
    if (header.charCodeAt(i) === 10) lineOffset++;
  }
  return { body: rawFile.slice(header.length), lineOffset };
}

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function normalizeContext(input: string): string {
  return input.replace(/\s+/g, " ");
}

function pushTextWithLines(out: RawChar[], value: string, startLine: number, heading: string | undefined): void {
  const lines = value.split("\n");
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineText = lines[lineIdx] ?? "";
    const lineNum = startLine + lineIdx;
    for (let i = 0; i < lineText.length; i++) {
      out.push({ char: lineText[i] ?? "", line: lineNum, heading, isSep: false });
    }
    if (lineIdx < lines.length - 1) {
      out.push({ char: " ", line: lineNum, heading, isSep: false });
    }
  }
}

function collectRawChars(
  root: Root,
  bodyLines: readonly string[],
  lineOffset: number,
  includeBlockSeps: boolean,
): RawChar[] {
  const out: RawChar[] = [];
  let currentHeading: string | undefined;

  const pushSep = () => {
    if (!includeBlockSeps || out.length === 0) return;
    out.push({ char: " ", line: 0, heading: currentHeading, isSep: true });
  };

  const visit = (node: Content): void => {
    switch (node.type) {
      case "image":
      case "imageReference":
      case "definition":
      case "html":
      case "thematicBreak":
      case "yaml":
        return;

      case "heading": {
        pushSep();
        if (node.depth <= 4) {
          currentHeading = normalizeWhitespace(mdastToString(node));
        }
        for (const child of node.children) visit(child);
        return;
      }

      case "paragraph":
      case "tableRow":
      case "tableCell": {
        pushSep();
        for (const child of node.children) visit(child);
        return;
      }

      case "blockquote":
      case "list":
      case "listItem":
      case "table":
      case "footnoteDefinition":
      case "emphasis":
      case "strong":
      case "delete":
      case "link":
      case "linkReference": {
        for (const child of node.children) visit(child);
        return;
      }

      case "text":
      case "inlineCode": {
        const startLine = (node.position?.start.line ?? 1) + lineOffset;
        pushTextWithLines(out, node.value, startLine, currentHeading);
        return;
      }

      case "code": {
        pushSep();
        const bodyStartLine = node.position?.start.line ?? 1;
        const opener = bodyLines[bodyStartLine - 1] ?? "";
        const contentStartLine = bodyStartLine + (FENCE_LINE.test(opener) ? 1 : 0) + lineOffset;
        pushTextWithLines(out, node.value, contentStartLine, currentHeading);
        return;
      }

      case "break": {
        const startLine = (node.position?.start.line ?? 1) + lineOffset;
        out.push({ char: " ", line: startLine, heading: currentHeading, isSep: false });
        return;
      }

      case "footnoteReference": {
        return;
      }
    }
  };

  for (const child of root.children) {
    visit(child);
  }
  return out;
}

function buildNormalizedStream(rawChars: readonly RawChar[]): NormalizedStream {
  const chars: RawChar[] = [];
  let text = "";
  let prevWasSpace = true;

  for (const entry of rawChars) {
    if (/\s/.test(entry.char)) {
      if (!prevWasSpace) {
        chars.push({ ...entry, char: " " });
        text += " ";
        prevWasSpace = true;
      }
    } else {
      chars.push(entry);
      text += entry.char;
      prevWasSpace = false;
    }
  }

  while (chars.length > 0 && chars.at(-1)?.char === " ") {
    chars.pop();
    text = text.slice(0, -1);
  }

  return { text, chars };
}

function matchInStream(stream: NormalizedStream, quote: TextQuote, heading?: string): SourceLineRange | undefined {
  const exact = normalizeWhitespace(quote.exact);
  if (exact.length === 0) return undefined;

  const starts: number[] = [];
  let cursor = 0;
  while (cursor <= stream.text.length - exact.length) {
    const idx = stream.text.indexOf(exact, cursor);
    if (idx === -1) break;
    starts.push(idx);
    cursor = idx + 1;
  }

  if (starts.length === 0) return undefined;

  let candidates = starts;
  if (candidates.length > 1) {
    const normPrefix = normalizeContext(quote.prefix);
    const normSuffix = normalizeContext(quote.suffix);
    const hasPrefix = normPrefix.trim().length > 0;
    const hasSuffix = normSuffix.trim().length > 0;
    const matchesPrefix = (idx: number): boolean => {
      const before = stream.text.slice(0, idx);
      return before.endsWith(normPrefix) || before.trimEnd().endsWith(normPrefix.trim());
    };
    const matchesSuffix = (idx: number): boolean => {
      const after = stream.text.slice(idx + exact.length);
      return after.startsWith(normSuffix) || after.trimStart().startsWith(normSuffix.trim());
    };

    if (hasPrefix || hasSuffix) {
      const both = candidates.filter((idx) => (!hasPrefix || matchesPrefix(idx)) && (!hasSuffix || matchesSuffix(idx)));
      if (both.length > 0) {
        candidates = both;
      } else if (hasPrefix && hasSuffix) {
        // One side may spill into page chrome outside the Markdown body (e.g., article header/TOC/footer).
        const byPrefix = candidates.filter(matchesPrefix);
        const bySuffix = candidates.filter(matchesSuffix);
        if (byPrefix.length > 0 && bySuffix.length === 0) {
          candidates = byPrefix;
        } else if (bySuffix.length > 0 && byPrefix.length === 0) {
          candidates = bySuffix;
        } else {
          candidates = [];
        }
      } else {
        candidates = [];
      }
    }
  }

  if (candidates.length > 1 && heading !== undefined) {
    const normHeading = normalizeWhitespace(heading);
    if (normHeading.length > 0) {
      candidates = candidates.filter((idx) => {
        for (let i = idx; i < idx + exact.length; i++) {
          const ch = stream.chars[i];
          if (ch && !ch.isSep) {
            return ch.heading === normHeading;
          }
        }
        return false;
      });
    }
  }

  if (candidates.length !== 1) return undefined;
  const matchStart = candidates[0]!;
  let startLine = Number.POSITIVE_INFINITY;
  let endLine = 0;
  for (let i = matchStart; i < matchStart + exact.length; i++) {
    const ch = stream.chars[i];
    if (ch && !ch.isSep && ch.line > 0) {
      if (ch.line < startLine) startLine = ch.line;
      if (ch.line > endLine) endLine = ch.line;
    }
  }
  if (!Number.isFinite(startLine) || endLine < startLine) return undefined;
  return { startLine, endLine };
}

export function findSourceLineRange(options: {
  readonly rawFile: string;
  readonly quote: TextQuote;
  readonly heading?: string;
}): SourceLineRange | undefined {
  const stripped = stripFrontmatterWithLineOffset(options.rawFile);
  if (!stripped) return undefined;
  const root = parseMarkdown(stripped.body);
  const bodyLines = stripped.body.split("\n");

  const withSeps = buildNormalizedStream(collectRawChars(root, bodyLines, stripped.lineOffset, true));
  const match = matchInStream(withSeps, options.quote, options.heading);
  if (match) return match;

  // Fallback for selections crossing adjacent HTML blocks without intervening whitespace.
  const exact = normalizeWhitespace(options.quote.exact);
  if (exact.length > 0 && !withSeps.text.includes(exact)) {
    const withoutSeps = buildNormalizedStream(collectRawChars(root, bodyLines, stripped.lineOffset, false));
    return matchInStream(withoutSeps, options.quote, options.heading);
  }
  return undefined;
}

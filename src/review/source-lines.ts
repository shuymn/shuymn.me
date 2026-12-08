import type { Content, FootnoteDefinition, Root } from "mdast";
import { toString as mdastToString } from "mdast-util-to-string";
import { parseMarkdown } from "../core/markdown/parse.ts";
import type { SourceLineRange, TextQuote } from "./types.ts";

type NodePosition = NonNullable<Content["position"]>;

const FRONTMATTER_OPEN = "---\n";
const FRONTMATTER_CLOSE = "\n---\n";
const FENCE_OPENER = /^[ \t]*(?:`{3,}|~{3,})/;
const HTML_ENTITY = /^&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);/i;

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

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function offsetToBodyLine(lineStarts: readonly number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((lineStarts[mid] ?? 0) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function normalizeContext(input: string): string {
  return input.replace(/\s+/g, " ");
}

function pushNodeTextWithPosition(
  out: RawChar[],
  body: string,
  lineStarts: readonly number[],
  lineOffset: number,
  value: string,
  position: NodePosition | undefined,
  heading: string | undefined,
): void {
  const startLine = (position?.start.line ?? 1) + lineOffset;
  const endLine = (position?.end.line ?? position?.start.line ?? 1) + lineOffset;
  const startOffset = position?.start.offset;
  const endOffset = position?.end.offset;

  if (startLine === endLine || startOffset === undefined || endOffset === undefined) {
    for (let i = 0; i < value.length; i++) {
      const ch = value[i] ?? "";
      out.push({ char: /\s/.test(ch) ? " " : ch, line: startLine, heading, isSep: false });
    }
    return;
  }

  const rawSlice = body.slice(startOffset, endOffset);
  let rawCursor = 0;

  for (let i = 0; i < value.length; i++) {
    const ch = value[i] ?? "";
    const emitChar = /\s/.test(ch) ? " " : ch;

    if (rawCursor < rawSlice.length && rawSlice[rawCursor] === ch) {
      const line = offsetToBodyLine(lineStarts, startOffset + rawCursor) + lineOffset;
      out.push({ char: emitChar, line, heading, isSep: false });
      rawCursor++;
      continue;
    }

    if (rawCursor + 1 < rawSlice.length && rawSlice[rawCursor] === "\\" && rawSlice[rawCursor + 1] === ch) {
      const line = offsetToBodyLine(lineStarts, startOffset + rawCursor + 1) + lineOffset;
      out.push({ char: emitChar, line, heading, isSep: false });
      rawCursor += 2;
      continue;
    }

    if (rawCursor < rawSlice.length && rawSlice[rawCursor] === "&") {
      const entity = HTML_ENTITY.exec(rawSlice.slice(rawCursor));
      if (entity) {
        const line = offsetToBodyLine(lineStarts, startOffset + rawCursor) + lineOffset;
        out.push({ char: emitChar, line, heading, isSep: false });
        rawCursor += entity[0].length;
        continue;
      }
    }

    const found = rawSlice.indexOf(ch, rawCursor);
    if (found !== -1) {
      const line = offsetToBodyLine(lineStarts, startOffset + found) + lineOffset;
      out.push({ char: emitChar, line, heading, isSep: false });
      rawCursor = found + 1;
    } else {
      const clamped = Math.min(rawCursor, Math.max(0, rawSlice.length - 1));
      const line = offsetToBodyLine(lineStarts, startOffset + clamped) + lineOffset;
      out.push({ char: emitChar, line, heading, isSep: false });
    }
  }
}

function pushCodeBlockWithPosition(
  out: RawChar[],
  body: string,
  lineOffset: number,
  value: string,
  position: NodePosition | undefined,
  heading: string | undefined,
): void {
  const baseLine = (position?.start.line ?? 1) + lineOffset;
  const startOffset = position?.start.offset;
  const endOffset = position?.end.offset;
  const codeLines = value.split("\n");

  if (startOffset === undefined || endOffset === undefined) {
    for (let i = 0; i < codeLines.length; i++) {
      const lineText = codeLines[i] ?? "";
      const lineNum = baseLine + i;
      for (let j = 0; j < lineText.length; j++) {
        out.push({ char: lineText[j] ?? "", line: lineNum, heading, isSep: false });
      }
      if (i < codeLines.length - 1) out.push({ char: " ", line: lineNum, heading, isSep: false });
    }
    return;
  }

  const rawSlice = body.slice(startOffset, endOffset);
  const rawLines = rawSlice.split("\n");
  let searchIdx = FENCE_OPENER.test(rawLines[0] ?? "") ? 1 : 0;

  for (let i = 0; i < codeLines.length; i++) {
    const codeLine = codeLines[i] ?? "";
    let matchedIdx = searchIdx;
    for (let k = searchIdx; k < rawLines.length; k++) {
      const candidate = rawLines[k] ?? "";
      if (codeLine.length === 0 ? candidate.trim().length === 0 : candidate.endsWith(codeLine)) {
        matchedIdx = k;
        break;
      }
    }
    const lineNum = baseLine + matchedIdx;
    searchIdx = matchedIdx + 1;
    for (let j = 0; j < codeLine.length; j++) {
      out.push({ char: codeLine[j] ?? "", line: lineNum, heading, isSep: false });
    }
    if (i < codeLines.length - 1) {
      out.push({ char: " ", line: lineNum, heading, isSep: false });
    }
  }
}

function collectRawChars(
  root: Root,
  body: string,
  lineStarts: readonly number[],
  lineOffset: number,
  includeBlockSeps: boolean,
): RawChar[] {
  const out: RawChar[] = [];
  let currentHeading: string | undefined;
  const footnoteOrder: string[] = [];
  const footnoteSeen = new Set<string>();
  const footnoteDefs = new Map<string, FootnoteDefinition>();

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

      case "footnoteReference": {
        const id = node.identifier.toLowerCase();
        if (!footnoteSeen.has(id)) {
          footnoteSeen.add(id);
          footnoteOrder.push(id);
        }
        return;
      }

      case "footnoteDefinition": {
        const id = node.identifier.toLowerCase();
        if (!footnoteDefs.has(id)) {
          footnoteDefs.set(id, node);
        }
        return;
      }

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
        pushNodeTextWithPosition(out, body, lineStarts, lineOffset, node.value, node.position, currentHeading);
        return;
      }

      case "code": {
        pushSep();
        pushCodeBlockWithPosition(out, body, lineOffset, node.value, node.position, currentHeading);
        return;
      }

      case "break": {
        const startLine = (node.position?.start.line ?? 1) + lineOffset;
        out.push({ char: " ", line: startLine, heading: currentHeading, isSep: false });
        return;
      }
    }
  };

  for (const child of root.children) {
    visit(child);
  }
  for (let i = 0; i < footnoteOrder.length; i++) {
    const def = footnoteDefs.get(footnoteOrder[i]!);
    if (!def) continue;
    for (const child of def.children) {
      visit(child);
    }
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

function isPrefixCompatible(beforeStream: string, rawPrefix: string): boolean {
  const p = normalizeContext(rawPrefix).trim();
  if (p.length === 0) return true;
  const before = beforeStream.trimEnd();
  if (before.endsWith(p)) return true;
  // Allow prefix to spill past the very start of the Markdown body (e.g. into <h1> / metadata / TOC).
  if (before.length === 0) return true;
  if (p.length > before.length && p.endsWith(before)) return true;
  return false;
}

function isSuffixCompatible(afterStream: string, rawSuffix: string): boolean {
  const s = normalizeContext(rawSuffix).trim();
  if (s.length === 0) return true;
  const after = afterStream.trimStart();
  if (after.startsWith(s)) return true;
  // Allow suffix to spill past the very end of the Markdown body (e.g. into article footer / post-nav).
  if (after.length === 0) return true;
  if (s.length > after.length && s.startsWith(after)) return true;
  return false;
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

  // Validate context compatibility even when only 1 exact match exists in body (prevents <h1>/date false matches).
  let candidates = starts.filter((idx) => {
    const before = stream.text.slice(0, idx);
    const after = stream.text.slice(idx + exact.length);
    return isPrefixCompatible(before, quote.prefix) && isSuffixCompatible(after, quote.suffix);
  });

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
  const lineStarts = buildLineStarts(stripped.body);

  const withSeps = buildNormalizedStream(collectRawChars(root, stripped.body, lineStarts, stripped.lineOffset, true));
  const match = matchInStream(withSeps, options.quote, options.heading);
  if (match) return match;

  // Fallback for selections crossing adjacent HTML blocks without intervening whitespace.
  const exact = normalizeWhitespace(options.quote.exact);
  if (exact.length > 0 && !withSeps.text.includes(exact)) {
    const withoutSeps = buildNormalizedStream(
      collectRawChars(root, stripped.body, lineStarts, stripped.lineOffset, false),
    );
    return matchInStream(withoutSeps, options.quote, options.heading);
  }
  return undefined;
}

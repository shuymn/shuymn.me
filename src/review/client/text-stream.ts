import type { TextOffsetRange, TextQuote } from "../types.ts";

export const DEFAULT_CONTEXT_LENGTH = 32;

export type TextSegmentInput<TNode = unknown> = {
  readonly node: TNode;
  readonly text: string;
};

export type TextSegment<TNode = unknown> = {
  readonly node: TNode;
  readonly text: string;
  readonly start: number;
  readonly end: number;
};

export type TextStream<TNode = unknown> = {
  readonly text: string;
  readonly segments: readonly TextSegment<TNode>[];
  readonly textHash: string;
};

export type SegmentSlice<TNode = unknown> = {
  readonly node: TNode;
  readonly start: number;
  readonly end: number;
};

export type CapturedTextAnchor = {
  readonly quote: TextQuote;
  readonly range: TextOffsetRange;
  readonly quoteAmbiguous: boolean;
  readonly textHash: string;
};

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

export function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (isHighSurrogate(code)) {
      if (i + 1 >= value.length || !isLowSurrogate(value.charCodeAt(i + 1))) return true;
      i++;
    } else if (isLowSurrogate(code)) {
      return true;
    }
  }
  return false;
}

export function computeTextHash(text: string): string {
  const mask = 0xffff_ffff_ffff_ffffn;
  let h1 = 0xcbf2_9ce4_8422_2325n;
  let h2 = 0x8422_2325_cbf2_9ce4n;
  const p1 = 0x0000_0100_0000_01b3n;
  const p2 = 0x0000_0100_0000_01f5n;
  for (let i = 0; i < text.length; i++) {
    const code = BigInt(text.charCodeAt(i));
    h1 = ((h1 ^ code) * p1) & mask;
    h2 = ((h2 ^ (code + BigInt(i & 0xff))) * p2) & mask;
  }
  return `${h1.toString(16).padStart(16, "0")}${h2.toString(16).padStart(16, "0")}-${text.length}`;
}

export function createTextStream<TNode>(inputs: readonly TextSegmentInput<TNode>[]): TextStream<TNode> {
  const segments: TextSegment<TNode>[] = [];
  let offset = 0;
  let text = "";
  for (const input of inputs) {
    if (input.text.length === 0) continue;
    const start = offset;
    const end = start + input.text.length;
    segments.push({ node: input.node, text: input.text, start, end });
    text += input.text;
    offset = end;
  }
  return { text, segments, textHash: computeTextHash(text) };
}

function slicePrefixSafe(fullText: string, startOffset: number, contextLength: number): string {
  if (contextLength <= 0 || startOffset <= 0) return "";
  let from = Math.max(0, startOffset - contextLength);
  if (from > 0 && isLowSurrogate(fullText.charCodeAt(from)) && isHighSurrogate(fullText.charCodeAt(from - 1))) {
    from += 1;
  }
  let to = startOffset;
  if (
    to > from &&
    to < fullText.length &&
    isHighSurrogate(fullText.charCodeAt(to - 1)) &&
    isLowSurrogate(fullText.charCodeAt(to))
  ) {
    to -= 1;
  }
  return from < to ? fullText.slice(from, to) : "";
}

function sliceSuffixSafe(fullText: string, endOffset: number, contextLength: number): string {
  if (contextLength <= 0 || endOffset >= fullText.length) return "";
  let from = endOffset;
  if (
    from > 0 &&
    from < fullText.length &&
    isLowSurrogate(fullText.charCodeAt(from)) &&
    isHighSurrogate(fullText.charCodeAt(from - 1))
  ) {
    from += 1;
  }
  let to = Math.min(fullText.length, endOffset + contextLength);
  if (
    to < fullText.length &&
    to > from &&
    isHighSurrogate(fullText.charCodeAt(to - 1)) &&
    isLowSurrogate(fullText.charCodeAt(to))
  ) {
    to -= 1;
  }
  return from < to ? fullText.slice(from, to) : "";
}

export function findQuoteMatches(fullText: string, quote: TextQuote): readonly TextOffsetRange[] {
  const { exact, prefix, suffix } = quote;
  if (exact.length === 0) return [];
  const matches: TextOffsetRange[] = [];
  let cursor = 0;
  while (cursor <= fullText.length - exact.length) {
    const idx = fullText.indexOf(exact, cursor);
    if (idx === -1) break;
    const end = idx + exact.length;
    const prefixOk =
      prefix.length === 0 || (idx >= prefix.length && fullText.slice(idx - prefix.length, idx) === prefix);
    const suffixOk =
      suffix.length === 0 ||
      (end + suffix.length <= fullText.length && fullText.slice(end, end + suffix.length) === suffix);
    if (prefixOk && suffixOk) {
      matches.push({ startOffset: idx, endOffset: end });
    }
    cursor = idx + 1;
  }
  return matches;
}

export function captureAnchorFromOffsets<TNode>(
  stream: TextStream<TNode>,
  startOffset: number,
  endOffset: number,
  contextLength = DEFAULT_CONTEXT_LENGTH,
): CapturedTextAnchor | null {
  if (
    !Number.isSafeInteger(startOffset) ||
    !Number.isSafeInteger(endOffset) ||
    startOffset < 0 ||
    endOffset <= startOffset ||
    endOffset > stream.text.length
  ) {
    return null;
  }
  if (
    startOffset > 0 &&
    isLowSurrogate(stream.text.charCodeAt(startOffset)) &&
    isHighSurrogate(stream.text.charCodeAt(startOffset - 1))
  ) {
    return null;
  }
  if (
    endOffset < stream.text.length &&
    isHighSurrogate(stream.text.charCodeAt(endOffset - 1)) &&
    isLowSurrogate(stream.text.charCodeAt(endOffset))
  ) {
    return null;
  }
  const exact = stream.text.slice(startOffset, endOffset);
  if (exact.trim().length === 0 || hasLoneSurrogate(exact)) return null;
  const prefix = slicePrefixSafe(stream.text, startOffset, contextLength);
  const suffix = sliceSuffixSafe(stream.text, endOffset, contextLength);
  const quote: TextQuote = { exact, prefix, suffix };
  const quoteAmbiguous = findQuoteMatches(stream.text, quote).length > 1;
  return {
    quote,
    range: { startOffset, endOffset },
    quoteAmbiguous,
    textHash: stream.textHash,
  };
}

export function resolveAnchorOffset<TNode>(
  stream: TextStream<TNode>,
  anchor: {
    readonly quote: TextQuote;
    readonly range: TextOffsetRange;
    readonly textHash: string;
    readonly quoteAmbiguous: boolean;
  },
): TextOffsetRange | null {
  if (stream.textHash === anchor.textHash) {
    const { startOffset, endOffset } = anchor.range;
    if (
      startOffset >= 0 &&
      endOffset > startOffset &&
      endOffset <= stream.text.length &&
      stream.text.slice(startOffset, endOffset) === anchor.quote.exact
    ) {
      return { startOffset, endOffset };
    }
    return null;
  }

  if (anchor.quoteAmbiguous) return null;
  const matches = findQuoteMatches(stream.text, anchor.quote);
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

export function mapOffsetsToSegments<TNode>(
  stream: TextStream<TNode>,
  range: TextOffsetRange,
): readonly SegmentSlice<TNode>[] {
  const slices: SegmentSlice<TNode>[] = [];
  for (const segment of stream.segments) {
    if (segment.end <= range.startOffset) continue;
    if (segment.start >= range.endOffset) break;
    const localStart = Math.max(0, range.startOffset - segment.start);
    const localEnd = Math.min(segment.text.length, range.endOffset - segment.start);
    if (localEnd > localStart) {
      slices.push({ node: segment.node, start: localStart, end: localEnd });
    }
  }
  return slices;
}

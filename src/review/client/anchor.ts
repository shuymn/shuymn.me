import { MAX_HEADING_LENGTH } from "../limits.ts";
import type { TextOffsetRange } from "../types.ts";
import {
  type CapturedTextAnchor,
  type TextStream,
  captureAnchorFromOffsets,
  createTextStream,
  mapOffsetsToSegments,
} from "./text-stream.ts";

const EXCLUDED_SELECTOR =
  "[hidden], .sr-only, button, .code-header, .code-copy-status, .heading-anchor, sup:has(> a[data-footnote-ref]), a[data-footnote-ref], script, style, .rv-root";

export type CapturedDomAnchor = CapturedTextAnchor & {
  readonly inProse: boolean;
  readonly heading?: string;
  readonly headingId?: string;
  readonly rect: DOMRect;
};

function clampTextSafe(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  let end = maxLength;
  const lastCode = value.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return value.slice(0, end).trimEnd();
}

export function buildMainTextStream(mainEl: HTMLElement): TextStream<Text> {
  const inputs: { readonly node: Text; readonly text: string }[] = [];
  const walker = document.createTreeWalker(mainEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!(node instanceof Text) || node.data.length === 0) return NodeFilter.FILTER_SKIP;
      if (node.parentElement?.closest(EXCLUDED_SELECTOR)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let current = walker.nextNode();
  while (current !== null) {
    if (current instanceof Text) {
      inputs.push({ node: current, text: current.data });
    }
    current = walker.nextNode();
  }
  return createTextStream(inputs);
}

function findNearestPrecedingHeading(
  mainEl: HTMLElement,
  anchorNode: Node,
): { readonly heading?: string; readonly headingId?: string } {
  const headings = mainEl.querySelectorAll<HTMLElement>("h1, h2, h3, h4");
  let nearest: HTMLElement | undefined;
  for (const heading of headings) {
    if (heading.closest(EXCLUDED_SELECTOR)) continue;
    const pos = heading.compareDocumentPosition(anchorNode);
    const isBeforeOrInside =
      heading === anchorNode ||
      (pos & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 ||
      (pos & Node.DOCUMENT_POSITION_CONTAINED_BY) !== 0;
    if (isBeforeOrInside) {
      nearest = heading;
    } else {
      break;
    }
  }
  if (!nearest) return {};
  const clone = nearest.cloneNode(true);
  if (clone instanceof HTMLElement) {
    for (const excluded of clone.querySelectorAll(".sr-only, .heading-anchor")) {
      excluded.remove();
    }
  }
  const text = clampTextSafe((clone.textContent ?? "").replace(/\s+/g, " ").trim(), MAX_HEADING_LENGTH);
  const rawId = nearest.id.trim();
  const id = rawId.length <= MAX_HEADING_LENGTH ? rawId : "";
  return {
    ...(text.length > 0 ? { heading: text } : {}),
    ...(id.length > 0 ? { headingId: id } : {}),
  };
}

function getSelectionRect(range: Range): DOMRect {
  const rect = range.getBoundingClientRect();
  if (rect.width > 0 || rect.height > 0) return rect;
  const rects = range.getClientRects();
  return rects[0] ?? rect;
}

export function captureSelectionAnchor(
  mainEl: HTMLElement,
  stream: TextStream<Text>,
  selection: Selection | null,
): CapturedDomAnchor | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const domRange = selection.getRangeAt(0);
  if (domRange.collapsed) return null;
  if (!mainEl.contains(domRange.commonAncestorContainer)) return null;

  const segRange = document.createRange();
  let streamStart = Number.POSITIVE_INFINITY;
  let streamEnd = -1;
  let firstNode: Text | undefined;
  let lastNode: Text | undefined;

  for (const seg of stream.segments) {
    segRange.selectNodeContents(seg.node);
    // domRange.end <= segRange.start -> seg is completely at or after domRange
    if (domRange.compareBoundaryPoints(Range.START_TO_END, segRange) <= 0) break;
    // domRange.start >= segRange.end -> seg is completely at or before domRange
    if (domRange.compareBoundaryPoints(Range.END_TO_START, segRange) >= 0) continue;

    const localStart = seg.node === domRange.startContainer ? domRange.startOffset : 0;
    const localEnd = seg.node === domRange.endContainer ? domRange.endOffset : seg.node.data.length;
    if (localEnd > localStart) {
      const absStart = seg.start + localStart;
      const absEnd = seg.start + localEnd;
      if (absStart < streamStart) {
        streamStart = absStart;
        firstNode = seg.node;
      }
      if (absEnd > streamEnd) {
        streamEnd = absEnd;
        lastNode = seg.node;
      }
    }
  }

  if (!firstNode || !lastNode || !Number.isFinite(streamStart) || streamEnd <= streamStart) return null;
  // Triple-click element endpoints can span inter-element formatting newlines; shrink offsets cleanly.
  while (streamStart < streamEnd && (stream.text[streamStart] === "\n" || stream.text[streamStart] === "\r")) {
    streamStart++;
  }
  while (streamEnd > streamStart && (stream.text[streamEnd - 1] === "\n" || stream.text[streamEnd - 1] === "\r")) {
    streamEnd--;
  }
  const captured = captureAnchorFromOffsets(stream, streamStart, streamEnd);
  if (!captured) return null;

  const proseEl = mainEl.querySelector<HTMLElement>(".prose");
  const inProse = proseEl !== null && proseEl.contains(firstNode) && proseEl.contains(lastNode);
  const headingInfo = findNearestPrecedingHeading(mainEl, firstNode);
  return {
    ...captured,
    inProse,
    ...headingInfo,
    rect: getSelectionRect(domRange),
  };
}

export function buildRangesForOffset(stream: TextStream<Text>, offsetRange: TextOffsetRange): Range[] {
  const slices = mapOffsetsToSegments(stream, offsetRange);
  const ranges: Range[] = [];
  for (const slice of slices) {
    const range = document.createRange();
    range.setStart(slice.node, slice.start);
    range.setEnd(slice.node, slice.end);
    ranges.push(range);
  }
  return ranges;
}

export function scrollToRanges(ranges: readonly Range[]): void {
  const first = ranges[0];
  if (!first) return;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const targetEl = first.startContainer instanceof Element ? first.startContainer : first.startContainer.parentElement;
  if (targetEl) {
    targetEl.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
  }
}

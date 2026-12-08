import type { TextOffsetRange } from "../types.ts";
import {
  type CapturedTextAnchor,
  type TextStream,
  captureAnchorFromOffsets,
  createTextStream,
  mapOffsetsToSegments,
} from "./text-stream.ts";

const EXCLUDED_SELECTOR =
  "[hidden], .sr-only, button, .code-header, .code-copy-status, .heading-anchor, script, style, .rv-root";

export type CapturedDomAnchor = CapturedTextAnchor & {
  readonly heading?: string;
  readonly headingId?: string;
  readonly rect: DOMRect;
};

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
  const text = (clone.textContent ?? "").replace(/\s+/g, " ").trim();
  const id = nearest.id.trim();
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
      }
    }
  }

  if (!firstNode || !Number.isFinite(streamStart) || streamEnd <= streamStart) return null;
  // Triple-click element endpoints can span inter-element formatting newlines; shrink offsets cleanly.
  while (streamStart < streamEnd && (stream.text[streamStart] === "\n" || stream.text[streamStart] === "\r")) {
    streamStart++;
  }
  while (streamEnd > streamStart && (stream.text[streamEnd - 1] === "\n" || stream.text[streamEnd - 1] === "\r")) {
    streamEnd--;
  }
  const captured = captureAnchorFromOffsets(stream, streamStart, streamEnd);
  if (!captured) return null;

  const headingInfo = findNearestPrecedingHeading(mainEl, firstNode);
  return {
    ...captured,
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

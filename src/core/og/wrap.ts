import { loadDefaultJapaneseParser } from "budoux";
import { og } from "../../design/tokens.ts";
import { textWidth, type FontFace } from "./font.ts";

export const TITLE_BOX_WIDTH = og.titleBoxWidth;
export const TITLE_MAX_LINES = og.titleMaxLines;
export const TITLE_SIZES: readonly number[] = og.titleSizes;

export class OgLayoutError extends Error {
  override name = "OgLayoutError";
}

export type TitleLayout = {
  readonly fontSize: number;
  readonly lines: readonly string[];
  readonly widths: readonly number[];
};

const parser = loadDefaultJapaneseParser();

export function segmentTitle(title: string): readonly string[] {
  return parser.parse(title).flatMap((phrase) => phrase.split(/( +)/).filter((part) => part.length > 0));
}

function breakLines(segments: readonly string[], face: FontFace, fontSize: number): string[][] | string {
  const lines: string[][] = [];
  let current: string[] = [];
  const width = (parts: readonly string[]) => textWidth(face, parts.join("").trimEnd(), fontSize);
  for (const segment of segments) {
    const isSpace = segment.trim().length === 0;
    if (isSpace && current.length === 0) continue;
    if (!isSpace && width([segment]) > TITLE_BOX_WIDTH) return segment;
    if (!isSpace && current.length > 0 && width([...current, segment]) > TITLE_BOX_WIDTH) {
      lines.push(current);
      current = [];
    }
    current.push(segment);
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

export function layoutTitle(title: string, face: FontFace): TitleLayout {
  const segments = segmentTitle(title);
  let failure = "";
  for (const fontSize of TITLE_SIZES) {
    const result = breakLines(segments, face, fontSize);
    if (typeof result === "string") {
      failure = `the unbreakable segment ${JSON.stringify(result)} is wider than ${TITLE_BOX_WIDTH}px at ${fontSize}px`;
      continue;
    }
    if (result.length > TITLE_MAX_LINES) {
      failure = `the title needs ${result.length} lines at ${fontSize}px (max ${TITLE_MAX_LINES})`;
      continue;
    }
    const lines = result.map((parts) => parts.join("").trim());
    return { fontSize, lines, widths: lines.map((line) => textWidth(face, line, fontSize)) };
  }
  throw new OgLayoutError(`OGP title ${JSON.stringify(title)} does not fit: ${failure}`);
}

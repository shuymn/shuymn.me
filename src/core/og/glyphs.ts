import type { FontFace } from "./font.ts";

export type GlyphCheck = { readonly text: string; readonly face: FontFace; readonly faceName: string };

export class MissingGlyphError extends Error {
  override name = "MissingGlyphError";
}

const codePointLabel = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;

export function assertGlyphs(checks: readonly GlyphCheck[], sourcePath: string): void {
  const problems: string[] = [];
  for (const { text, face, faceName } of checks) {
    const missing = new Set<number>();
    for (const char of text) {
      const cp = char.codePointAt(0) ?? 0;
      if (!/\s/u.test(char) && !face.hasGlyph(cp)) missing.add(cp);
    }
    if (missing.size > 0) {
      const list = [...missing].map((cp) => `${codePointLabel(cp)} ${String.fromCodePoint(cp)}`).join(", ");
      problems.push(`${faceName} lacks ${list} in ${JSON.stringify(text)}`);
    }
  }
  if (problems.length > 0) throw new MissingGlyphError(`${sourcePath}: OGP glyph check failed: ${problems.join("; ")}`);
}

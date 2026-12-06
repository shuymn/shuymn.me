export type FontFace = {
  readonly unitsPerEm: number;
  hasGlyph(codePoint: number): boolean;
  advance(codePoint: number): number;
};

type Tables = ReadonlyMap<string, { readonly offset: number; readonly length: number }>;

function readTables(view: DataView): Tables {
  const count = view.getUint16(4);
  const tables = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < count; i += 1) {
    const record = 12 + i * 16;
    const tag = String.fromCharCode(
      view.getUint8(record),
      view.getUint8(record + 1),
      view.getUint8(record + 2),
      view.getUint8(record + 3),
    );
    tables.set(tag, { offset: view.getUint32(record + 8), length: view.getUint32(record + 12) });
  }
  return tables;
}

function table(tables: Tables, tag: string): number {
  const found = tables.get(tag);
  if (!found) throw new Error(`font is missing the ${tag} table`);
  return found.offset;
}

function readFormat4(view: DataView, offset: number, map: Map<number, number>): void {
  const segCount = view.getUint16(offset + 6) / 2;
  const ends = offset + 14;
  const starts = ends + segCount * 2 + 2;
  const deltas = starts + segCount * 2;
  const rangeOffsets = deltas + segCount * 2;
  for (let s = 0; s < segCount; s += 1) {
    const end = view.getUint16(ends + s * 2);
    const start = view.getUint16(starts + s * 2);
    const delta = view.getInt16(deltas + s * 2);
    const rangeOffsetAt = rangeOffsets + s * 2;
    const rangeOffset = view.getUint16(rangeOffsetAt);
    for (let cp = start; cp <= end && cp !== 0xffff; cp += 1) {
      let glyph: number;
      if (rangeOffset === 0) {
        glyph = (cp + delta) & 0xffff;
      } else {
        const raw = view.getUint16(rangeOffsetAt + rangeOffset + (cp - start) * 2);
        glyph = raw === 0 ? 0 : (raw + delta) & 0xffff;
      }
      if (glyph !== 0) map.set(cp, glyph);
    }
  }
}

function readFormat12(view: DataView, offset: number, map: Map<number, number>): void {
  const groups = view.getUint32(offset + 12);
  for (let g = 0; g < groups; g += 1) {
    const record = offset + 16 + g * 12;
    const start = view.getUint32(record);
    const end = view.getUint32(record + 4);
    const glyph = view.getUint32(record + 8);
    for (let cp = start; cp <= end; cp += 1) {
      if (glyph + (cp - start) !== 0) map.set(cp, glyph + (cp - start));
    }
  }
}

function readCmap(view: DataView, offset: number): ReadonlyMap<number, number> {
  const map = new Map<number, number>();
  const count = view.getUint16(offset + 2);
  const subtables: { platform: number; encoding: number; at: number; format: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const record = offset + 4 + i * 8;
    const at = offset + view.getUint32(record + 4);
    subtables.push({
      platform: view.getUint16(record),
      encoding: view.getUint16(record + 2),
      at,
      format: view.getUint16(at),
    });
  }
  const unicode = subtables.filter(
    (t) => t.platform === 0 || (t.platform === 3 && (t.encoding === 1 || t.encoding === 10)),
  );
  for (const t of unicode.filter((s) => s.format === 4)) readFormat4(view, t.at, map);
  for (const t of unicode.filter((s) => s.format === 12)) readFormat12(view, t.at, map);
  if (map.size === 0) throw new Error("font has no supported Unicode cmap subtable");
  return map;
}

export function parseFont(bytes: Uint8Array): FontFace {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = readTables(view);
  const unitsPerEm = view.getUint16(table(tables, "head") + 18);
  const numberOfHMetrics = view.getUint16(table(tables, "hhea") + 34);
  const hmtx = table(tables, "hmtx");
  const cmap = readCmap(view, table(tables, "cmap"));
  const advanceOf = (glyph: number) => view.getUint16(hmtx + Math.min(glyph, numberOfHMetrics - 1) * 4);
  return {
    unitsPerEm,
    hasGlyph: (codePoint) => cmap.has(codePoint),
    advance: (codePoint) => advanceOf(cmap.get(codePoint) ?? 0),
  };
}

export function textWidth(face: FontFace, text: string, fontSize: number): number {
  let units = 0;
  for (const char of text) units += face.advance(char.codePointAt(0) ?? 0);
  return (units * fontSize) / face.unitsPerEm;
}

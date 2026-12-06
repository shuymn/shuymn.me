export type TocEntry = { readonly depth: 2 | 3; readonly id: string; readonly text: string };
export type TocNode = TocEntry & { readonly children: readonly TocEntry[] };

export const TOC_MIN_ENTRIES = 3;

export function shouldShowToc(toc: readonly TocEntry[]): boolean {
  return toc.length >= TOC_MIN_ENTRIES;
}

export function nestToc(toc: readonly TocEntry[]): readonly TocNode[] {
  const nodes: { entry: TocEntry; children: TocEntry[] }[] = [];
  for (const entry of toc) {
    const parent = nodes.at(-1);
    if (entry.depth === 3 && parent && parent.entry.depth === 2) {
      parent.children.push(entry);
    } else {
      nodes.push({ entry, children: [] });
    }
  }
  return nodes.map(({ entry, children }) => ({ ...entry, children }));
}

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { FileContentSource } from "../src/core/content/file-source.ts";
import { loadSnapshot } from "../src/core/content/snapshot.ts";
import type { ContentSnapshot } from "../src/core/content/types.ts";
import type { OgAssets } from "../src/core/og/card.ts";

export const FONT_FILES = {
  title: "assets/fonts/NotoSansJP-Bold.subset.ttf",
  brand: "assets/fonts/JetBrainsMono-Bold.subset.ttf",
  date: "assets/fonts/JetBrainsMono-Regular.subset.ttf",
} as const;
export const AVATAR_FILES = { png: "assets/avatar.png", webp: "assets/avatar.webp" } as const;

export type SiteInputs = {
  readonly snapshot: ContentSnapshot;
  readonly ogAssets: OgAssets;
  readonly avatarWebp: Uint8Array;
};

async function bytes(path: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(path));
}

export async function loadSiteInputs(options: {
  readonly repoRoot: string;
  readonly postsDir: string;
}): Promise<SiteInputs> {
  const { repoRoot, postsDir } = options;
  const [snapshot, title, brand, date, avatarPng, avatarWebp] = await Promise.all([
    loadSnapshot(new FileContentSource({ postsDir, repoRoot })),
    bytes(join(repoRoot, FONT_FILES.title)),
    bytes(join(repoRoot, FONT_FILES.brand)),
    bytes(join(repoRoot, FONT_FILES.date)),
    bytes(join(repoRoot, AVATAR_FILES.png)),
    bytes(join(repoRoot, AVATAR_FILES.webp)),
  ]);
  return { snapshot, ogAssets: { fonts: { title, brand, date }, avatarPng }, avatarWebp };
}

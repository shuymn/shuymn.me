import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { OgAssets } from "./card.ts";

const asset = (path: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url))));

export const ogAssets: OgAssets = {
  fonts: {
    title: asset("assets/fonts/NotoSansJP-Bold.subset.ttf"),
    brand: asset("assets/fonts/JetBrainsMono-Bold.subset.ttf"),
    date: asset("assets/fonts/JetBrainsMono-Regular.subset.ttf"),
  },
  avatarPng: asset("public/avatar.png"),
};

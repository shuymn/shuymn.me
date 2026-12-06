import { jsx } from "hono/jsx";
import type { ContentSnapshot } from "./core/content/types.ts";
import type { OgAssets } from "./core/og/card.ts";
import { renderSiteFiles, type SiteFiles } from "./core/site/files.ts";
import { buildSiteModel, type OgCache } from "./core/site/model.ts";
import { avatarPath, htmlFileForPath } from "./core/site/routes.ts";
import type { ClientAssets } from "./pages/assets.ts";
import { Document } from "./pages/Document.tsx";

export type { ClientAssets } from "./pages/assets.ts";

export type RenderInput = {
  readonly snapshot: ContentSnapshot;
  readonly ogAssets: OgAssets;
  readonly avatarWebp: Uint8Array;
  readonly assets: ClientAssets;
  readonly ogCache?: OgCache;
};

export async function renderSite(input: RenderInput): Promise<SiteFiles> {
  const model = await buildSiteModel(input.snapshot, {
    ogAssets: input.ogAssets,
    ...(input.ogCache ? { ogCache: input.ogCache } : {}),
  });
  const files = renderSiteFiles(model);
  const avatar = avatarPath(input.avatarWebp);
  files.set(avatar.slice(1), input.avatarWebp);
  const assets = { ...input.assets, avatar };
  for (const page of model.pages) {
    const html: string = await jsx(Document, { page, assets }).toString();
    files.set(htmlFileForPath(page.path), `<!doctype html>\n${html}\n`);
  }
  return files;
}

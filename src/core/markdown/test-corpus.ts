import { fileURLToPath } from "node:url";
import { FileContentSource } from "../content/file-source.ts";
import { loadSnapshot } from "../content/snapshot.ts";
import type { Post } from "../content/types.ts";

export const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
export const corpusPostsDir = fileURLToPath(new URL("../../../posts", import.meta.url));

export async function loadCorpus(): Promise<readonly Post[]> {
  return (await loadSnapshot(new FileContentSource({ postsDir: corpusPostsDir, repoRoot }))).posts;
}

export async function corpusPost(slug: string): Promise<Post> {
  const found = (await loadCorpus()).find((p) => p.slug === slug && p.locale === "ja");
  if (!found) throw new Error(`missing corpus post ${slug}`);
  return found;
}

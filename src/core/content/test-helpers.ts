import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Post } from "./types.ts";

export async function withPostsDir<T>(
  files: Readonly<Record<string, string>>,
  run: (postsDir: string) => Promise<T>,
): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), "shuymn-posts-"));
  try {
    const postsDir = join(root, "posts");
    await mkdir(join(postsDir, "en"), { recursive: true });
    for (const [name, body] of Object.entries(files)) {
      await writeFile(join(postsDir, name), body);
    }
    return await run(postsDir);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export function post(overrides: Partial<Post> & Pick<Post, "slug">): Post {
  const { slug } = overrides;
  return {
    locale: "ja",
    publishedOn: slug.slice(0, 10),
    title: `Title ${slug}`,
    section: "articles",
    markdown: "\nBody.\n",
    sourcePath: `memory:${slug}`,
    ...overrides,
  };
}

import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { parsePostFileName } from "./filename.ts";
import { parsePostSource } from "./frontmatter.ts";
import { ContentError, type ContentSnapshot, type ContentSource, type Locale, type Post } from "./types.ts";

export type FileContentSourceOptions = {
  readonly postsDir: string;
  readonly repoRoot?: string;
  readonly onRawPost?: (entry: { readonly locale: Locale; readonly slug: string; readonly raw: string }) => void;
};

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function decodeUtf8(bytes: Uint8Array, sourcePath: string): string {
  try {
    return utf8.decode(bytes);
  } catch (error) {
    throw new ContentError(`${sourcePath}: must be valid UTF-8`, { cause: error });
  }
}

const localeDirs: readonly (readonly [Locale, string])[] = [
  ["ja", ""],
  ["en", "en"],
];

export function postDirectories(postsDir: string): (readonly [Locale, string])[] {
  return localeDirs.map(([locale, subdir]) => [locale, join(postsDir, subdir)]);
}

async function listMarkdown(dir: string): Promise<readonly string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && e.name.endsWith(".md"))
      .map((e) => e.name)
      .toSorted();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
}

export class FileContentSource implements ContentSource {
  readonly #postsDir: string;
  readonly #repoRoot: string | undefined;
  readonly #onRawPost: FileContentSourceOptions["onRawPost"];

  constructor(options: FileContentSourceOptions) {
    this.#postsDir = options.postsDir;
    this.#repoRoot = options.repoRoot;
    this.#onRawPost = options.onRawPost;
  }

  async load(): Promise<ContentSnapshot> {
    const posts: Post[] = [];
    for (const [locale, dir] of postDirectories(this.#postsDir)) {
      for (const name of await listMarkdown(dir)) {
        const path = join(dir, name);
        const sourcePath = relative(process.cwd(), path).split(sep).join("/");
        try {
          const { slug, publishedOn } = parsePostFileName(name);
          const raw = decodeUtf8(await readFile(path), sourcePath);
          const { frontmatter, body } = parsePostSource(raw, sourcePath);
          this.#onRawPost?.({ locale, slug, raw });
          const repoPath =
            this.#repoRoot === undefined ? undefined : relative(this.#repoRoot, path).split(sep).join("/");
          posts.push({
            locale,
            slug,
            publishedOn,
            title: frontmatter.title,
            section: frontmatter.section,
            markdown: body,
            sourcePath,
            ...(frontmatter.description === undefined ? {} : { description: frontmatter.description }),
            ...(frontmatter.statusNote === undefined ? {} : { statusNote: frontmatter.statusNote }),
            ...(repoPath === undefined ? {} : { repoPath }),
          });
        } catch (error) {
          if (error instanceof ContentError && !error.message.startsWith(sourcePath)) {
            throw new ContentError(`${sourcePath}: ${error.message}`, { cause: error });
          }
          throw error;
        }
      }
    }
    return { posts };
  }
}

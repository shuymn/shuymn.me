import { randomBytes } from "node:crypto";
import { lstatSync, realpathSync, statSync } from "node:fs";
import { link, lstat, open, unlink } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { parsePostFileName, parseSlug } from "../core/content/filename.ts";
import { postDirectories } from "../core/content/file-source.ts";
import type { ContentSnapshot, Post } from "../core/content/types.ts";
import { homePath, postPath, sectionPath } from "../core/site/routes.ts";

export class ReviewTargetError extends Error {
  override name = "ReviewTargetError";
}

const ENCODED_SEPARATOR_OR_DOT = /%(?:2f|5c|2e)/i;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isEnoent(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function canonicalPath(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync(absolute);
  } catch (error) {
    const parent = dirname(absolute);
    if (!isEnoent(error) || parent === absolute) throw error;
    return join(canonicalPath(parent), basename(absolute));
  }
}

function containsPath(outer: string, inner: string): boolean {
  return outer === inner || inner.startsWith(`${outer}${sep}`);
}

export function siteRoutesForSnapshot(snapshot: ContentSnapshot): ReadonlySet<string> {
  const routes = new Set<string>([homePath("ja"), sectionPath("ja", "articles"), sectionPath("ja", "notes")]);
  if (snapshot.posts.some((post) => post.locale === "en")) {
    routes.add(homePath("en"));
  }
  for (const post of snapshot.posts) {
    routes.add(postPath(post));
  }
  return routes;
}

export function findPostForRoute(pathname: string, snapshot: ContentSnapshot): Post | undefined {
  return snapshot.posts.find((post) => postPath(post) === pathname);
}

export function resolveReviewTarget(options: {
  readonly target?: string;
  readonly repoRoot: string;
  readonly postsDir: string;
  readonly routes: ReadonlySet<string>;
  readonly cwd?: string;
}): string {
  const { target, repoRoot, postsDir, routes } = options;
  if (target === undefined) return "/";
  if (target.trim().length === 0) {
    throw new ReviewTargetError("Review target must not be empty");
  }
  if (hasControlChar(target) || ENCODED_SEPARATOR_OR_DOT.test(target) || target.includes("\\")) {
    throw new ReviewTargetError(`Invalid review target "${target}"`);
  }
  if (target.includes("?") || target.includes("#")) {
    throw new ReviewTargetError(`Review target must not include query strings or fragments: "${target}"`);
  }

  if (target.endsWith(".md") || (!target.startsWith("/") && target.includes("/"))) {
    if (target.split("/").includes("..")) {
      throw new ReviewTargetError(`Path traversal is not allowed in review target "${target}"`);
    }
    const baseDir = options.cwd ?? repoRoot;
    const candidate = resolve(baseDir, target);
    let realFile: string;
    let realPosts: string;
    try {
      realPosts = realpathSync(resolve(postsDir));
      realFile = realpathSync(candidate);
    } catch {
      throw new ReviewTargetError(`Post file not found: "${target}"`);
    }
    if (!containsPath(realPosts, realFile) || realFile === realPosts) {
      throw new ReviewTargetError(`Post file must be inside posts directory: "${target}"`);
    }
    const rel = relative(realPosts, realFile).split(sep);
    let route: string;
    if (rel.length === 1 && rel[0]) {
      const { slug } = parsePostFileName(rel[0]);
      route = `/posts/${slug}`;
    } else if (rel.length === 2 && rel[0] === "en" && rel[1]) {
      const { slug } = parsePostFileName(rel[1]);
      route = `/en/posts/${slug}`;
    } else {
      throw new ReviewTargetError(`Unsupported post file location: "${target}"`);
    }
    if (!routes.has(route)) {
      throw new ReviewTargetError(`Resolved route "${route}" is not present in site routes`);
    }
    return route;
  }

  if (target.startsWith("/")) {
    if (target.includes("//")) {
      throw new ReviewTargetError(`Invalid site route "${target}"`);
    }
    const segments = target.split("/");
    if (segments.includes("..")) {
      throw new ReviewTargetError(`Path traversal is not allowed in review target "${target}"`);
    }
    const normalized = target.length > 1 && target.endsWith("/") ? target.slice(0, -1) : target;
    if (!routes.has(normalized)) {
      throw new ReviewTargetError(`Unknown site route "${normalized}"`);
    }
    return normalized;
  }

  let slug: string;
  try {
    slug = parseSlug(target).slug;
  } catch {
    throw new ReviewTargetError(`Unknown review target "${target}"`);
  }
  const jaRoute = `/posts/${slug}`;
  if (routes.has(jaRoute)) return jaRoute;
  const enRoute = `/en/posts/${slug}`;
  if (routes.has(enRoute)) return enRoute;
  throw new ReviewTargetError(`Post slug "${slug}" not found`);
}

export function validateOutputPath(
  outPath: string,
  options: {
    readonly repoRoot: string;
    readonly distDir?: string;
    readonly postsDir?: string;
    readonly protectedPostsDirs?: readonly string[];
    readonly cwd?: string;
  },
): string {
  if (outPath.trim().length === 0 || hasControlChar(outPath)) {
    throw new ReviewTargetError("Output path must be a non-empty valid file path");
  }
  const absoluteOut = resolve(options.cwd ?? options.repoRoot, outPath);
  const parentDir = dirname(absoluteOut);

  let parentStat;
  try {
    parentStat = statSync(parentDir);
  } catch {
    throw new ReviewTargetError(`Output parent directory does not exist: "${parentDir}"`);
  }
  if (!parentStat.isDirectory()) {
    throw new ReviewTargetError(`Output parent path is not a directory: "${parentDir}"`);
  }

  let existing = true;
  try {
    lstatSync(absoluteOut);
  } catch (error) {
    if (isEnoent(error)) existing = false;
    else throw error;
  }
  if (existing) {
    throw new ReviewTargetError(`Refusing to overwrite existing output path: "${outPath}"`);
  }

  const realOut = join(realpathSync(parentDir), basename(absoluteOut));
  const distDir = canonicalPath(options.distDir ?? join(options.repoRoot, "dist"));
  const defaultPostsDir = join(options.repoRoot, "posts");
  const basePostsDirs = [
    ...new Set([
      defaultPostsDir,
      ...(options.postsDir ? [options.postsDir] : []),
      ...(options.protectedPostsDirs ?? []),
    ]),
  ];
  const protectedDirs = basePostsDirs.flatMap((dir) => postDirectories(dir).map(([, localeDir]) => localeDir));
  const gitDir = canonicalPath(join(options.repoRoot, ".git"));

  if (containsPath(distDir, realOut) || containsPath(realOut, distDir)) {
    throw new ReviewTargetError(`Refusing to write review output inside dist/: "${outPath}"`);
  }
  for (const protectedDir of protectedDirs) {
    const resolvedDir = resolve(protectedDir);
    const realDir = canonicalPath(resolvedDir);
    if (
      containsPath(resolvedDir, absoluteOut) ||
      containsPath(absoluteOut, resolvedDir) ||
      containsPath(realDir, realOut) ||
      containsPath(realOut, realDir)
    ) {
      throw new ReviewTargetError(`Refusing to write review output inside posts/: "${outPath}"`);
    }
  }
  if (containsPath(gitDir, realOut) || containsPath(realOut, gitDir)) {
    throw new ReviewTargetError(`Refusing to write review output inside .git/: "${outPath}"`);
  }

  return absoluteOut;
}

export type PreparedAtomicOutput = {
  readonly tempPath: string;
  readonly publish: () => Promise<void>;
  readonly rollback: () => Promise<void>;
};

export async function prepareAtomicOutput(outPath: string, content: string): Promise<PreparedAtomicOutput> {
  const dir = dirname(outPath);
  const tempPath = join(dir, `.review-tmp-${process.pid}-${randomBytes(8).toString("hex")}`);
  let tempActive = false;
  let published = false;
  let publishedId: { readonly dev: bigint; readonly ino: bigint } | undefined;
  try {
    const handle = await open(tempPath, "wx", 0o600);
    tempActive = true;
    try {
      await handle.writeFile(content, "utf8");
      await handle.sync();
      const stat = await handle.stat({ bigint: true });
      publishedId = { dev: stat.dev, ino: stat.ino };
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (tempActive) {
      await unlink(tempPath).catch(() => {});
      tempActive = false;
    }
    throw error;
  }

  const rollback = async (): Promise<void> => {
    if (tempActive) {
      tempActive = false;
      await unlink(tempPath).catch(() => {});
    }
    if (published && publishedId !== undefined) {
      published = false;
      try {
        const current = await lstat(outPath, { bigint: true });
        if (current.dev === publishedId.dev && current.ino === publishedId.ino) {
          await unlink(outPath);
        }
      } catch {
        // Ignore ENOENT or race where file was already removed.
      }
    }
  };

  const publish = async (): Promise<void> => {
    if (!tempActive) throw new Error("Prepared atomic output already finalized");
    try {
      // Atomic POSIX hard link fails with EEXIST if outPath exists (including dangling symlinks), never clobbering.
      await link(tempPath, outPath);
      published = true;
      await unlink(tempPath);
      tempActive = false;
    } catch (error) {
      await rollback();
      throw error;
    }
  };

  return { tempPath, publish, rollback };
}

export async function writeFileAtomicallyNoClobber(outPath: string, content: string): Promise<void> {
  const prepared = await prepareAtomicOutput(outPath, content);
  await prepared.publish();
}

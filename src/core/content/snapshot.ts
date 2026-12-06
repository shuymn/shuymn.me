import { parseSlug } from "./filename.ts";
import { ContentError, locales, sections, type ContentSnapshot, type ContentSource, type Post } from "./types.ts";

function isTrimmedNonEmpty(value: string): boolean {
  return value.length > 0 && value === value.trim();
}

function forbiddenXmlCharacter(text: string): string | undefined {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const control = code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d;
    if (control || code === 0xfffe || code === 0xffff || (code >= 0xd800 && code <= 0xdfff)) {
      return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
    }
  }
  return undefined;
}

function postIssues(post: Post): string[] {
  const issues: string[] = [];
  if (!(locales as readonly string[]).includes(post.locale)) issues.push(`unknown locale "${post.locale}"`);
  if (!(sections as readonly string[]).includes(post.section)) issues.push(`unknown section "${post.section}"`);
  try {
    const { publishedOn } = parseSlug(post.slug);
    if (publishedOn !== post.publishedOn) {
      issues.push(`publishedOn ${post.publishedOn} does not match the slug date ${publishedOn}`);
    }
  } catch (error) {
    issues.push(error instanceof Error ? error.message : String(error));
  }
  if (!isTrimmedNonEmpty(post.title)) issues.push("title must be a trimmed non-empty string");
  if (post.description !== undefined && !isTrimmedNonEmpty(post.description)) {
    issues.push("description must be a trimmed non-empty string");
  }
  if (post.statusNote !== undefined && !isTrimmedNonEmpty(post.statusNote)) {
    issues.push("statusNote must be a trimmed non-empty string");
  }
  if (post.markdown.trim().length === 0) issues.push("markdown body must not be blank");
  for (const field of ["title", "description", "statusNote", "markdown"] as const) {
    const forbidden = forbiddenXmlCharacter(post[field] ?? "");
    if (forbidden) issues.push(`${field} contains a character that XML 1.0 forbids (${forbidden})`);
  }
  return issues;
}

export function validateSnapshot(snapshot: ContentSnapshot): ContentSnapshot {
  const problems: string[] = [];
  const seen = new Map<string, Post>();
  for (const post of snapshot.posts) {
    for (const issue of postIssues(post)) problems.push(`${post.sourcePath}: ${issue}`);
    const key = `${post.locale}:${post.slug}`;
    const first = seen.get(key);
    if (first) {
      problems.push(
        `${post.sourcePath}: duplicate slug "${post.slug}" in locale ${post.locale} (also ${first.sourcePath})`,
      );
    } else {
      seen.set(key, post);
    }
  }
  if (problems.length > 0) throw new ContentError(`Invalid content snapshot:\n${problems.join("\n")}`);
  return snapshot;
}

export async function loadSnapshot(source: ContentSource): Promise<ContentSnapshot> {
  return validateSnapshot(await source.load());
}

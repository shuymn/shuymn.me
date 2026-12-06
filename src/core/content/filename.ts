import { ContentError } from "./types.ts";

export const SLUG_PATTERN = /^(\d{4})-(\d{2})-(\d{2})-[a-z0-9-]+$/;
const SLUG_BODY = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isCalendarDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function parseSlug(slug: string): { readonly slug: string; readonly publishedOn: string } {
  const match = SLUG_PATTERN.exec(slug);
  if (!match || !SLUG_BODY.test(slug)) {
    throw new ContentError(`Invalid slug "${slug}": expected YYYY-MM-DD-<lowercase-words>`);
  }
  const [, y = "", m = "", d = ""] = match;
  if (!isCalendarDate(Number(y), Number(m), Number(d))) {
    throw new ContentError(`Invalid slug "${slug}": ${y}-${m}-${d} is not a real calendar date`);
  }
  return { slug, publishedOn: `${y}-${m}-${d}` };
}

export function parsePostFileName(fileName: string): { readonly slug: string; readonly publishedOn: string } {
  if (!fileName.endsWith(".md")) {
    throw new ContentError(`Invalid post file "${fileName}": expected a .md file`);
  }
  return parseSlug(fileName.slice(0, -".md".length));
}

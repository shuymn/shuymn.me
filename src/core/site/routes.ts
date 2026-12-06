import type { Locale, Post, Section } from "../content/types.ts";
import { localeMeta } from "./config.ts";

export function postPath(post: Pick<Post, "locale" | "slug">): string {
  return `${localeMeta[post.locale].prefix}/posts/${post.slug}`;
}

export function markdownPath(post: Pick<Post, "locale" | "slug">): string {
  return `${postPath(post)}.md`;
}

export function homePath(locale: Locale): string {
  return localeMeta[locale].prefix || "/";
}

export function sectionPath(locale: Locale, section: Section): string {
  if (section === "notes") return "/notes";
  return locale === "ja" ? "/articles" : "/en";
}

export const EN_NOTES_ID = "notes";

export const NOT_FOUND_PATH = "/404";

export function htmlFileForPath(path: string): string {
  return path === "/" ? "index.html" : `${path.slice(1)}.html`;
}

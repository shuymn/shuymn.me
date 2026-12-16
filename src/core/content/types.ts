export const locales = ["ja", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "ja";

export type Post = {
  readonly locale: Locale;
  readonly slug: string;
  readonly publishedOn: string;
  readonly title: string;
  readonly description?: string;
  readonly statusNote?: string;
  readonly markdown: string;
  readonly sourcePath: string;
  readonly repoPath?: string;
};

export type ContentSnapshot = { readonly posts: readonly Post[] };

export interface ContentSource {
  load(): Promise<ContentSnapshot>;
}

export class ContentError extends Error {
  override name = "ContentError";
}

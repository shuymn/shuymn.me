import type { ContentSnapshot, Locale, Post } from "./types.ts";

export function comparePosts(a: Post, b: Post): number {
  if (a.publishedOn !== b.publishedOn) return a.publishedOn < b.publishedOn ? 1 : -1;
  if (a.slug !== b.slug) return a.slug < b.slug ? 1 : -1;
  return 0;
}

export function sortPosts(posts: readonly Post[]): readonly Post[] {
  return posts.toSorted(comparePosts);
}

export function postsFor(snapshot: ContentSnapshot, locale: Locale): readonly Post[] {
  return sortPosts(snapshot.posts.filter((p) => p.locale === locale));
}

export type Neighbors = { readonly previous?: Post; readonly next?: Post };

export function neighbors(snapshot: ContentSnapshot, post: Post): Neighbors {
  const list = postsFor(snapshot, post.locale);
  const index = list.findIndex((p) => p.slug === post.slug);
  const older = list[index + 1];
  const newer = index > 0 ? list[index - 1] : undefined;
  return { ...(older ? { previous: older } : {}), ...(newer ? { next: newer } : {}) };
}

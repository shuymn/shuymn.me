import type { ContentSnapshot, Post } from "./types.ts";

export function translationOf(snapshot: ContentSnapshot, post: Post): Post | undefined {
  return snapshot.posts.find((p) => p.slug === post.slug && p.locale !== post.locale);
}

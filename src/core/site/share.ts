export type PostShare = {
  readonly url: string;
  readonly x: string;
  readonly bluesky: string;
  readonly fediversePath: string;
};

export function shareLinks(title: string, url: string): PostShare {
  const text = encodeURIComponent(`${title}\n${url}`);
  return {
    url,
    x: `https://x.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`,
    bluesky: `https://bsky.app/intent/compose?text=${text}`,
    fediversePath: `/share?text=${text}`,
  };
}

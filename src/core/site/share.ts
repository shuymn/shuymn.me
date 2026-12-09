import { truncateGraphemes } from "../markdown/description.ts";

export const BLUESKY_MAX_GRAPHEMES = 300;

export type PostShare = {
  readonly url: string;
  readonly x: string;
  readonly bluesky: string;
  readonly fediversePath: string;
};

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
const graphemeCount = (text: string) => [...segmenter.segment(text)].length;

function blueskyText(title: string, url: string): string {
  const budget = BLUESKY_MAX_GRAPHEMES - 1 - graphemeCount(url);
  return `${truncateGraphemes(title, Math.max(1, budget))}\n${url}`;
}

export function shareLinks(title: string, url: string): PostShare {
  const text = `${title}\n${url}`;
  return {
    url,
    x: `https://x.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`,
    bluesky: `https://bsky.app/intent/compose?text=${encodeURIComponent(blueskyText(title, url))}`,
    fediversePath: `/share?text=${encodeURIComponent(text)}`,
  };
}

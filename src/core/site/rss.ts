import type { Locale } from "../content/types.ts";
import { absoluteUrl, localeMeta } from "./config.ts";
import { copy } from "./copy.ts";
import { rfc822Date } from "./dates.ts";
import { cdata, escapeXml } from "./xml.ts";

export type FeedItem = {
  readonly title: string;
  readonly url: string;
  readonly publishedOn: string;
  readonly description: string;
  readonly contentHtml: string;
};

export function feedPath(locale: Locale): string {
  return `${localeMeta[locale].prefix}/rss.xml`;
}

export function renderRss(input: { readonly locale: Locale; readonly items: readonly FeedItem[] }): string {
  const { locale, items } = input;
  const homeUrl = absoluteUrl(localeMeta[locale].prefix || "/");
  const latest = items[0];
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">',
    "<channel>",
    `<title>${escapeXml(copy[locale].feedTitle)}</title>`,
    `<link>${escapeXml(homeUrl)}</link>`,
    `<description>${escapeXml(copy[locale].siteDescription)}</description>`,
    `<language>${localeMeta[locale].htmlLang}</language>`,
    `<atom:link href="${escapeXml(absoluteUrl(feedPath(locale)))}" rel="self" type="application/rss+xml"/>`,
    ...(latest ? [`<lastBuildDate>${rfc822Date(latest.publishedOn)}</lastBuildDate>`] : []),
    ...items.flatMap((item) => [
      "<item>",
      `<title>${escapeXml(item.title)}</title>`,
      `<link>${escapeXml(item.url)}</link>`,
      `<guid isPermaLink="true">${escapeXml(item.url)}</guid>`,
      `<pubDate>${rfc822Date(item.publishedOn)}</pubDate>`,
      `<description>${escapeXml(item.description)}</description>`,
      `<content:encoded>${cdata(item.contentHtml)}</content:encoded>`,
      "</item>",
    ]),
    "</channel>",
    "</rss>",
  ];
  return `${lines.join("\n")}\n`;
}

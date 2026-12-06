import type { Locale } from "../content/types.ts";
import { AUTHOR, SITE_NAME, SITE_URL, absoluteUrl } from "./config.ts";
import { isoDateTime } from "./dates.ts";

export type JsonLd = Readonly<Record<string, unknown>>;

export function serializeJsonLd(value: JsonLd): string {
  return JSON.stringify(value).replaceAll("<", "\\u003C");
}

const person = {
  "@type": "Person",
  name: AUTHOR.name,
  url: absoluteUrl("/"),
  sameAs: [AUTHOR.links.github, AUTHOR.links.kopje, AUTHOR.links.x],
} as const;

export function homeJsonLd(locale: Locale): readonly JsonLd[] {
  return [
    { "@context": "https://schema.org", ...person },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: SITE_NAME,
      url: locale === "ja" ? absoluteUrl("/") : absoluteUrl("/en"),
      inLanguage: locale,
      author: person,
    },
  ];
}

export function blogPostingJsonLd(input: {
  readonly title: string;
  readonly description: string;
  readonly publishedOn: string;
  readonly locale: Locale;
  readonly url: string;
  readonly imageUrl: string;
}): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: input.title,
    description: input.description,
    datePublished: isoDateTime(input.publishedOn),
    inLanguage: input.locale,
    url: input.url,
    mainEntityOfPage: { "@type": "WebPage", "@id": input.url },
    image: input.imageUrl,
    author: { ...person, url: SITE_URL },
  };
}

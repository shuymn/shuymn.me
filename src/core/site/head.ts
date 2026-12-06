import type { Locale } from "../content/types.ts";
import { AUTHOR, OG_IMAGE, SITE_NAME, absoluteUrl, localeMeta } from "./config.ts";
import { isoDateTime } from "./dates.ts";
import type { JsonLd } from "./jsonld.ts";
import { feedPath } from "./rss.ts";

export type Alternate = { readonly hreflang: string; readonly href: string };

export const SPECULATION_RULES = {
  prefetch: [
    {
      where: { and: [{ href_matches: "/*" }, { not: { href_matches: ["/*.md", "/*.xml", "/*.txt"] } }] },
      eagerness: "moderate",
    },
  ],
} as const;

export type PublicHead = {
  readonly kind: "public";
  readonly locale: Locale;
  readonly title: string;
  readonly description: string;
  readonly canonical: string;
  readonly ogType: "website" | "article";
  readonly ogTitle: string;
  readonly ogImage: { readonly url: string; readonly alt: string };
  readonly publishedTime?: string;
  readonly rssHref: string;
  readonly markdownHref?: string;
  readonly alternates: readonly Alternate[];
  readonly jsonLd: readonly JsonLd[];
};

export type NotFoundHead = { readonly kind: "notFound"; readonly locale: Locale; readonly title: string };

export type HeadData = PublicHead | NotFoundHead;

export function pageTitle(title: string | undefined): string {
  return title === undefined ? SITE_NAME : `${title} | ${SITE_NAME}`;
}

export function publicHead(input: {
  readonly locale: Locale;
  readonly path: string;
  readonly title?: string;
  readonly description: string;
  readonly ogType: "website" | "article";
  readonly ogImagePath: string;
  readonly ogImageAlt: string;
  readonly publishedOn?: string;
  readonly markdownPath?: string;
  readonly alternates?: readonly Alternate[];
  readonly jsonLd: readonly JsonLd[];
}): PublicHead {
  return {
    kind: "public",
    locale: input.locale,
    title: pageTitle(input.title),
    description: input.description,
    canonical: absoluteUrl(input.path),
    ogType: input.ogType,
    ogTitle: input.title ?? SITE_NAME,
    ogImage: { url: absoluteUrl(input.ogImagePath), alt: input.ogImageAlt },
    ...(input.publishedOn === undefined ? {} : { publishedTime: isoDateTime(input.publishedOn) }),
    rssHref: feedPath(input.locale),
    ...(input.markdownPath === undefined ? {} : { markdownHref: input.markdownPath }),
    alternates: input.alternates ?? [],
    jsonLd: input.jsonLd,
  };
}

export const headConstants = {
  siteName: SITE_NAME,
  twitterCreator: AUTHOR.twitter,
  ogImageWidth: OG_IMAGE.width,
  ogImageHeight: OG_IMAGE.height,
  ogLocale: (locale: Locale) => localeMeta[locale].ogLocale,
} as const;

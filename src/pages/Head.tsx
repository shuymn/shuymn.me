import type { Page } from "../core/site/model.ts";
import { SPECULATION_RULES, headConstants } from "../core/site/head.ts";
import { serializeScriptJson } from "../core/site/jsonld.ts";
import { THEME_INIT_SCRIPT } from "../client/theme.ts";
import type { ClientAssets } from "./assets.ts";
import { JsonLdScript } from "./json-ld.ts";

const SPECULATION_RULES_JSON = serializeScriptJson(SPECULATION_RULES);

export function Head(props: { readonly page: Page; readonly assets: ClientAssets }) {
  const { head } = props.page;
  return (
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="color-scheme" content="light dark" />
      <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      <title>{head.title}</title>
      {head.kind === "notFound" ? (
        <meta name="robots" content="noindex, nofollow" />
      ) : (
        <>
          <meta name="description" content={head.description} />
          <link rel="canonical" href={head.canonical} />
          {head.alternates.map((alt) => (
            <link rel="alternate" hreflang={alt.hreflang} href={alt.href} />
          ))}
          <link rel="alternate" type="application/rss+xml" title={headConstants.siteName} href={head.rssHref} />
          {head.markdownHref ? <link rel="alternate" type="text/markdown" href={head.markdownHref} /> : null}
          <meta property="og:type" content={head.ogType} />
          <meta property="og:url" content={head.canonical} />
          <meta property="og:site_name" content={headConstants.siteName} />
          <meta property="og:locale" content={headConstants.ogLocale(head.locale)} />
          <meta property="og:title" content={head.ogTitle} />
          <meta property="og:description" content={head.description} />
          <meta property="og:image" content={head.ogImage.url} />
          <meta property="og:image:width" content={String(headConstants.ogImageWidth)} />
          <meta property="og:image:height" content={String(headConstants.ogImageHeight)} />
          <meta property="og:image:alt" content={head.ogImage.alt} />
          {head.publishedTime ? <meta property="article:published_time" content={head.publishedTime} /> : null}
          <meta name="twitter:card" content="summary_large_image" />
          <meta name="twitter:title" content={head.ogTitle} />
          <meta name="twitter:description" content={head.description} />
          <meta name="twitter:image" content={head.ogImage.url} />
          <meta name="twitter:creator" content={headConstants.twitterCreator} />
          {head.jsonLd.map((value) => (
            <JsonLdScript value={value} />
          ))}
          <script type="speculationrules" dangerouslySetInnerHTML={{ __html: SPECULATION_RULES_JSON }} />
        </>
      )}
      <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
      <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png" />
      <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      {props.assets.styles.map((href) => (
        <link rel="stylesheet" href={href} />
      ))}
      {props.assets.scripts.map((src) => (
        <script type="module" src={src} />
      ))}
    </head>
  );
}

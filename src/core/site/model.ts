import { createHash } from "node:crypto";
import { neighbors, postsFor } from "../content/order.ts";
import { translationOf } from "../content/translations.ts";
import type { ContentSnapshot, Locale, Post, Section } from "../content/types.ts";
import { extractDescription } from "../markdown/description.ts";
import { renderMarkdown } from "../markdown/render.ts";
import type { TocEntry } from "../markdown/toc.ts";
import { renderOgCard, type OgAssets, type OgCard, type OgImage } from "../og/card.ts";
import { SITE_NAME, absoluteUrl } from "./config.ts";
import { copy } from "./copy.ts";
import { displayDate, yearOf } from "./dates.ts";
import { publicHead, type Alternate, type HeadData } from "./head.ts";
import { blogPostingJsonLd, homeJsonLd } from "./jsonld.ts";
import { NOT_FOUND_PATH, homePath, markdownPath, postPath, sectionPath } from "./routes.ts";
import { shareLinks, type PostShare } from "./share.ts";

export const HOME_LATEST_COUNT = 5;

export type PostRef = {
  readonly title: string;
  readonly path: string;
  readonly publishedOn: string;
  readonly locale: Locale;
};

export type PostView = {
  readonly post: Post;
  readonly path: string;
  readonly url: string;
  readonly markdownPath: string;
  readonly description: string;
  readonly html: string;
  readonly feedHtml: string;
  readonly toc: readonly TocEntry[];
  readonly og: OgImage;
  readonly share: PostShare;
  readonly previous?: PostRef;
  readonly next?: PostRef;
  readonly translation?: PostRef;
};

export type YearGroup = { readonly year: string; readonly posts: readonly PostView[] };

type PageBase = { readonly path: string; readonly locale: Locale; readonly head: HeadData };

export type HomePage = PageBase & {
  readonly kind: "home";
  readonly latestArticles: readonly PostView[];
  readonly latestNotes: readonly PostView[];
};
export type ListPage = PageBase & {
  readonly kind: "list";
  readonly section: Section;
  readonly heading: string;
  readonly groups: readonly YearGroup[];
  readonly count: number;
  readonly notes?: { readonly groups: readonly YearGroup[]; readonly count: number };
};
export type PostPage = PageBase & { readonly kind: "post"; readonly view: PostView };
export type NotFoundPage = PageBase & { readonly kind: "notFound" };
export type Page = HomePage | ListPage | PostPage | NotFoundPage;

export type SiteModel = {
  readonly posts: readonly PostView[];
  readonly pages: readonly Page[];
  readonly defaultOg: OgImage;
  readonly locales: readonly Locale[];
};

export type OgCache = Map<string, Promise<OgImage>>;

export type BuildOptions = { readonly ogAssets: OgAssets; readonly ogCache?: OgCache };

type RenderContext = BuildOptions & { readonly assetsKey: string };

function assetsKey(options: BuildOptions): string {
  if (!options.ogCache) return "";
  const { fonts, avatarPng } = options.ogAssets;
  const hash = createHash("sha256");
  for (const bytes of [fonts.title, fonts.brand, fonts.date, avatarPng]) hash.update(`${bytes.length}:`).update(bytes);
  return hash.digest("hex");
}

function renderCached(card: OgCard, context: RenderContext): Promise<OgImage> {
  const cache = context.ogCache;
  if (!cache) return renderOgCard(card, context.ogAssets);
  const key = `${context.assetsKey}:${JSON.stringify(card)}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const rendered = renderOgCard(card, context.ogAssets);
  cache.set(key, rendered);
  rendered.catch(() => {
    if (cache.get(key) === rendered) cache.delete(key);
  });
  return rendered;
}

function ref(post: Post): PostRef {
  return { title: post.title, path: postPath(post), publishedOn: post.publishedOn, locale: post.locale };
}

function groupByYear(posts: readonly PostView[]): readonly YearGroup[] {
  const groups: { year: string; posts: PostView[] }[] = [];
  for (const view of posts) {
    const year = yearOf(view.post.publishedOn);
    const last = groups.at(-1);
    if (last?.year === year) last.posts.push(view);
    else groups.push({ year, posts: [view] });
  }
  return groups;
}

async function buildPostView(snapshot: ContentSnapshot, post: Post, options: RenderContext): Promise<PostView> {
  const path = postPath(post);
  const url = absoluteUrl(path);
  const [page, feed, og] = await Promise.all([
    renderMarkdown(post.markdown, "page", { sourcePath: post.sourcePath, locale: post.locale }),
    renderMarkdown(post.markdown, "feed", { sourcePath: post.sourcePath, canonicalUrl: url }),
    renderCached(
      {
        kind: "post",
        locale: post.locale,
        slug: post.slug,
        title: post.title,
        date: displayDate(post.publishedOn),
        sourcePath: post.sourcePath,
      },
      options,
    ),
  ]);
  const { previous, next } = neighbors(snapshot, post);
  const translation = translationOf(snapshot, post);
  return {
    post,
    path,
    url,
    markdownPath: markdownPath(post),
    description: extractDescription(post),
    html: page.html,
    feedHtml: feed.html,
    toc: page.toc,
    og,
    share: shareLinks(post.title, url),
    ...(previous ? { previous: ref(previous) } : {}),
    ...(next ? { next: ref(next) } : {}),
    ...(translation ? { translation: ref(translation) } : {}),
  };
}

function alternatesFor(view: PostView): readonly Alternate[] {
  if (!view.translation) return [];
  const ja = view.post.locale === "ja" ? view.url : absoluteUrl(view.translation.path);
  const en = view.post.locale === "en" ? view.url : absoluteUrl(view.translation.path);
  return [
    { hreflang: "ja", href: ja },
    { hreflang: "en", href: en },
    { hreflang: "x-default", href: ja },
  ];
}

export async function buildSiteModel(snapshot: ContentSnapshot, buildOptions: BuildOptions): Promise<SiteModel> {
  const options: RenderContext = { ...buildOptions, assetsKey: assetsKey(buildOptions) };
  const defaultOg = await renderCached({ kind: "default", title: SITE_NAME }, options);
  const ordered = [...postsFor(snapshot, "ja"), ...postsFor(snapshot, "en")];
  const posts = await Promise.all(ordered.map((post) => buildPostView(snapshot, post, options)));
  const locales: Locale[] = posts.some((p) => p.post.locale === "en") ? ["ja", "en"] : ["ja"];
  const select = (locale: Locale, section: Section) =>
    posts.filter((p) => p.post.locale === locale && p.post.section === section);
  const ogDefault = { ogImagePath: defaultOg.path, ogImageAlt: SITE_NAME };

  const jaArticles = select("ja", "articles");
  const jaNotes = select("ja", "notes");

  const pages: Page[] = [
    {
      kind: "home",
      path: "/",
      locale: "ja",
      latestArticles: jaArticles.slice(0, HOME_LATEST_COUNT),
      latestNotes: jaNotes.slice(0, HOME_LATEST_COUNT),
      head: publicHead({
        locale: "ja",
        path: "/",
        description: copy.ja.siteDescription,
        ogType: "website",
        ...ogDefault,
        jsonLd: homeJsonLd("ja"),
      }),
    },
    listPage("ja", "articles", "Articles", jaArticles, copy.ja.articlesDescription, ogDefault),
    listPage("ja", "notes", "Notes", jaNotes, copy.ja.notesDescription, ogDefault),
  ];
  if (locales.includes("en")) {
    const enHome = listPage(
      "en",
      "articles",
      "Articles",
      select("en", "articles"),
      copy.en.articlesDescription,
      ogDefault,
    );
    const enNotes = select("en", "notes");
    pages.push(
      enNotes.length > 0 ? { ...enHome, notes: { groups: groupByYear(enNotes), count: enNotes.length } } : enHome,
    );
  }
  for (const view of posts) {
    pages.push({
      kind: "post",
      path: view.path,
      locale: view.post.locale,
      view,
      head: publicHead({
        locale: view.post.locale,
        path: view.path,
        title: view.post.title,
        description: view.description,
        ogType: "article",
        ogImagePath: view.og.path,
        ogImageAlt: view.post.title,
        publishedOn: view.post.publishedOn,
        markdownPath: view.markdownPath,
        alternates: alternatesFor(view),
        jsonLd: [
          blogPostingJsonLd({
            title: view.post.title,
            description: view.description,
            publishedOn: view.post.publishedOn,
            locale: view.post.locale,
            url: view.url,
            imageUrl: absoluteUrl(view.og.path),
          }),
        ],
      }),
    });
  }
  pages.push({
    kind: "notFound",
    path: NOT_FOUND_PATH,
    locale: "ja",
    head: { kind: "notFound", locale: "ja", title: `${copy.ja.notFoundTitle} | ${SITE_NAME}` },
  });
  return { posts, pages, defaultOg, locales };
}

function listPage(
  locale: Locale,
  section: Section,
  heading: string,
  posts: readonly PostView[],
  description: string,
  og: { readonly ogImagePath: string; readonly ogImageAlt: string },
): ListPage {
  const path = sectionPath(locale, section);
  const isEnglishHome = locale === "en" && path === homePath("en");
  return {
    kind: "list",
    path,
    locale,
    section,
    heading,
    groups: groupByYear(posts),
    count: posts.length,
    head: publicHead({
      locale,
      path,
      ...(isEnglishHome ? {} : { title: heading }),
      description,
      ogType: "website",
      ...og,
      jsonLd: isEnglishHome ? homeJsonLd("en") : [],
    }),
  };
}

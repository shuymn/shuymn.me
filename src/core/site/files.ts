import { SITE_NAME, absoluteUrl } from "./config.ts";
import { copy } from "./copy.ts";
import { renderMarkdownFile } from "./markdown-file.ts";
import type { SiteModel } from "./model.ts";
import { feedPath, renderRss } from "./rss.ts";
import { escapeXml } from "./xml.ts";

export type SiteFiles = Map<string, string | Uint8Array>;

export function renderSitemap(model: SiteModel): string {
  const urls = model.pages
    .filter((page) => page.kind !== "notFound")
    .map((page) => `<url><loc>${escapeXml(absoluteUrl(page.path))}</loc></url>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

export function renderRobots(): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${absoluteUrl("/sitemap.xml")}\n`;
}

const inlineText = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\[\]*_`<&~]/g, "\\$&");

export function llmsEntry(entry: { readonly title: string; readonly url: string; readonly description: string }) {
  return `- [${inlineText(entry.title)}](${entry.url}): ${inlineText(entry.description)}`;
}

function llmsPost(view: SiteModel["posts"][number]): string {
  return llmsEntry({ title: view.post.title, url: absoluteUrl(view.markdownPath), description: view.description });
}

export function renderLlms(model: SiteModel): string {
  const articles = model.posts.filter((p) => p.post.section === "articles");
  const japanese = articles.filter((p) => p.post.locale === "ja");
  const english = articles.filter((p) => p.post.locale === "en");
  const sections = [
    `# ${SITE_NAME}`,
    "",
    `> ${copy.ja.siteDescription}`,
    "",
    `Each link points to the raw Markdown of a post. HTML versions live at the same URL without the .md suffix. The RSS feed is ${absoluteUrl("/rss.xml")}.`,
    "",
    "## Articles",
    "",
    ...japanese.map(llmsPost),
    ...(english.length > 0 ? ["", "## English", "", ...english.map(llmsPost)] : []),
    "",
  ];
  return sections.join("\n");
}

export function renderSiteFiles(model: SiteModel): SiteFiles {
  const files: SiteFiles = new Map();
  for (const locale of model.locales) {
    const items = model.posts
      .filter((p) => p.post.locale === locale && p.post.section === "articles")
      .map((p) => ({
        title: p.post.title,
        url: p.url,
        publishedOn: p.post.publishedOn,
        description: p.description,
        contentHtml: p.feedHtml,
      }));
    files.set(feedPath(locale).slice(1), renderRss({ locale, items }));
  }
  files.set("sitemap.xml", renderSitemap(model));
  files.set("robots.txt", renderRobots());
  files.set("llms.txt", renderLlms(model));
  files.set(model.defaultOg.path.slice(1), model.defaultOg.png);
  for (const view of model.posts) {
    files.set(
      view.markdownPath.slice(1),
      renderMarkdownFile({
        title: view.post.title,
        description: view.description,
        publishedOn: view.post.publishedOn,
        locale: view.post.locale,
        canonicalUrl: view.url,
        body: view.post.markdown,
      }),
    );
    files.set(view.og.path.slice(1), view.og.png);
  }
  return files;
}

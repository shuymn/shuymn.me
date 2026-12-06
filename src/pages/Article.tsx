import { DOCUMENT_IDS } from "../core/markdown/render.ts";
import { shouldShowToc, nestToc } from "../core/markdown/toc.ts";
import { AUTHOR, REPOSITORY_BRANCH, REPOSITORY_URL } from "../core/site/config.ts";
import { copy } from "../core/site/copy.ts";
import { displayDate } from "../core/site/dates.ts";
import type { PostPage, PostRef } from "../core/site/model.ts";
import { Avatar, PersonalLinks } from "./Chrome.tsx";
import { HistoryIcon, MarkdownIcon } from "./icons.tsx";

function Toc(props: { readonly page: PostPage }) {
  const { toc, post } = props.page.view;
  if (!shouldShowToc(toc)) return null;
  return (
    <nav class="toc" aria-labelledby={DOCUMENT_IDS.tocLabel}>
      <p class="section-label" id={DOCUMENT_IDS.tocLabel}>
        <span lang="en">Contents</span>
        <span class="sr-only">{` (${copy[post.locale].tocLabel})`}</span>
      </p>
      <ol>
        {nestToc(toc).map((node) => (
          <li>
            <a href={`#${node.id}`}>{node.text}</a>
            {node.children.length > 0 ? (
              <ol>
                {node.children.map((child) => (
                  <li>
                    <a href={`#${child.id}`}>{child.text}</a>
                  </li>
                ))}
              </ol>
            ) : null}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function NavItem(props: { readonly item: PostRef; readonly label: string; readonly direction: "prev" | "next" }) {
  return (
    <a class={`post-nav-item post-nav-${props.direction}`} href={props.item.path} rel={props.direction}>
      <span class="post-nav-label">{props.label}</span>
      <span class="post-nav-title">{props.item.title}</span>
    </a>
  );
}

export function Article(props: { readonly page: PostPage; readonly avatar: string }) {
  const { view } = props.page;
  const { post } = view;
  const text = copy[post.locale];
  return (
    <>
      <article class="article">
        <header class="article-header">
          <h1>{post.title}</h1>
          <div class="meta-row">
            <div class="meta-start">
              <time datetime={post.publishedOn}>{displayDate(post.publishedOn)}</time>
            </div>
            <div class="meta-end">
              {view.translation ? (
                <a
                  href={view.translation.path}
                  hreflang={view.translation.locale}
                  lang={view.translation.locale}
                  aria-label={text.languageSwitchLabel}
                >
                  {text.languageSwitch}
                </a>
              ) : null}
              <a
                class="icon-link"
                href={view.markdownPath}
                type="text/markdown"
                aria-label={text.rawMarkdownLabel}
                title="Raw Markdown (.md)"
              >
                <MarkdownIcon />
              </a>
            </div>
          </div>
        </header>
        {post.statusNote ? (
          <aside class="status-note" role="note">
            {post.statusNote}
          </aside>
        ) : null}
        <Toc page={props.page} />
        <div class="prose" dangerouslySetInnerHTML={{ __html: view.html }} />
        <div class="article-footer">
          {post.repoPath ? (
            <div class="article-foot-meta">
              <a
                class="muted-action"
                href={`${REPOSITORY_URL}/commits/${REPOSITORY_BRANCH}/${post.repoPath}`}
                lang="en"
              >
                <HistoryIcon />
                <span>{text.sourceLinks.history}</span>
              </a>
            </div>
          ) : null}
          <footer class="author-box">
            <div class="author-identity">
              <Avatar src={props.avatar} size={36} />
              <div lang="en">
                <p class="author-name">{AUTHOR.name}</p>
                <p class="author-role">{text.role}</p>
              </div>
            </div>
            <div class="author-links">
              <PersonalLinks />
            </div>
          </footer>
        </div>
      </article>
      {view.previous || view.next ? (
        <nav class="post-nav" aria-label={text.postNavLabel}>
          {view.previous ? <NavItem item={view.previous} label={text.previous} direction="prev" /> : null}
          {view.next ? <NavItem item={view.next} label={text.next} direction="next" /> : null}
        </nav>
      ) : null}
    </>
  );
}

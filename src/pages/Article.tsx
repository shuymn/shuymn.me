import { DOCUMENT_IDS } from "../core/markdown/render.ts";
import { shouldShowToc, nestToc } from "../core/markdown/toc.ts";
import { AUTHOR, REPOSITORY_BRANCH, REPOSITORY_URL } from "../core/site/config.ts";
import { copy } from "../core/site/copy.ts";
import { displayDate } from "../core/site/dates.ts";
import type { PostPage, PostRef, PostView } from "../core/site/model.ts";
import { Avatar, PersonalLinks } from "./Chrome.tsx";
import { AlertIcon, BlueskyIcon, HistoryIcon, LinkIcon, MarkdownIcon, MastodonIcon, XIcon } from "./icons.tsx";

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

function Share(props: { readonly view: PostView }) {
  const { share, post } = props.view;
  const text = copy[post.locale].share;
  const external = { target: "_blank", rel: "noopener noreferrer" } as const;
  return (
    <div
      class="share"
      role="group"
      aria-label={text.groupLabel}
      data-share-url={share.url}
      data-share-path={share.fediversePath}
    >
      <span class="share-label" lang="en" aria-hidden="true">
        Share
      </span>
      <a class="share-link" href={share.x} {...external} aria-label={text.x} title="X">
        <XIcon size={14} />
      </a>
      <a class="share-link" href={share.bluesky} {...external} aria-label={text.bluesky} title="Bluesky">
        <BlueskyIcon />
      </a>
      <button
        type="button"
        class="share-link share-fediverse"
        hidden
        aria-haspopup="dialog"
        aria-label={text.fediverse}
        title="Mastodon"
      >
        <MastodonIcon />
      </button>
      <button type="button" class="share-link share-copy" hidden aria-label={text.copyLink} title="Copy link">
        <LinkIcon />
      </button>
      <span class="share-copy-status" role="status" lang="en"></span>
      <dialog class="share-dialog" aria-labelledby={DOCUMENT_IDS.shareDialogTitle} closedby="any">
        <form method="dialog">
          <h2 id={DOCUMENT_IDS.shareDialogTitle}>{text.fediverse}</h2>
          <div class="share-field">
            <label for={DOCUMENT_IDS.shareHost}>{text.hostLabel}</label>
            <input
              id={DOCUMENT_IDS.shareHost}
              class="share-input"
              name="host"
              type="text"
              inputmode="url"
              autocomplete="off"
              autocapitalize="none"
              spellcheck={false}
              autofocus
              placeholder="mastodon.social"
              aria-describedby={`${DOCUMENT_IDS.shareHostError} ${DOCUMENT_IDS.shareHostHint}`}
            />
            <div class="share-message">
              <p class="share-error" id={DOCUMENT_IDS.shareHostError} role="alert" data-message={text.hostError}></p>
              <AlertIcon class="share-error-icon" />
              <p class="share-hint" id={DOCUMENT_IDS.shareHostHint}>
                {text.hostHint}
              </p>
            </div>
          </div>
          <div class="share-dialog-actions">
            <button type="button" class="share-cancel">
              {text.cancel}
            </button>
            <button class="share-submit" value="share">
              {text.submit}
            </button>
          </div>
        </form>
      </dialog>
    </div>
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
          <div class="article-foot-meta">
            <Share view={view} />
            {post.repoPath ? (
              <a
                class="muted-action"
                href={`${REPOSITORY_URL}/commits/${REPOSITORY_BRANCH}/${post.repoPath}`}
                lang="en"
              >
                <HistoryIcon />
                <span>{text.sourceLinks.history}</span>
              </a>
            ) : null}
          </div>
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

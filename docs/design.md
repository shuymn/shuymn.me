# shuymn.me Design

Status: owner-approved scope. Provisional choices are marked in §3.3. The Pencil file is the visual reference for the shared layout and OGP card, and §4 specifies the Home, Posts list, and post UI.

## 1. Purpose and Non-Goals

shuymn.me is a personal blog published as fully static files. A custom Vite + `hono/jsx` builder renders Markdown posts in `posts/` into HTML, raw Markdown, RSS, a sitemap, `llms.txt`, and PNG OGP images, and Cloudflare Workers Static Assets serves them.

Non-goals:

- No CMS, admin surface, runtime Worker code, database, or render-time network fetch.
- No Astro, React, Tailwind, MDX, or client framework runtime.
- No machine translation. English pages exist only for hand-written files in `posts/en/`.
- No tag pages, search, comments, analytics, or pagination.
- No media hosting. Post images stay external URLs (see §8).

## 2. External Contracts

### 2.1 URL surface

The site uses `trailingSlash: "never"`. Every path below is a file in `dist/`, served with `html_handling: "drop-trailing-slash"`.

| Path | Content | Notes |
| --- | --- | --- |
| `/` | Home | Shu YAMANI’s intro with avatar, bio, and identity icons, then one `Posts` section with the latest five JA posts (full dates) and an `All posts →` link to `/posts` |
| `/posts` | JA posts list (heading `Posts`) | Every JA post, grouped by year, newest first, with a post count |
| `/posts/<slug>` | Post (all JA posts) | Title, then metadata with date, optional language switch, and raw Markdown icon. An optional status note and TOC precede the body. The footer row holds share actions (X, Bluesky, Mastodon-family, Copy link) at the start and, when a repository path is available, History at the end; the author box follows. Adjacent post navigation follows when a neighbor exists in the same locale |
| `/posts/<slug>.md` | Raw Markdown | `Content-Type: text/markdown; charset=utf-8` (from `_headers`; Cloudflare's default for `.md` omits the charset) and `Link: <https://shuymn.me/posts/<slug>>; rel="canonical"`. Discovered via `<link rel="alternate" type="text/markdown">` |
| `/rss.xml` | RSS 2.0 | Every JA post, full text in the `feed` variant |
| `/og/default-<hash8>.png`, `/og/<locale>/<slug>-<hash8>.png` | 1200×630 PNG | `<hash8>` is the first 8 hex digits of the SHA-256 of the PNG bytes |
| `/assets/avatar-<hash8>.webp` | 112×112 WebP avatar | Every page's avatar image. `<hash8>` follows the OGP convention over the WebP bytes. No `/avatar.png` is emitted |
| `/favicon.ico`, `/icon-192.png`, `/apple-touch-icon.png` | Site icons | Derived from the avatar: ICO with 16, 32, and 48px entries, a 192×192 PNG, and a 180×180 PNG. The PNGs use a 256-color palette and stay under 20 KB each. Unhashed root paths because browsers and crawlers probe them by convention |
| `/sitemap.xml` | XML sitemap | Every generated public HTML page; excludes 404 and ungenerated `/en` routes |
| `/robots.txt` | Robots | `User-agent: *`, `Allow: /`, `Sitemap: https://shuymn.me/sitemap.xml` |
| `/llms.txt` | Machine index | Site overview, `## Posts` listing every JA post, and `## English` listing every EN post when EN posts exist. Each entry links to its `.md` URL with a description. Titles and descriptions collapse whitespace to one line and escape inline Markdown syntax so their text survives parsing |
| `404.html` (fallback artifact) | Not found | Served by `not_found_handling: "404-page"` with status 404 on missing paths (direct `/404.html` redirects to `/404` under `drop-trailing-slash`). Has `noindex, nofollow` and no HTML canonical. A missing single-segment `/posts/<x>.md` 404, and `/en/posts/<x>.md` when EN posts exist, is served with the `.md` rule's `Content-Type: text/markdown; charset=utf-8` and HTTP canonical `Link`, so browsers show the 404 HTML as text; search engines ignore canonical signals on non-200 responses |
| `/en`, `/en/posts/<slug>`, `/en/posts/<slug>.md`, `/en/rss.xml` | English | Generated when `posts/en/` contains a post. `/en` is the EN posts list (heading `Posts`): every EN post grouped by year with a post count |
| `_redirects` | 301 rules | Permanent redirects from legacy `/sitemap-index.xml` and `/sitemap-0.xml` to `/sitemap.xml`, and from the retired `/articles` and `/notes` lists to `/posts`; all 23 legacy `/posts/<slug>` URLs are preserved directly |

Requests to `/writing` and `/archive` return 404 with no redirect. `/posts` (the list, `dist/posts.html`) and `/posts/<slug>` (posts in `dist/posts/`) share the prefix; `/posts/` redirects to `/posts` under `drop-trailing-slash`.

Static response headers (generated into `dist/_headers` from the emitted files; the rule count does not grow with the number of posts, and the build still fails explicitly above Cloudflare's 100-rule limit):

- One placeholder rule per locale with Markdown: `/posts/:slug.md` with `Content-Type: text/markdown; charset=utf-8` and `Link: <https://shuymn.me/posts/:slug>; rel="canonical"`, and `/en/posts/:slug.md` likewise only when an EN post exists. `:slug` matches a single path segment. Production serves `.md` as `text/markdown` without a charset unless the rule sets it, and the rule also applies to a missing single-segment `.md` 404. The build fails if it emits a `.md` file outside `posts/<slug>.md` or `en/posts/<slug>.md`.
- Each emitted `.txt` file gets an exact path rule with `Content-Type: text/plain; charset=utf-8`. Missing `.txt` URLs receive the HTML 404 response.
- Exact path rule per emitted `/assets/<file>` (CSS, JS, and the avatar): `Cache-Control: public, max-age=31536000, immutable`. Exact rules prevent immutable caching on 404 responses for missing asset paths.
- `/og/*` images get no cache rule and keep the default revalidating cache.
- `/*`: `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.

### 2.2 Authoring contract

- **Paths.** JA posts live in `posts/YYYY-MM-DD-<slug>.md` and EN posts in `posts/en/YYYY-MM-DD-<slug>.md`.
- **Slug and date.** The slug is the whole extensionless filename, so the date prefix is part of the URL. The slug must match `^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$`, and the prefix must be a real calendar date. `publishedOn` (`YYYY-MM-DD`) comes from that prefix. Neither the slug nor the date is ever stored in frontmatter.
- **Frontmatter.** Valibot `v.strictObject` rejects unknown keys, and the YAML parser rejects duplicate keys. The loader rejects characters forbidden by XML 1.0 before trimming frontmatter text.
  - `title`: required trimmed non-empty string.
  - `description`: optional trimmed non-empty string.
  - `statusNote`: optional trimmed non-empty string, rendered as a callout.
  - There is no `section` key: every post belongs to the single Posts collection of its locale, and any `section` value (including the retired `articles` and `notes`) fails as an unknown key.
  - (`tags` is intentionally deferred until tag rendering exists; do not silently accept unused frontmatter fields.)
- **Snapshot invariants.** Validated identically in core after `ContentSource.load()` for every adapter (file or in-memory). The build fails when any of these is broken:
  - Slugs match `^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$`, dates are real calendar dates, and `publishedOn` equals the slug's date prefix.
  - Slugs are unique per locale.
  - `title`, optional `description`, optional `statusNote`, and `markdown` body are trimmed non-empty strings.
- **Ordering.** Lists sort by `publishedOn` descending, then by slug descending, so same-day posts get a stable order. "Previous" means the next older post in the same locale, and "Next" the next newer one.
- **Line endings.** The source uses LF line endings and is UTF-8 without a BOM.

### 2.3 Markdown subset

Bodies are CommonMark + GFM only: tables, strikethrough, task lists, autolink literals, and footnotes. They must not contain raw HTML nodes or disallowed URL schemes (ordinary text such as `{value}` remains plain text under CommonMark). The build enforces these rules rather than dropping content silently:

- **Raw HTML.** Any mdast `html` node fails the build.
- **URL protocol policy.** Every Markdown link and image destination is validated before serialization: allowed schemes are `http:`, `https:`, `mailto:`, relative paths, and `#fragment`. Disallowed schemes (such as `javascript:`, `data:`, `vbscript:`) fail the build.
- **Hard breaks.** Hard breaks are written only as a trailing unescaped backslash (`\`). Trailing spaces or tabs outside fenced code fail the build, so no invisible break exists. An unescaped backslash that ends a paragraph or heading also fails the build (CommonMark renders it as a literal `\`); an intentionally escaped trailing `\\` (even number of trailing backslashes) remains valid.
- **No typographic rewriting.** There is no SmartyPants step. Straight quotes and `--` render exactly as written.
- **Heading IDs.** IDs come from github-slugger, the same algorithm as the legacy site's `rehype-slug`. Japanese text is kept, empty slugs use `section`, and duplicates get `-1`, `-2` suffixes. The slugger first reserves the page's own IDs (`main`, `toc-label`, and the share dialog's `share-dialog-title`, `share-host`, `share-host-error`, `share-host-hint`) and the footnote IDs, so `## Main` becomes `main-1` and `## footnote-label` becomes `footnote-label-1`. Editing a heading can change its ID.
- **Footnotes.** Each citation and note has a unique ID, even when citation suffixes collide with another note's name. Each backlink targets the matching citation. The GFM footnote heading is excluded from the TOC and heading anchors.

The pipeline is one ordered chain: `unified` → `remark-parse` → `remark-gfm` → contract checks (raw HTML, URL protocol policy, hard breaks) → `remark-rehype` (`allowDangerousHtml: false`) → footnote and heading IDs → variant transforms → `rehype-stringify`. `render(markdown, variant, options)` returns `{ html, toc }` (and `extractDescription` shares the same mdast parser). It has two variants.

**`page` variant**

- **Code blocks.**
  - Shiki highlights with `themes: { light, dark }` and `defaultColor: false`, emitting `--shiki-light`/`--shiki-dark` per token. CSS resolves them with `light-dark()`.
  - Shiki loads only the languages on an allowlist. A fence with an unknown or missing language renders as plain text, and its label shows the info string or `text`.
  - Each block is wrapped in `<figure>` with a header holding the language label, an empty `role="status"` element, and a Copy button. The `<pre>` has `tabindex="0"`, `role="region"`, and `aria-label="<lang> code"`.
- **Heading anchors.** H2–H4 get a sibling permalink with a decorative SVG hash and an accessible name derived from the heading. The heading itself keeps its authored text.
- **TOC.** H2–H3 entries (`depth`, `id`, `text`) are returned as `toc`. The page shows them as a nested `<ol>` only when there are 3 or more.

**`feed` variant**

- Code renders as plain `<pre><code class="language-x">` with no inline color variables, Copy UI, or heading anchors.
- Relative URLs and `#fragment` links are resolved against the article's canonical URL (e.g., `https://shuymn.me/posts/<slug>`), so `#details` resolves to `https://shuymn.me/posts/<slug>#details` rather than the site root.
- Tables are wrapped in a scrollable container on narrow viewports in the `page` variant so wide tables (`organize-mobile-lines`) remain readable at 390px.

### 2.4 Derived metadata

- **`description`.** Use frontmatter `description` when set. Otherwise take the first top-level mdast `paragraph` with non-empty plain text (images and HTML excluded), collapse whitespace, and if it is longer than 120 grapheme clusters cut it to 119 and append `…`. A post with no paragraph falls back to its `title`. List pages and `/` use fixed component-owned descriptions. Every public page has a non-empty description.
- **Share links.** Share text is the title, a newline, and the canonical post URL. X gets `https://x.com/intent/tweet?text=<title>&url=<canonical URL>`, Bluesky gets `https://bsky.app/intent/compose?text=<share text>`, and Mastodon-family servers get `https://<host>/share?text=<share text>`, each value encoded with `encodeURIComponent`. Every target receives the full title and URL with no length guard: each composer is editable before posting, and Bluesky counts a link at its shortened display length, so a raw intent text over 300 grapheme clusters can still post there. A very long title can still exceed a limit: X counts a URL as 23 characters and allows 280, and Bluesky allows 300 after shortening links (a title of 138 `. ` pairs reaches 301). The reader then shortens the draft in the composer.
- **Dates.** `publishedOn` has no time zone. All outputs derive from one publication instant (`00:00:00` in `SITE_TIME_ZONE` = `+09:00`):
  - ISO 8601 (`article:published_time`, JSON-LD `datePublished`): `YYYY-MM-DDT00:00:00+09:00`.
  - RSS 2.0 `pubDate` and `lastBuildDate` use the Gregorian weekday, the four-digit source year, and JST midnight, as in `Wed, 29 Feb 0096 00:00:00 +0900`.
  - Visible page and OGP dates: `YYYY.MM.DD`.
- **Head metadata.** Every HTML page carries `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, `<meta name="color-scheme" content="light dark">`, and the icon links `<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">`, `<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">`, and `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`. Every HTML page except 404 additionally has:
  - `<title>`, `description`, and a self-referencing canonical.
  - `og:type` (`website`/`article`), `og:url`, `og:site_name`, `og:locale` (`ja_JP`/`en_US`), `og:title`, `og:description`, `og:image` (absolute URL), `og:image:width` 1200, `og:image:height` 630, and `og:image:alt`.
  - `article:published_time` on articles.
  - Twitter `summary_large_image` with `twitter:title`, `twitter:description`, `twitter:image`, and `twitter:creator` `@shuymn`.
  - `<link rel="alternate" type="application/rss+xml">` pointing to the feed for the page's locale.
  - Exactly one `<script type="speculationrules">` holding the document rule `{"prefetch":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":["/*.md","/*.xml","/*.txt"]}}]},"eagerness":"moderate"}]}`. Supporting browsers prefetch a same-origin page link once the user signals intent, such as hovering or pressing it; raw Markdown, feeds, sitemap, and text files are excluded, and other browsers ignore the block.
- **JSON-LD.** `/` and `/en` each have `Person` (name `Shu YAMANI`, URL `https://shuymn.me/`, and `sameAs` for GitHub, Kopje, and X) and `WebSite`. Posts have `BlogPosting`: `headline`, `description`, `datePublished`, `inLanguage`, `url`, `mainEntityOfPage`, `image`, and `author` (the same `Person`, including its URL). The serializer uses `JSON.stringify(value).replaceAll("<", "\\u003C")` inside `<script type="application/ld+json">` so `</script>` cannot break out of the script element.
- **`.md` output.** Generated from the `Post` model (expanding the legacy title-only frontmatter to `title`, `description`, `published`, `lang`, `canonical`) followed by the exact source body bytes starting immediately after the closing frontmatter delimiter line (`---` + `\n`), preserving leading blank lines and final newline byte for byte.
- **RSS.** RSS 2.0 with `content:encoded` (full `feed` HTML in CDATA, safely splitting any `]]>` sequence), `description` (the resolved description), `pubDate` (RFC 822 `+0900`), `guid isPermaLink="true"` (the canonical URL), and `atom:link rel="self"`. Every post in the feed’s locale is included, with no item limit.
- **Sitemap.** Uses `<loc>` only. `lastmod` is omitted because file times are not reproducible in CI.

### 2.5 Localization

- Locales form the closed set `ja` (default, unprefixed, `<html lang="ja">`) and `en` (`/en` prefix, `<html lang="en">`). The shared top-level nav label (`Posts`) stays the same in both locales while accessible labels, language-switch copy, and 404 text are localized per locale.
- **No EN posts.** When `posts/en/` is empty or missing, the build emits no `/en*` file and no `/en` link, `hreflang`, or language switch.
- **EN posts exist.** `/en` lists every EN post by year under the `Posts` heading with a post count. The EN header's only nav link, `Posts`, points to `/en`; no header link crosses locales. `/en/rss.xml` carries every EN post. Previous and next links stay within the same locale. Standalone EN posts are permitted. When a JA/EN pair shares a slug, both pages emit a visible switch and reciprocal absolute `hreflang` links (`ja`, `en`, and `x-default` pointing to the JA URL). Unpaired pages omit `hreflang`.
- Nothing in the HTML marks a page as auto-translated.

### 2.6 OGP images

- **Card.** One 1200×630 template follows the `OGP Card` frame:
  - Dark `bg-page`.
  - Top signal bar (8px) and bottom glitch line (6px) at full bleed, under a 1px `border-subtle` frame stroke drawn inside the edge.
  - Title in Noto Sans JP Bold at 72px (`text-ogp-title`), on up to 3 lines.
  - Footer with the 72px avatar, `shuymn.me` in JetBrains Mono Bold at 34px (`text-ogp-meta`), and the date in JetBrains Mono Regular at 34px (`text-ogp-meta`). Link previews show the card at roughly 500px wide, where these sizes keep the footer at about 14px.
  - The default card shows the site title and no date.
  - The avatar is the committed `assets/avatar.png`. With the other inputs unchanged, every card hash stays fixed until that file changes.
- **Fonts.** Satori and `@resvg/resvg-js` render from committed static TTF subsets in `assets/fonts/` (`NotoSansJP-Bold.subset.ttf`, `JetBrainsMono-Bold.subset.ttf`, `JetBrainsMono-Regular.subset.ttf`, plus `OFL.txt`). `scripts/subset-fonts.py`, run with `uv run`, rebuilds them reproducibly. The subsets cover JIS X 0208 level 1–2, ASCII, Latin-1 Supplement, and Japanese punctuation (Noto) and Basic Latin + Latin-1 Supplement (JetBrains Mono). resvg system-font loading is disabled, and the build never fetches anything over the network.
- **Line wrapping.**
  - Japanese titles wrap at BudouX phrase boundaries, and segments are further split at ASCII spaces so English wraps at word boundaries.
  - Each segment is an unbreakable inline box.
  - The renderer measures segments with the committed font metrics against the explicit 1,032px title box width budget. Every final line's measured advance width must fit within 1,032px, with at most 3 lines: if the title overflows width or line count at 72px, it steps down through 64, 56, 48, and 40px. A title (including any single unbreakable token) that still overflows width or exceeds 3 lines at 40px fails the build.
- **Glyph check.** Every non-whitespace code point of every rendered string must exist in the `cmap` of the face that draws it, or the build fails with the post path and the missing characters.
- **Determinism.** The same inputs produce the same PNG bytes on the same platform, so the content hash is stable and a URL changes only when its image does.

## 3. Architecture

### 3.1 Module boundaries

| Path | Responsibility | May import |
| --- | --- | --- |
| `src/core/content/` | Frontmatter schema, filename parsing, `ContentSource`, `FileContentSource`, snapshot validation, ordering, translation pairs | Valibot, `node:fs` (in `FileContentSource` only) |
| `src/core/markdown/` | `render(markdown, variant, options)`, `extractDescription(markdown, title)`, TOC, contract checks, Shiki setup | unified ecosystem, Shiki, `src/design/` |
| `src/core/site/` | Route registry, head metadata, JSON-LD, RSS, sitemap, robots, `llms.txt`, `.md` serialization, `_headers` generation, share text and intent URLs | `src/core/*` |
| `src/core/og/` | `OgCard` data → PNG, BudouX wrapping, glyph check | Satori, resvg, BudouX, `src/design/` |
| `src/design/` | `tokens.ts` (the single source for colors, type scale, and spacing), generated CSS custom properties, Shiki themes, stylesheets | nothing outside `src/design/` |
| `src/pages/` | `hono/jsx` page and layout components; pure functions of route data | `src/core/` types, `src/design/` |
| `src/render.ts` | Side-effect-free SSR render entry exporting `renderSite()` for both dev middleware and `scripts/build.ts`; its file map includes the hashed avatar, so dev serves it too | `src/core/*`, `src/pages/*`, `src/design/*` |
| `src/client/` | Theme toggle, Copy buttons, share dialog, and the DOM-free server hostname normalizer (unit-tested) | DOM only |
| `src/review/` | Local HTML preview review server, strict submission schemas, target and output-path guards, Markdown source-line mapping, Markdown/JSON formatters, HTML overlay injection, and browser highlight/drawer UI (`src/review/client/`) | Valibot, Vite, `src/core/*`, `scripts/vite-site.ts` (never bundled into `dist/`) |
| `scripts/vite-site.ts` | Shared site Vite configuration factory for dev rendering and client asset builds, supporting optional local review HTML transforms | Vite, `scripts/site-inputs.ts`, `src/design/css.ts`, `src/core/site/model.ts` |
| `scripts/review.ts` | Local HTML preview review CLI (`pnpm run review` / `pnpm --silent run review --format json`) writing status to `stderr` and structured feedback to `stdout` (plus optional atomic no-clobber `--out`) | `src/core/content/*`, `src/review/*` |
| `scripts/build.ts` | Rejects output paths that overlap either the default or selected post corpus, including resolved EN directories, before cleaning. Builds Vite client assets, loads `src/render.ts` through Vite's SSR module runner, and writes HTML/MD/RSS/sitemap/OGP/static files/`dist/_headers`/`dist/_redirects` | everything |
| `vite.config.ts` | Side-effect-free default Vite config for `pnpm run dev` and `pnpm run build` with zero `src/review/` imports | `scripts/vite-site.ts` |

`src/core/` and `src/design/` have no dependency on Vite, Hono, or the DOM, and use erasable-syntax `.ts` with explicit `.ts` import specifiers and `import type` so `node:test` runs them directly with Node 24 built-in type stripping. Node cannot strip `.tsx`, so `scripts/build.ts` loads `src/render.ts` (and `src/pages/`) through Vite's SSR module runner. The route registry is the single list of public pages; sitemap and `llms.txt` derive from it, `dist/_headers` derives from the emitted files, and `dist/` contract tests also independently walk emitted files.

Retired with this rebuild:

- Astro, React, Tailwind, Biome, and zod.
- `src/content/posts/` and `scripts/project-local-content.mjs`. Its description stripper deleted every `-`, which turned `14-inch` into `14inch`.
- The Astro i18n `fallback`, which rendered empty EN links, and the auto-translation notice strings.
- `public/og-default.svg`.
- The `dist/server/wrangler.json` deploy path.

### 3.2 `ContentSource` boundary and NIP-23 mapping

```ts
interface ContentSource { load(): Promise<ContentSnapshot> }
type ContentSnapshot = { readonly posts: readonly Post[] }
```

A `Post` has the following fields: `locale`, `slug`, `publishedOn`, `title`, `description?`, `statusNote?`, `markdown`, `sourcePath` (diagnostic), and `repoPath?` (optional git-relative path for the public History link). Snapshot validation in §2.2 runs in core whatever the source, and every output derives from the snapshot.

A future Nostr source would read a signed, owner-exported NIP-23 snapshot committed to the repository. CI never fetches from a live relay or holds the owner's private key. This is a conceptual mapping note only (not part of cutover acceptance; multi-locale event identity is intentionally left open):

| `Post` | NIP-23 `kind:30023` |
| --- | --- |
| `slug` | `d` tag (multi-locale identity TBD) |
| `title` | `title` tag |
| `description` | `summary` tag |
| `publishedOn` | `published_at` (00:00 `SITE_TIME_ZONE`, in seconds) |
| `locale` | NIP-32 `L`/`l` language label |
| `markdown` | event `content` (the CommonMark + GFM subset of §2.3) |

### 3.3 Decisions

| Decision | Status | Rationale |
| --- | --- | --- |
| Vite 8 + `hono/jsx` custom static builder | Settled | Five page types and no hydration; avoids churn from framework major versions |
| `posts/` read directly as the single source | Settled | The projection layer only copied bodies |
| Strict CommonMark + GFM, build failure on raw HTML | Settled | Keeps every source, including a future Nostr one, rendering identically and safely |
| Backslash-only hard breaks; trailing whitespace and block-final `\` fail the build | Settled | The corpus already uses `\`; the rule removes invisible markup and stray literal backslashes |
| Two render variants (`page`, `feed`) | Settled | Feed readers drop CSS variables and need absolute URLs |
| Custom Shiki light/dark themes built from `tokens.ts` | Settled | Built-in `github-light`/`github-dark` comment color reaches only 4.28:1 and 3.85:1 on `bg-code` |
| One Posts collection per locale: no `section` frontmatter; `/posts` (JA) and `/en` (EN) list every post; Home, RSS, `llms.txt`, and adjacent navigation cover every post; `/articles` and `/notes` 301 to `/posts` | Settled | Owner decision (2026-12-16); supersedes the earlier Articles/Notes split with Article-only RSS and `llms.txt`. Authors no longer classify each post, and feed readers and `llms.txt` consumers receive every post instead of 8 of the 23 legacy posts. The 301s keep existing links to the two old lists working |
| Code uses MIT and post content uses CC BY 4.0 | Settled | The site footer links to the content license |
| B-Center article typography at 720px | Settled | Centered desktop titles and metadata, start-aligned mobile headers, and clearer separation between headings and prose |
| Content-hashed OGP paths `/og/default-<hash8>.png` and `/og/<locale>/<slug>-<hash8>.png` | Settled | A changed card gets a new URL, permitting a fresh fetch once consumers re-read page metadata |
| `.md` regenerated from the `Post` model | Settled | Gives the same output for any `ContentSource`; expands public frontmatter (`description`, `published`, `lang`, `canonical`) while preserving exact body bytes |
| Generated `dist/_headers` with a corpus-independent rule count: placeholder `Content-Type` and `Link` rules for `.md`, exact rules for `/assets/*` and `.txt`, no cache rule for `/og/*` (budget <= 100) | Settled | One exact rule per `.md` and OGP image capped the blog at about 46 JA posts. Wrangler's asset worker applies placeholder and splat rules to 404 fallback responses too. For `.md` a missing single-segment path's 404 gets the Markdown MIME and a canonical `Link`, so its HTML shows as text and search engines ignore the canonical; the rule must set the MIME because Cloudflare's default `text/markdown` has no charset, and every existing Japanese `.md` decoding correctly matters more than that 404's rendering. For hashed files a splat would let a browser cache a 404 as immutable for a year during deploy propagation or after a rollback that re-emits an old hash, so `/assets/*` keeps exact rules (a constant set) and `/og/*` drops immutable caching, which link-preview crawlers barely use |
| Permanent 301 redirects for `/sitemap-index.xml` and `/sitemap-0.xml` to `/sitemap.xml` | Settled | Preserves existing crawler discovery across the Astro sitemap cutover |
| Avatar served as content-hashed `/assets/avatar-<hash8>.webp` (lossy q85, ≤ 4 KiB); `assets/avatar.png` stays the OGP input | Settled | The unhashed `/avatar.png` (16.8 KB) was revalidated on every navigation; the hashed WebP (1.9 KB) is immutable-cached. Lossless WebP is 14 KB. Keeping the PNG as the OGP input leaves every `/og/*` hash unchanged |
| Speculation rules prefetch (not prerender) same-origin pages with `moderate` eagerness, excluding `.md`, `.xml`, and `.txt` | Settled | Prefetch costs little CPU and memory and runs no script speculatively. The HTML is small and its CSS/JS are already immutable-cached, so prerender would add little. It is a progressive enhancement that other browsers ignore |
| Share actions on posts: plain X and Bluesky intent links (`target="_blank"`, `rel="noopener noreferrer"`), a script-revealed Mastodon-family dialog that remembers a server hostname in `localStorage`, and Copy link | Settled | Owner decision (2026-12-09). The intent links work without JS. The fediverse has no central intent endpoint, so the reader names a server; Mastodon and Misskey both accept `/share?text=`, and only a validated hostname enters the opened URL. `noreferrer` suppresses the Referer header, which would add nothing because the post URL is already in the query |
| Share actions add no request before the reader activates one, and no third-party script, embed, analytics, or share count | Settled | Owner decision (2026-12-09). The share feature sends nothing while a post is read (post images are author content and outside this rule); sharing contacts only the target the reader chose |
| Site icons (`favicon.ico` 16/32/48, `icon-192.png`, `apple-touch-icon.png`) derived from `docs/design/avatar.png` by `scripts/build-avatar.py` | Settled | Owner decision (2026-12-07). The 32px-only favicon was the sole icon; larger icons serve search results and home-screen shortcuts (iOS uses `apple-touch-icon`). The ICO declares its sizes so browsers prefer it for tabs, and the PNG icons use a 256-color palette (about 10 KB each instead of 39–44 KB) with no visible difference |
| No `Content-Security-Policy` or `frame-ancestors` header | Settled | The build publishes owner-controlled Markdown and rejects raw HTML, and the pages take no visitor submissions and perform no server-side writes. A hash-based `script-src` would add build maintenance only as defense in depth, an `img-src` allowlist would also have to cover redirect destinations of external post images, and nothing on the pages needs protection from framing. Revisit script restrictions before rendering content or data the owner did not write or loading third-party scripts, and framing restrictions before adding sensitive interactions or when blocking third-party embedding becomes a requirement. The share dialog's hostname field stays in the browser and only selects the `https://<host>/share` target |
| Local HTML preview review (`pnpm run review` / `pnpm --silent run review --format json`) | Settled | Runs strictly on loopback (`127.0.0.1`) with strict `Host`, `Origin`, `Sec-Fetch-Site`, framing headers, and a per-session `X-Review-Token`. Uses non-destructive browser highlights and a review drawer to emit structured Markdown or JSON feedback on `stdout` (and optional atomic no-clobber `--out`), with zero `dist/` output impact, zero new dependencies, and zero production client JS budget impact |
| OGP title size steps 72 → 64 → 56 → 48 → 40 px with 1,032px line-width budget | Provisional | 22 of the 23 current titles fit at 72px and `2021-02-21-anger-management` steps to 64px because its first BudouX phrase is 1,080px at 72px; the 56, 48, and 40px steps keep accepting every title the previous 56 → 48 → 40 steps accepted |
| No SmartyPants | Provisional | One post (`2021-04-24-…`) changes from curly to straight quotes compared with the legacy site; needs owner visual sign-off |
| Rewrite the single raw HTML use `CO<sub>2</sub>` as `CO₂` | Provisional | Required by the raw-HTML rule; it is the only source edit that changes characters (alongside the 7 stray terminal `\` deletions) |

### 3.4 Toolchain and supply chain

- **Runtime and packages.**
  - Node.js 24 (`.node-version`) and pnpm (`packageManager` field).
  - `pnpm-workspace.yaml` sets `minimumReleaseAge: 4320` (applied during lockfile resolution/updates, including automated updates; `.npmrc` registry must provide publication timestamps) and explicitly denies package install scripts via `allowBuilds` (`false` for `esbuild`, `lefthook`, `sharp`, `workerd`, replacing legacy `onlyBuiltDependencies`).
  - Direct dependencies use exact versions.
- **Pinned versions.** `vite@8.4.1`, `hono@4.13.23`, `valibot@1.5.0`, and `typescript@7.0.2` (`tsc --noEmit`, with `erasableSyntaxOnly` and `jsxImportSource: "hono/jsx"`).
- **Quality gates.**
  - `oxlint --type-aware --deny-warnings` (with pinned `oxlint-tsgolint` backend) and `oxfmt --check`.
  - `node:test`: `pnpm test` runs the core unit tests, and `pnpm run test:dist` runs the contract tests against a built `dist/`.
  - `lefthook` (migrated from Biome to `oxlint` + `oxfmt`) and `commitlint`.
- **CI (`ci.yml`).** Preserves SHA-pinned actions, `contents: read`, `persist-credentials: false`, and `pnpm install --frozen-lockfile`. Runs `lint`, `fmt`, `typecheck`, `test`, `build`, `test:dist`, determinism check, and `deploy:dry-run`. No legacy Astro or CMS environment variables (`ASTRO_TELEMETRY_DISABLED`, `EMDASH_RUNTIME`, `CF_ACCESS_TEAM_DOMAIN`).
- **Deploy (`deploy.yml`).** Runs quality gates (`lint`, `fmt`, `typecheck`, `test`, `build`, `test:dist`) for the same commit before deploying, restricts `workflow_dispatch` deployment to `refs/heads/main`, deploys with `pnpm exec wrangler deploy` against the root `wrangler.jsonc`, and keeps Cloudflare credentials in the deploy step only.

### 3.5 Cloudflare Static Assets

`wrangler.jsonc` is assets-only (no `main`):

- `name: "shuymn-me"`, `workers_dev: false`, `preview_urls: false` (production custom domain `shuymn.me` binding is dashboard-managed; verifying that binding is a cutover prerequisite outside local dry-run).
- `assets: { directory: "./dist", html_handling: "drop-trailing-slash", not_found_handling: "404-page" }`.
- `compatibility_date: "2026-04-28"` (pinned).
- No `r2_buckets`, `kv_namespaces`, `images`, or `nodejs_compat`.

HTML files are written as `dist/<route>.html` (`dist/index.html` for `/`). Raw Markdown sits beside them as `dist/posts/<slug>.md`.

## 4. Visual and Accessibility Contract

Web tokens are defined in `src/design/tokens.ts`. Use the `.pen` file for the shared shell and OGP reference, and the layouts below for the current routes.

**Color tokens.** Text and accent tokens meet ≥4.5:1 on `bg-page`, `bg-subtle`, and `bg-code` (minimum: light `text-muted` 4.77:1). `border-strong` meets ≥3:1 for non-text UI.

| Token | Light | Dark |
| --- | --- | --- |
| `bg-page` / `bg-subtle` / `bg-code` | `#FBFCFC` / `#EFF5F4` / `#ECF3F2` | `#071012` / `#0D1B1E` / `#0A1518` |
| `border-subtle` / `border-strong` | `#D6E3E0` / `#758F8A` | `#1A2F33` / `#527370` |
| `text-primary` / `text-secondary` / `text-muted` | `#0B1716` / `#3B524E` / `#55706B` | `#E6F2F0` / `#8EABA7` / `#73918D` |
| `text-body` | `#263B38` | `#C6D9D6` |
| `accent` / `accent-hover` / `focus-ring` | `#087560` / `#065C4B` / `#087560` | `#3FD0BA` / `#7FE6D6` / `#64EBD8` |
| `backdrop` (modal dialog backdrop) | `#0B171659` | `#000000A6` |

**Signal bar.** A 3px hard-stop gradient of `#063B59`, `#0A5C4B`, `#00A87E`, `#64EBD8`, and `#B4FBF4`, with stop positions responsive to width.

**Font roles.**

| Stack | Roles |
| --- | --- |
| `--font-sans` | Prose, headings, Home section headings and all-posts links, TOC label, author role, History, share label and Copy link status, adjacent post labels, and footer attribution |
| `--font-mono` | Site brand, footer RSS and llms.txt links, dates, counts and year labels, inline code, code blocks, code headers, and the share dialog's server hostname field |

Dates, counts, and year labels use tabular figures.

**Type and layout.**

- Web pages use the system font stack only. The TTFs in `assets/fonts/` are used only to build OGP images.
- Sizes are rem equivalents of 12, 13, 14, 16, 20, 24, 28, and 32px. Line heights are 1.35, 1.5, 1.7 (code), and 1.85 (body).
- Content is at most 720px wide with a 20px gutter, an 80px date column on desktop (stacking date above title below 40rem), and main padding of 56px top and 80px bottom.
- Article paragraphs and list items use `text-body`, and headings use `text-primary`. At a 16px root, H2/H3/H4 are 24/20/16px. The SVG hash is centered on the first line with an optical offset of 0.05em. Its widths are 1.0625rem, 0.9375rem, and 0.8125rem respectively. H2 retains −0.01em tracking and its divider. An H2 that starts the prose has an 8px top margin.
- Home places one `Posts` section (bold section heading, `All posts →` link, and the post list with full dates) directly after the intro, spaced by `main`'s gap. `/posts` and `/en` use the same `Posts` page header with a post count, `<h2>` year groups, and primary title color.
- The article header starts with the title, followed by the date and the translation and Markdown actions. At widths of 40rem and above, the title and metadata are centered and a muted `·` separates the metadata groups. Below 40rem, the title aligns to the start and the metadata groups sit at opposite edges. Article main padding is 2.5rem top and 3.5rem bottom on desktop, then 2rem top and 3rem bottom below 40rem.
- A footer row sits directly above the author box on every post: share actions at the start and, when a repository path is available, the History action at the end. The row fits on one line at 390px; on narrower screens it may wrap, with History kept at the end edge. The author box has a 36px avatar, the name and role, and the identity links. Previous and next occupy the first and second columns respectively at widths of 40rem and above. Below 40rem, they stack in one column. The navigation is present when either neighbor exists.
- The footer pairs `© Shu YAMANI · CC BY 4.0` with RSS and llms.txt links on the opposite side. History, the share label, the Copy link status, and footer attribution use centered flex items and apply `text-box: trim-both cap alphabetic` directly to the short Latin labels. The copyright symbol uses a fixed Latin font and normalized line height. Browsers that lack text-box trimming use normal font metrics.

**Theme.**

- `<meta name="color-scheme" content="light dark">`, `:root { color-scheme: light dark }`, and semantic tokens written with `light-dark()`.
- Theme-dependent colors are never registered with `@property` `<color>`.
- The toggle cycles `system → light → dark`, persists to `localStorage`, and sets `color-scheme` through `data-theme` on `<html>`.
- A tiny inline `<head>` script applies the stored choice before first paint.
- The toggle, Copy, Mastodon-family share, and Copy link buttons ship `hidden` and are revealed by script; the share dialog ships closed. All executable client JS together is under 2 KB gzipped; the JSON-LD and speculation rules data blocks do not count.

**Accessibility invariants.**

- **Landmarks and labels.**
  - The page has a skip link and the landmarks `header`, `nav`, `main`, `article`, and `footer`.
  - The header nav holds one `Posts` link (`/posts`, or `/en` in the EN header) before the theme toggle. It uses `aria-current="page"` and an underline strictly on that exact list URL.
  - The TOC is a static list of fragment links.
- **Focus.** `:focus-visible` uses an `outline` with `outline-offset` in `focus-ring`.
- **Sizing.**
  - Header, footer, and code header bars take their height from padding, never from a fixed `height`/`block-size`.
  - The theme toggle, Copy button, share actions, and article Markdown action have targets of at least 24×24 CSS px. The identity links have targets of at least 28×28 CSS px. The first icon aligns optically with the Home intro text, and the author icons align toward the right edge on desktop and the start edge below 40rem.
- **Text wrapping.** Headings and the intro use `text-wrap: balance`. Prose paragraphs and list items use `text-wrap: pretty`. H1–H4 use `text-spacing-trim: trim-start` for leading full-width punctuation where supported.
- **Code blocks.** They scroll horizontally (`overflow-x: auto`).
- **Copy button.** The visible label stays `Copy`, and visually hidden text completes a stable name per block (`Copy bash code`, numbered `Copy bash code 1`, `Copy bash code 2` when a language repeats). The result (`Copied` / `Failed`) goes into a sibling `role="status"` element that exists in the HTML before any click and sits outside the button, so the button's name never changes. Each click cancels the previous announcement and reset. The 2-second reset starts when the animation frame writes the latest result, and the button is never disabled.
- **Share actions.**
  - X, Bluesky, Mastodon-family, and Copy link appear in that order in a group with a localized accessible name ("この記事を共有" / "Share this post"); the visible `Share` label is hidden from assistive technology. Each action has a localized accessible name and a tooltip, and its icon follows the core icon rules.
  - X and Bluesky are links that open a new tab with `rel="noopener noreferrer"` and work without JS.
  - Dialog structure: the Mastodon-family button opens a modal `<dialog>` with `showModal()`, labelled by its heading, holding a `<form method="dialog">` with `closedby="any"`. The dialog sets no `role`, `aria-modal`, or custom focus trap. Its labelled server hostname field is autofocused; Cancel is a plain button and Share is the only submit button, so Enter in the field shares.
  - Accepted input: the field accepts a bare hostname, an `http(s)` URL with any path, or a `@user@host` / `user@host` handle, and keeps only the lowercase punycode hostname after IDNA mapping. It rejects anything else, including other schemes, credentials, explicit ports, IP literals, single-label hosts, and malformed labels. If a reader's account handle names a different domain than its web server, the reader types the web server's hostname.
  - Errors: an invalid value keeps the dialog open, writes the message into a pre-existing `role="alert"` element that the field references with `aria-describedby`, sets `aria-invalid`, and returns focus to the field. Editing the field clears the error. The error icon sits outside the alert text, and the message does not rely on color alone.
  - Storage: each open fills the field with the remembered server hostname or leaves it empty. A successful share opens `https://<host>/share?text=…` in a new tab from the submit handler and then remembers the normalized hostname. When storage is blocked, the dialog still opens and shares, without remembering anything.
  - Closing and focus: Escape, Cancel, a successful share, and (where `closedby` is supported) a backdrop click close the dialog, and focus returns to the Mastodon-family button. `dialog:modal` and `::backdrop` contain overscroll, and the stylesheet never sets `display` on a closed dialog.
  - Copy link copies the canonical URL (never the address bar's query or fragment) and follows the Copy button contract above: a sibling `role="status"`, a stable name, never disabled, and the same reset timing.
- **Link placement.**
  - GitHub, Kopje, X, and Email appear in that order in the Home intro and author box. The first three links use `rel="me"`. Each link has an accessible label and a matching tooltip.
  - The footer uses `rel="license"` for the link to CC BY 4.0, followed by a separate group of RSS and llms.txt links. RSS and llms.txt appear only in the footer.
  - The visible raw Markdown action appears only in the article metadata, with a localized accessible name and a `Raw Markdown (.md)` tooltip. Core icons are inline SVGs with `aria-hidden="true"` and `focusable="false"`. They keep their size under flex pressure and use semantic foregrounds that meet at least 3:1 contrast in both color schemes.
- **Avatar.** `uv run scripts/build-avatar.py` derives every committed avatar image from `docs/design/avatar.png` (460×460, 230 KB): `assets/avatar.webp` (112×112 lossy WebP, the page avatar at 20, 36, and 56 CSS px), `assets/avatar.png` (112×112, the OGP card input), and the site icons in `public/`. It reproduces the committed bytes on macOS arm64 with the pinned Pillow 13.0.0; palette quantization and zlib can produce different bytes on other platforms. The page makes no external avatar requests.

## 5. Real-Corpus Audit (26 posts in `posts/`)

**Frontmatter.** All 26 posts set `title` and `description`, none sets `section` or `statusNote`, and every filename matches the slug pattern with a valid date. All files use LF and UTF-8 without a BOM or forbidden controls. The corpus contains JA posts only. The first 23 posts by date are the legacy posts in `tests/fixtures/legacy-baseline.json`; `2026-12-09-rebuild-vite-hono`, `2026-12-14-homelab-network`, and `2026-12-16-capsule-zsh-prompt` were added after the cutover.

**Ordering.** `/posts`, Home, RSS, `llms.txt`, and adjacent navigation use one order over all 26 posts, newest first from `2026-12-16-capsule-zsh-prompt` to `2020-04-02-hello-world`. Same-day posts: 2022-02-03 orders `organize-mobile-lines` before `journal`, and 2021-01-06 orders `toy-problem`, `the-journey-of-elaina`, then `happy-new-year`. Home shows the five newest: `capsule-zsh-prompt`, `homelab-network`, `rebuild-vite-hono`, `autonomy-needs-drive`, and `why-interested-in-aituber`.

**Hard breaks.**

- Zero lines end in two trailing spaces.
- 18 lines end in `\`, across 5 posts: `ontology` 2, `good-bye-2020` 8, `happy-new-year` 6, `toy-problem` 1, `two` 1. None ends a paragraph or heading.
- The cutover deleted 7 paragraph-final `\` that the legacy site rendered literally (from `ontology`, `best-buy-this-year` ×2, `happy-new-year`, `toy-problem` ×2, and `two`); this is the only hard-break normalization.
- `ontology:6` is a line containing only `\`, which gives a double `<br>`. It is kept as written.

**Headings.**

- No post has an H1. 15 posts qualify for a TOC (at least 3 H2–H3 headings): `capsule-zsh-prompt` 6, `homelab-network` 4, `rebuild-vite-hono` 12, `autonomy-needs-drive` 7, `why-interested-in-aituber` 6, `organize-mobile-lines` 6, `catch-up` 10, `alt-docker-for-mac` 7, `language-support` 3, `how-i-gather-…` 7, `anger-management` 5, `two` 3, `okamura-sylphy` 6, `good-bye-2020` 4, `hello-world` 3. Twelve of them are legacy posts.
- `best-buy-this-year` and `happy-new-year` have 2 headings each, and 9 posts have none.
- **H4.** Only `okamura-sylphy` uses H4 (12 headings: anchors, no TOC entries). It repeats `良いポイント` and `悪いポイント`, so those IDs get `-1` suffixes.
- **Repeated text.** `TL;DR` heads two posts (`alt-docker-for-mac`, `catch-up`).

**Other syntax.**

- **Code.** `alt-docker-for-mac` has two `bash` fences, and `capsule-zsh-prompt` has `sh`, `zsh`, and `toml` fences. The Shiki allowlist is `bash` (whose aliases cover `sh` and `zsh`) and `toml`.
- **Tables.** GFM tables appear in 5 posts: `renewal` (centered columns containing links), `organize-mobile-lines`, `rebuild-vite-hono`, `homelab-network` (2), and `capsule-zsh-prompt` (2). Nested lists appear in 8 posts.
- **Images.** There are 9 external images: `pbs.twimg.com` ×2 in `hello-world`, `i.gyazo.com` ×3 in `intake-vent-replace`, `den.shuymn.me` in `rebuild-vite-hono`, `homelab-network`, and `capsule-zsh-prompt`, and `raw.githubusercontent.com` in `capsule-zsh-prompt`.
- **Raw HTML.** None. The single legacy use, `CO<sub>2</sub>` in `intake-vent-replace`, is written as `CO₂` (§3.3).
- **Typography.** `how-i-gather-…` uses straight `"` quotes, which legacy SmartyPants turned into curly quotes.
- **Autolink edge case.** `two:16` writes `https://**twitter.com**/shuymn`. It must render as bold text, not as a broken autolink.

**Description fallback.** Every post sets `description`, so no current page uses the §2.4 fallback. The unit tests still exercise it on corpus bodies:

- `steam-sale` has no paragraph, so the fallback is the title.
- `m1-pro` starts with `MacBook Pro（14-inch, 2021）`, which keeps its hyphen.
- `language-support`, `how-i-gather-…`, `alt-docker-for-mac`, and `catch-up` start with a list or heading, so the first real paragraph is used.

## 6. Goal Layer

Verification uses the artifacts themselves: `dist/`, `wrangler dev` serving `dist/`, a real browser, and owner review.

- **GOAL-01** (§2.1 URL surface). When a client requests `/posts` or any of the 26 `/posts/<slug>` paths, the site shall respond with 200 HTML; a request with a trailing slash shall redirect to the unslashed path. When a client requests `/articles` or `/notes`, the site shall respond with a 301 redirect to `/posts`. When a client requests `/writing` or `/archive`, the site shall respond with 404 and no redirect.
  - Pass: all 26 posts and `/posts` return 200, the slashed forms redirect, and the retired list URLs return 301 or 404 as stated. Verify: `wrangler dev` plus a request loop over the corpus.
- **GOAL-02** (§2.1 Home and list pages). The site shall show the latest five JA posts under one `Posts` heading on `/` and group all 26 JA posts by year under the `Posts` heading on `/posts`.
  - Pass: counts and order match §5. Verify: browser and `dist/` check.
- **GOAL-03** (§2.1 Post). When a post renders, the site shall place the title before metadata, and the share row and the author box after the body. When at least three H2–H3 headings exist, the site shall show a TOC. When an older or newer post exists in the same locale, the site shall show adjacent post navigation.
  - Verify: `dist/` checks and a browser check on representative posts, including `okamura-sylphy` for H4 anchors.
- **GOAL-04** (§2.1 `.md`). When a client requests `/posts/<slug>.md`, the site shall return the Markdown with `text/markdown; charset=utf-8` and a canonical `Link` to the HTML URL.
  - Pass: both headers are present on all 26. Verify: `wrangler dev` and `curl -I`.
- **GOAL-05** (§2.4 RSS). The site shall publish `/rss.xml` containing all 26 JA posts in full text.
  - Pass: the feed validates as RSS 2.0, and a feed reader shows plain code blocks. Verify: W3C feed validator on `dist/rss.xml`.
- **GOAL-06** (§2.1 sitemap, robots, llms). The site shall publish a sitemap of exactly the generated public HTML pages, `robots.txt` that references it, and `llms.txt` that lists every JA post under `## Posts` with `.md` links.
  - Pass: the sitemap holds 28 URLs (`/`, `/posts`, and 26 posts), and `llms.txt` lists 26 entries. Verify: `dist/` check.
- **GOAL-07** (§2.1 404). When a path does not exist, the site shall return status 404 with the 404 page, which has `noindex, nofollow` and no HTML canonical. A missing single-segment `.md` path may carry the Markdown MIME and an HTTP canonical `Link`, which search engines ignore on 404s.
  - Verify: `wrangler dev`.
- **GOAL-08** (§2.5). While `posts/en/` holds no posts, the site shall emit no `/en*` files and no `/en` link or `hreflang`. When a JA/EN pair exists, both pages shall link to each other and carry `hreflang` `ja`/`en`/`x-default`.
  - Verify: `dist/` check on the real corpus and on a fixture with one pair.
- **GOAL-09** (§2.4 metadata). Every public HTML page shall carry a non-empty description and the full OGP and Twitter set; Home and articles shall also carry valid JSON-LD (`Person` + `WebSite` on `/`, `BlogPosting` on articles).
  - Verify: `dist/` check plus a social card preview of one article.
- **GOAL-10** (§2.6 OGP). The build shall produce a readable 1200×630 PNG for every JA post and the default card, matching the `.pen` OGP frame.
  - Pass: no missing glyphs and no overflow. Verify: visual check of the longest title, a mixed-script title, and the default card.
- **GOAL-11** (§4 theme). While the user's choice is system, light, or dark (including opposing stored vs OS preferences), the site shall render the resolved theme from first paint, with no flash, across reloads. When `localStorage` throws, the site shall render the system theme from first paint on reload, allow page-local theme switching during the session, and remain readable with JS disabled.
  - Verify: browser checklist with opposing OS/stored themes, disabled storage, and no-JS.
- **GOAL-12** (§4 a11y). The site shall be fully operable by keyboard, with visible focus, a working skip link, and accessible names on the toggle, Copy buttons, share actions, code regions, and anchors.
  - Verify: keyboard pass on representative routes (`/`, `/posts`, article with TOC + code).
- **GOAL-13** (§2.3 code). When a user activates Copy on a code block, the site shall copy only the code text (excluding the language label) and announce both success and failure (`Copied` / `Failed`). On narrow screens, code blocks and wide tables shall scroll horizontally.
  - Verify: browser at 390px width (`alt-docker-for-mac` and `organize-mobile-lines`) with clipboard allowed and denied.
- **GOAL-14** (§4 visual). The shared shell shall follow the Pencil reference, and Home, list, and post layouts shall follow §4 in light, dark, desktop, and mobile views.
  - Pass: visual verification + owner evaluation.
- **GOAL-15** (§3.5, §3.4). The deploy configuration shall be assets-only, deploy shall gate on same-commit quality checks, and CI shall pass every gate.
  - Pass: `pnpm run deploy:dry-run` succeeds against the root `wrangler.jsonc`, and the CI run is green.
- **GOAL-16** (§2.6, §3.4 determinism). Two independently clean builds on the same pinned platform shall produce byte-identical `dist/` manifests and remove stale files after input deletion.
  - Verify: two clean builds compared by sorted relative path + SHA-256, plus a rebuild-after-removal check.

- **GOAL-17** (§4 share).
  - When a reader activates X or Bluesky on a post, with or without JS, the site shall open that target's compose view in a new tab, prefilled with the title and canonical URL.
  - When a reader activates Copy link, the site shall copy the canonical URL and announce `Copied` or `Failed`.
  - When a reader submits a hostname, URL, or handle in the Mastodon-family dialog, the site shall open that server's compose view in a new tab and remember the server hostname where storage allows.
  - If the submitted value does not name a valid server hostname, then the site shall keep the dialog open and show an announced inline error.
  - Verify: browser checks in light and dark, at 390px, keyboard-only, with JS disabled, with storage blocked, and with clipboard access denied, plus signed-in sharing on one Mastodon and one Misskey server.

## 7. Plan Layer

`unit` tests live in `src/**/*.test.ts` and run with `pnpm test`. `dist` tests live in `tests/dist/*.test.ts` and run with `pnpm run test:dist` after a build.

| ID | Claim (EARS) | Source | Proof | Breaks if |
| --- | --- | --- | --- | --- |
| CLAIM-01 | If frontmatter contains a `section` key with any value (`articles`, `notes`, `drafts`, `writing`, or `archive`) or any other unknown key, a duplicate YAML key, or a missing or blank title, then the loader shall fail with the file path. The loaded `Post` shall carry no `section` field. | §2.2 | unit `content/schema.test.ts`; dist `article.test.ts` | A section split or invalid frontmatter is accepted |
| CLAIM-02 | The loader shall derive `slug` and `publishedOn` only from the filename and reject invalid calendar dates (while accepting valid leap days). | §2.2 | unit `content/filename.test.ts` | Date taken from frontmatter, or `2021-02-30` accepted |
| CLAIM-03 | When slugs collide in a locale, `publishedOn` mismatches the slug prefix, or metadata/body is blank, snapshot validation shall fail for both file and in-memory sources. | §2.2 | unit `content/snapshot.test.ts` | Validation bypassed for a non-file source |
| CLAIM-04 | The site shall order every post of a locale by `publishedOn` descending, then slug descending, and shall link Previous to the next older and Next to the next newer post of the same locale. | §2.2 | unit `content/order.test.ts`; dist `article.test.ts`, `i18n.test.ts` | Same-day order flips, neighbors skip a post, or neighbors cross locales |
| CLAIM-05 | When a body contains raw HTML, a disallowed URL scheme (`javascript:`, `data:`), trailing whitespace outside code, or an unescaped block-final `\`, the build shall fail; escaped `\\` and code fences remain valid. | §2.3 | unit `markdown/contract.test.ts` | Unsafe link/HTML silently rendered or stray `\` accepted |
| CLAIM-06 | A mid-paragraph `\` shall render `<br>`, the lone-`\` line (`ontology:6`) shall render a double `<br>`, and corpus GFM structures (`two:16` bold domain + line 18 autolink, `renewal` centered table, 5 exact external image URLs) shall render accurately. | §2.3, §5 | unit `markdown/render.test.ts` | Hard breaks, GFM tables, or autolinks regress |
| CLAIM-07 | Heading IDs shall match independent legacy github-slugger baselines (`良いポイント-1`, `悪いポイント-1`, `tldr` across posts, H4 permalinks), and every ID in the complete page shall be unique even when authored headings repeat page, share dialog, or footnote IDs. | §2.3 | unit `markdown/render.test.ts`; dist `article.test.ts` | Legacy fragment links break, or a heading steals `#main` or a footnote target |
| CLAIM-08 | The TOC shall list H2–H3 only (excluding H4), and a page shall render it only when there are at least 3 entries (12 eligible vs 11 ineligible legacy posts, and the same rule on every current post). | §2.3 | unit `markdown/toc.test.ts`; dist `article.test.ts` | Wrong posts show a TOC or H4 leaks in |
| CLAIM-09 | The `page` variant shall emit Shiki CSS variables, a language label, a Copy button with a per-block name and a sibling `role="status"` element, and `<pre tabindex="0" role="region" aria-label>`, and unknown/missing languages shall render as plain text. | §2.3 | unit `markdown/code.test.ts` | Code is unreadable without JS, or the build fails on an unknown fence |
| CLAIM-10 | The `feed` variant shall preserve substantive body and code text with no `--shiki`, `style=`, `<button`, or heading anchor, and resolve relative URLs and `#fragment` links against the article's canonical URL. | §2.3 | unit `markdown/feed.test.ts` | Feed readers show broken code or root-mangled `#fragment` links |
| CLAIM-11 | Description shall use frontmatter first, then the first paragraph (retaining `-` like `14-inch`, at most 120 graphemes ending in `…` when cut), then the title (`steam-sale`). | §2.4 | unit `markdown/description.test.ts` | Empty descriptions, grapheme split bug, or `-` stripped |
| CLAIM-12 | JSON-LD serialization shall replace every `<` with `\u003C`, verified by parsing integrated Hono `<head>` HTML containing a `</script>` sentinel and `JSON.parse`-ing the single script element. | §2.4 | unit `site/jsonld.test.ts` | `</script>` breakout |
| CLAIM-13 | Each locale's RSS shall contain exactly every post in that locale, newest first, with RFC 822 `+0900` dates, CDATA-safe `content:encoded`, permalink GUIDs, valid channel fields, and `atom:link rel="self"`. | §2.4 | unit `site/rss.test.ts`, `site/model.test.ts`; dist `feeds.test.ts`, `i18n.test.ts` | A post is missing from the feed or a feed field becomes invalid |
| CLAIM-14 | The sitemap shall equal independently enumerated emitted public HTML routes minus 404, and `robots.txt` shall reference `https://shuymn.me/sitemap.xml`. | §2.1 | dist `sitemap.test.ts` | Orphan or missing URLs |
| CLAIM-15 | Parsed as Markdown, `llms.txt` shall link the exact title, `.md` URL, and single-line description of every JA post under `Posts` and, when EN posts exist, every EN post under `English`, including titles with `]` and multiline descriptions. Each target shall exist in `dist/`. | §2.1 | unit `site/files.test.ts`, `site/model.test.ts`; dist `llms.test.ts` | A post is missing from the index or a link loses its target or label |
| CLAIM-16 | Walking emitted HTML files, every page except 404 shall have `<meta name="viewport">`, the three icon links, title, non-empty description, self canonical, full OGP/Twitter set, locale RSS alternate, page-appropriate JSON-LD, and existing `og:image` in `dist/`, on the real build and on every EN fixture page. | §2.4 | dist `head.test.ts`; `i18n.test.ts` | Missing previews or registry omission hiding a page |
| CLAIM-17 | `404.html` shall have `noindex, nofollow`, no canonical, the three icon links, and no speculation rules, and missing paths under `wrangler dev` shall return HTTP 404 with that page. | §2.1 | dist `notfound.test.ts`; `wrangler.test.ts` | 404 page indexed or served with status 200 |
| CLAIM-18 | With zero EN posts, the build shall emit no `/en` files or links and no `hreflang`. When EN posts exist, the build shall emit EN list, post, Markdown, RSS, and OGP assets, with every EN post on `/en` under one `Posts` heading, a header whose only nav link is `/en`, and exact reciprocal `hreflang` for paired posts. Removing the EN source shall clear stale EN files. | §2.5 | dist `i18n.test.ts` | An EN post disappears from `/en`, the header links across locales, or language links target the wrong post |
| CLAIM-19 | Every `.md` shall reproduce the exact source body bytes after closing frontmatter under generated YAML (`title`, `description`, `published`, `lang`, `canonical`), and every article `<head>` shall link it, for JA posts and the EN fixture. | §2.4 | dist `markdown-files.test.ts`; `i18n.test.ts` | Body drift between sources |
| CLAIM-20 | All 23 legacy `/posts/<slug>` paths and the `/posts` list shall exist, and the build shall emit no `articles.html`, `notes.html`, `writing.html`, or `archive.html`. When a client requests `/articles` or `/notes`, the site shall redirect permanently to `/posts`. When a client requests `/writing` or `/archive`, the site shall return 404 without a redirect. Both legacy sitemap URLs shall redirect permanently to `/sitemap.xml`. | §2.1 | dist `urls.test.ts`, `wrangler.test.ts` | A legacy post or list link breaks, or a retired list resolves |
| CLAIM-21 | Under `wrangler dev` with root `wrangler.jsonc` (first hop, no redirect following): `/posts/<slug>` returns 200 HTML; `/posts/<slug>/` and `/posts/<slug>.html` redirect to `/posts/<slug>`; existing `.md` returns 200 with `text/markdown; charset=utf-8`, the exact canonical `Link`, and the `/*` security headers; existing `/assets/*` (which must include the avatar, served as `image/webp`) return `immutable`, while existing `/og/*` images and the root icons return 200 without it; missing `.md`, `/og/missing.png`, `/assets/missing.js`, `/assets/avatar-00000000.webp`, `/avatar.png`, and unknown paths return the 404 page without `immutable` cache, as `text/html` without `Link` except a missing single-segment `/posts/<x>.md`, which carries `text/markdown; charset=utf-8` and the substituted canonical `Link`; legacy sitemap URLs return 301 to `/sitemap.xml`. | §2.1, §3.5 | dist `wrangler.test.ts` | `_headers` or routing semantics break in Wrangler |
| CLAIM-22 | The OGP renderer shall fail with file path and missing code points when any non-whitespace code point of a rendered string is missing from its font's `cmap` (verified against the actual committed subset binaries). | §2.6 | unit `og/glyphs.test.ts` | Tofu ships |
| CLAIM-23 | Title wrapping shall break only at BudouX or space boundaries, step 72 → 64 → 56 → 48 → 40px, and fail if any line's measured advance width exceeds 1,032px or total lines exceed 3 at 40px (including a single overwide English token). | §2.6 | unit `og/wrap.test.ts` | Words split mid-phrase or horizontal clipping |
| CLAIM-24 | Rendering the same `OgCard` twice shall give identical 1200×630 PNG bytes, the filename hash shall match those bytes, changing the visible title or date text shall change the output bytes, and the bottom glitch line shall occupy the last 6 rows under the 1px frame stroke. | §2.6 | unit `og/render.test.ts` | Cache-busting breaks or constant PNG returned |
| CLAIM-25 | Every Shiki theme token color and text token shall meet ≥4.5:1 on `bg-page`, `bg-subtle`, and `bg-code`, and `border-strong`/`focus-ring` shall meet ≥3:1 in both modes. | §4 | unit `design/contrast.test.ts` | Low-contrast code, text, or controls |
| CLAIM-26 | Emitted CSS shall resolve distinct light and dark tokens with `light-dark()` and no theme color `@property`. Typography and dialog rules shall follow §4: font roles, relative sizing, overscroll containment on `dialog:modal` and `::backdrop`, and no `display` on a closed dialog. | §4 | dist `css.test.ts` and browser check | A theme stops applying, labels use mono, sizes use fixed pixels, or a closed dialog renders |
| CLAIM-27 | Total executable client JS shall be under 2 KB gzipped, excluding exactly the `application/ld+json` and `speculationrules` data blocks. The inline theme script shall precede the first stylesheet and handle storage errors. The toggle, Copy, and share buttons outside a dialog shall ship `hidden` and never `disabled`, and every `<dialog>` shall ship without `open`. The TOC shall work as fragment links without scroll tracking. | §4 | dist `budget.test.ts`, `css.test.ts`, `article.test.ts` | A theme flash, budget creep, or scrollspy regression |
| CLAIM-28 | Site chrome shall render GitHub, Kopje, X, and Email as named SVG links in order in the Home intro and author box. The footer shall contain the CC BY 4.0 license, locale RSS, and llms.txt links. The visible Markdown link shall be a named SVG action in the article metadata. | §4 | dist `links.test.ts`, `i18n.test.ts`, `css.test.ts` | Identity order, accessible names, icon geometry, license, or link placement changes |
| CLAIM-29 | Walking emitted HTML, every internal `href`, `src`, and discovery link resolved from the document's canonical URL shall match an independently enumerated emitted file or its configured HTML alias (`<path>.html`, `<path>/index.html`). When the link includes a fragment, the literal or percent-decoded fragment shall match an element ID, in that order. | §2.1 | dist `links.test.ts`; `i18n.test.ts` | Broken navigation, images, or TOC anchors |
| CLAIM-30 | Two independently clean builds on the same platform shall produce identical sorted `(path, sha256)` manifests, and removing an input shall remove its stale outputs. | §3.4 | dist `determinism.test.ts` & CI step | Non-deterministic output or stale artifacts |
| CLAIM-31 | When a post renders, the title shall precede the metadata, and the author box shall follow the body, immediately preceded by the footer row whose share group comes first on every post (with or without History). Where a repository path exists, History shall follow the share group in that row. When a same-locale neighbor exists, post navigation shall follow the article and place Previous in column one and Next in column two on desktop. Mobile shall stack them and start-align the title. | §4 | dist `article.test.ts`, `share.test.ts`, `i18n.test.ts`, `css.test.ts` | Metadata precedes the title, History moves, or a lone Next occupies the wrong column |
| CLAIM-32 | Home shall show one `Posts` section directly after the intro with the five latest JA posts with full dates and an `All posts →` link to `/posts`. `/posts` shall show every JA post under the `Posts` heading with a post count and `<h2>` year groups, and the header shall hold one `Posts` link marked current only on its list URL. The stylesheet shall keep no selector for the retired two-section layout. | §2.1, §4 | unit `site/model.test.ts`; dist `article.test.ts`, `css.test.ts` | Home shows a second list, a post is missing from `/posts`, or dead section styles remain |
| CLAIM-33 | The site shall publish Shu YAMANI as the author, with GitHub, Kopje, and X in the structured identities and the canonical Home URL `https://shuymn.me/` as the `Person` URL in both Home and `BlogPosting` JSON-LD. | §2.4 | unit `site/jsonld.test.ts`; dist `head.test.ts`, `i18n.test.ts` | The old name, an incomplete identity set, or two URLs for one person appear |
| CLAIM-34 | When a heading permalink is rendered, its SVG hash shall align with the center of the first line at the heading’s type size. | §2.3, §4 | dist `article.test.ts`, `css.test.ts` and browser check | A text hash returns or the icon centers against a wrapped heading |
| CLAIM-35 | The build shall emit exactly one avatar file, `assets/avatar-<hash8>.webp`, whose name hash matches its bytes, which form a well-formed 112×112 WebP (RIFF size equal to the file length minus 8, and a complete `VP8`, `VP8L`, or `VP8X` chunk) of at most 4 KiB, and shall not emit `/avatar.png`. Every `img.avatar` on every page, including 404 and the EN fixture pages, shall reference that file. | §2.1, §4 | dist `avatar.test.ts`, `i18n.test.ts`, `wrangler.test.ts` | The avatar loses immutable caching, goes stale under a reused name, or a page keeps the PNG |
| CLAIM-36 | Every public HTML page, JA and EN, shall contain exactly one `speculationrules` script equal to the §2.4 rule, and 404 none. Evaluated with Node's `URLPattern` from each page's URL, its include and exclude patterns shall admit same-origin page URLs (with fragments) and reject `.md`, `.xml`, `.txt`, and off-origin URLs. | §2.4 | dist `head.test.ts`, `i18n.test.ts`, `notfound.test.ts` | Raw files or feeds get prefetched, the JSON stops parsing, or 404 speculates |
| CLAIM-37 | The build shall emit a well-formed `favicon.ico` whose 16, 32, and 48px entries each hold a valid image of the declared size, and well-formed 180×180 `apple-touch-icon.png` and 192×192 `icon-192.png` files (every chunk CRC-checked through `IEND`) of at most 20 KB each. Every HTML page, including 404, shall link all three, with the ICO declaring `sizes="16x16 32x32 48x48"`. | §2.1, §2.4 | dist `avatar.test.ts`, `head.test.ts`, `notfound.test.ts`, `links.test.ts` | Search results or home-screen shortcuts lose the icon |
| CLAIM-38 | `dist/_headers` shall be byte-identical for any number and order of posts with the same locale mix, shall contain exactly one `.md` rule per locale that has posts, with that locale's own path, `Content-Type: text/markdown; charset=utf-8`, and `Link`, and shall fail the build for a `.md` file outside `posts/<slug>.md` or `en/posts/<slug>.md` (with a valid slug) or above 100 rules. A clean build of 101 posts shall succeed with the same `_headers` as the real corpus. | §2.1 | unit `site/headers.test.ts`; dist `headers.test.ts`, `i18n.test.ts` | New posts push `_headers` past Cloudflare's rule limit and the build stops |
| CLAIM-39 | When a post is modeled, the site shall derive the X href `https://x.com/intent/tweet?text=<enc title>&url=<enc URL>`, the Bluesky href `https://bsky.app/intent/compose?text=<enc text>`, and the Mastodon-family path `/share?text=<enc text>` from share text = title + `\n` + canonical URL with `encodeURIComponent`, passing the full title and URL to every target even when the text exceeds 300 grapheme clusters. | §2.4 | unit `site/share.test.ts` | A relative or `location`-based URL, double or missing encoding, a wrong endpoint, or a cut title or URL ships |
| CLAIM-40 | Every post page, JA and EN, shall render one share group as the first child of `.article-foot-meta` immediately above the author box, with or without History. It shall be named by a localized `aria-label` and hold X and Bluesky links whose hrefs equal the CLAIM-39 values for that page's canonical URL and `<h1>`, open in `_blank` with `rel="noopener noreferrer"`, carry the locale's accessible names, and stay off-origin and absent from non-post pages. Then come hidden Mastodon-family and Copy link buttons, an empty sibling `role="status"` outside the Copy link button, and a closed dialog labelled by its heading that contains `<form method="dialog">`, an autofocused labelled field described by an empty `role="alert"` and the storage hint, a `type="button"` Cancel, and a single submit button `value="share"`. | §2.1, §4 | dist `share.test.ts`, `i18n.test.ts` | Share moves after History, disappears without a repository path, leaks onto list pages, loses `noreferrer`, shows dead JS buttons without JS, or the status moves inside the button |
| CLAIM-41 | The server hostname normalizer shall accept bare hostnames (one trailing dot allowed), `http(s)` URLs with any path, `@user@host`, and `user@host`, returning the lowercase punycode hostname after IDNA mapping (so `l·l.example` and `mastodon。social` are accepted). It shall reject empty input, a leading `/`, other schemes, credentials, explicit ports (including `:443` and `:80`), IP literals, single-label hosts, handles whose remainder is not a bare hostname, malformed labels, and hosts over 253 characters. | §4 | unit `client/share-host.test.ts` | `javascript:`, `evil/path` injection, `localhost`, or a port reaches `window.open` |
| CLAIM-42 | Running the built client against a stubbed post DOM: the script shall reveal the Mastodon-family and Copy link buttons, and leave the Mastodon-family button hidden when the page's share path is not a `/share?` path. Opening the dialog, including after it was closed, shall reset the field to the remembered server hostname or empty (tolerating a throwing `localStorage`), clear the error, and call `showModal()`. An invalid submit shall prevent the default, fill the alert (re-announcing a repeat), set `aria-invalid`, focus the field, and neither open a tab nor write storage. A valid submit shall call `window.open("https://<host>" + share path, "_blank", "noopener,noreferrer")` exactly once inside the submit handler and remember the normalized host (tolerating a throwing `setItem`). Copy link shall write the canonical URL even when the address has a query and fragment, and announce `Copied` or `Failed`; code-block Copy shall still copy the code text. | §4 | dist `client.test.ts` | The opened URL ignores the validated host, storage errors break sharing, a stale value survives reopening, or Copy link copies the wrong URL |
| CLAIM-43 | Share actions shall add no request before the reader activates one: the share markup shall embed no script, iframe, image, stylesheet, or object; no emitted page shall load a script, stylesheet, frame, or `prefetch`/`preload`/`preconnect`/`dns-prefetch`/`modulepreload` hint from another origin; and the client bundle shall contain no network API call. | §3.3 | dist `share.test.ts` | A share widget, count fetch, resource hint, or tracking pixel lands on pages |

## 8. Accepted Scope Boundaries

These are not claims; each is an accepted limit.

- The 5 external post images (`pbs.twimg.com`, `i.gyazo.com`) stay as-is. Media hosting is deferred. (Owner-approved.)
- Browsers without `text-wrap: pretty` or `balance` fall back to normal wrapping. (Owner-approved.)
- Japanese heading IDs change when the heading text changes. Legacy fragment links survive only while headings stay unchanged.

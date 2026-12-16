# shuymn.me

Personal blog at <https://shuymn.me>, published as static files. A custom Vite 8 + `hono/jsx` builder renders the Markdown posts in `posts/` into HTML, raw Markdown, RSS, a sitemap, `llms.txt`, and PNG OGP images, and Cloudflare Workers Static Assets serves the result.

## Setup

Use Node.js 24 (`.node-version`) and pnpm (`packageManager` in `package.json`).

```bash
pnpm install
pnpm run dev
```

## Writing

Add `posts/YYYY-MM-DD-<slug>.md` with a `title` in the frontmatter. The filename provides the URL (`/posts/<slug>`) and the publication date. Optional keys are `description` and `statusNote`; every post appears in the single `/posts` list (`/en` for English). English translations go in `posts/en/` under the same filename.

To run a local HTML preview review and collect inline comments on selected passages (local-only, never built into `dist/`):

```bash
pnpm run review [target]
# Machine-readable stdout without pnpm banner:
pnpm --silent run review [target] --format json
```

## Validation

```bash
pnpm run lint
pnpm run fmt
pnpm run typecheck
pnpm test
pnpm run build
pnpm run test:dist
```

`docs/design.md` describes the contracts these checks enforce.

## License

- Code is licensed under [MIT](LICENSE).
- Content in `posts/` is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

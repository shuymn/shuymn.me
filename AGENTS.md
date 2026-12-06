# shuymn.me

A personal blog published as fully static files. A custom Vite 8 + `hono/jsx` builder (`scripts/build.ts`) renders `posts/` into `dist/`, and Cloudflare Workers Static Assets serves it (`wrangler.jsonc`, assets only). `docs/design.md` is the single design source: contracts, decisions (§3.3), and the claim-to-test plan (§7). `docs/design/shuymn-me.pen` is the visual source; read it through the Pencil MCP tools.

## Working rules

- Execute the requested scope; ask when a requirement is ambiguous, and confirm your interpretation in the response language.
- When a change alters an approved decision or public contract, update `docs/design.md` in the same change. Decisions live in its §3.3 table; the repository keeps no ADRs.
- Work test-first: see the test go red, make it green, then refactor. Write acceptance criteria in EARS.
- Fix root causes and keep assertions, tests, and lint rules at full strength.
- Use pnpm and Node.js 24 (`packageManager`, `.node-version`); run Python with `uv run`.
- Stop at `pnpm run build` and `pnpm run deploy:dry-run`. Production deploys (`wrangler deploy`, `pnpm run deploy`) need the owner's explicit authorization in the current turn.

## Content

- Posts are `posts/YYYY-MM-DD-<slug>.md`; English translations are `posts/en/` files with the same slug. The filename alone carries the slug and date.
- Frontmatter accepts `title` (required), `description`, `section` (`writing` or `archive`, default `writing`), and `statusNote`; any other key fails the build.
- Bodies are CommonMark + GFM. Write hard breaks as a trailing `\`. The build rejects raw HTML, URL schemes other than `http`, `https`, `mailto`, relative paths, and `#fragment`, trailing whitespace outside code, and a backslash that ends a paragraph or heading.
- Heading IDs come from the heading text, so renaming a heading breaks existing fragment links.

## Code

- `src/core/` and `src/design/` are pure erasable TypeScript with explicit `.ts` specifiers and `import type`, free of Vite, Hono, and the DOM, so `node --test` runs them directly. `.tsx` loads only through Vite: `scripts/build.ts` imports `src/render.ts` with the Vite module runner.
- `src/design/tokens.ts` is the single source for colors, type, and spacing; the CSS custom properties and Shiki themes derive from it.
- Express invariants with strict types, Valibot schemas, and tests instead of comments. Comments are reserved for mechanically checked directives and one- or two-line warnings about external traps (browsers, Cloudflare, Satori, Shiki).
- Builds never touch the network. Rebuild the committed OGP font subsets with `uv run scripts/subset-fonts.py` and the avatar images and site icons with `uv run scripts/build-avatar.py`.

## Commands

```bash
pnpm run dev        # Vite dev server rendering every route through src/render.ts
pnpm run build      # clean dist/ build
pnpm test           # unit tests (src/**/*.test.ts)
pnpm run test:dist  # dist/ contract tests; run after build. Starts wrangler dev and runs extra clean builds
pnpm run lint       # oxlint --type-aware --deny-warnings
pnpm run fmt        # oxfmt --check
pnpm run typecheck  # tsc --noEmit
```

CI runs lint, fmt, typecheck, test, build, test:dist, and a Wrangler deploy dry run.

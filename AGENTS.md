# shuymn.me

- `docs/design.md` is the authoritative design source: external contracts (§2), module boundaries (§3.1), decisions (§3.3), visual and accessibility specs (§4), and the claim-to-test plan (§7). When a change alters an approved decision or public contract, update `docs/design.md` in the same change; record decisions in §3.3 (no ADRs).
- `docs/design/shuymn-me.pen` is the visual reference for the shared shell and OGP card; read it through the Pencil MCP tools (route layouts live in `docs/design.md` §4).
- Work test-first: see the test go red, make it green, then refactor. Write acceptance criteria in EARS.
- Stop at `pnpm run deploy:dry-run`. Run production deploys (`wrangler deploy`) only with explicit owner authorization in the current turn.
- Express invariants with strict types, Valibot schemas, and tests rather than comments. Reserve comments for mechanically checked directives and 1–2 line warnings about external traps (e.g., browsers, Cloudflare, Satori, Shiki).
- Preserve existing heading fragment targets in published posts: IDs derive from heading text and document order, so renaming a heading or inserting a duplicate earlier can break external fragment links.

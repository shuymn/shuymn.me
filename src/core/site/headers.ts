import { absoluteUrl } from "./config.ts";

export const HEADER_RULE_LIMIT = 100;
const IMMUTABLE = "Cache-Control: public, max-age=31536000, immutable";

export function renderHeaders(files: readonly string[]): string {
  const sorted = files.toSorted();
  const markdown = files
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const path = `/${f}`;
      return [
        path,
        "  Content-Type: text/markdown; charset=utf-8",
        `  Link: <${absoluteUrl(path.slice(0, -".md".length))}>; rel="canonical"`,
      ];
    });
  const textAndAssetRules = sorted.flatMap((f) => {
    const headers: string[] = [];
    if (f.endsWith(".txt")) headers.push("  Content-Type: text/plain; charset=utf-8");
    if (f.startsWith("assets/") || f.startsWith("og/")) headers.push(`  ${IMMUTABLE}`);
    return headers.length === 0 ? [] : [[`/${f}`, ...headers]];
  });
  const rules = [
    ...markdown,
    ...textAndAssetRules,
    ["/*", "  X-Content-Type-Options: nosniff", "  Referrer-Policy: strict-origin-when-cross-origin"],
  ];
  if (rules.length > HEADER_RULE_LIMIT) {
    throw new Error(
      `dist/_headers would contain ${rules.length} rules, above the Cloudflare limit of ${HEADER_RULE_LIMIT}`,
    );
  }
  return rules.map((rule) => `${rule.join("\n")}\n`).join("\n");
}

import { parsePostFileName } from "../content/filename.ts";
import { absoluteUrl } from "./config.ts";

export const HEADER_RULE_LIMIT = 100;
const IMMUTABLE = "Cache-Control: public, max-age=31536000, immutable";
const MARKDOWN_DIRS = ["posts", "en/posts"] as const;

function markdownDir(file: string): (typeof MARKDOWN_DIRS)[number] {
  const name = file.slice(file.lastIndexOf("/") + 1);
  const dir = MARKDOWN_DIRS.find((d) => file === `${d}/${name}`);
  try {
    if (dir === undefined) throw new Error("not in a post directory");
    parsePostFileName(name);
    return dir;
  } catch (error) {
    throw new Error(
      `dist/_headers has no canonical Link rule for ${file}; expected posts/<slug>.md or en/posts/<slug>.md`,
      { cause: error },
    );
  }
}

export function renderHeaders(files: readonly string[]): string {
  const markdownDirs = new Set(files.filter((f) => f.endsWith(".md")).map(markdownDir));
  const markdown = MARKDOWN_DIRS.filter((dir) => markdownDirs.has(dir)).map((dir) => [
    `/${dir}/:slug.md`,
    "  Content-Type: text/markdown; charset=utf-8",
    `  Link: <${absoluteUrl(`/${dir}/:slug`)}>; rel="canonical"`,
  ]);
  const textAndAssetRules = files.toSorted().flatMap((f) => {
    const headers: string[] = [];
    if (f.endsWith(".txt")) headers.push("  Content-Type: text/plain; charset=utf-8");
    if (f.startsWith("assets/")) headers.push(`  ${IMMUTABLE}`);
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

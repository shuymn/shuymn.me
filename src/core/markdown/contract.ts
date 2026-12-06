import type { Root } from "mdast";
import { visit } from "unist-util-visit";

export type Violation = { readonly line: number; readonly message: string };

export class MarkdownContractError extends Error {
  override name = "MarkdownContractError";
  readonly violations: readonly Violation[];

  constructor(sourcePath: string, violations: readonly Violation[]) {
    super(
      `${sourcePath}: Markdown contract violations:\n${violations.map((v) => `  line ${v.line}: ${v.message}`).join("\n")}`,
    );
    this.violations = violations;
  }
}

export const ALLOWED_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:", "mailto:"]);
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;

export function isAllowedUrl(url: string): boolean {
  const scheme = SCHEME.exec(url.trim())?.[1];
  return scheme === undefined || ALLOWED_SCHEMES.has(`${scheme.toLowerCase()}:`);
}

function endsWithUnescapedBackslash(text: string): boolean {
  const trailing = /\\+$/.exec(text)?.[0].length ?? 0;
  return trailing % 2 === 1;
}

export function findViolations(tree: Root, source: string): readonly Violation[] {
  const violations: Violation[] = [];
  const codeLines = new Set<number>();

  visit(tree, (node) => {
    const start = node.position?.start;
    const end = node.position?.end;
    if (!start || !end) return;
    switch (node.type) {
      case "code":
        for (let line = start.line; line <= end.line; line += 1) codeLines.add(line);
        break;
      case "html":
        violations.push({ line: start.line, message: `raw HTML is not allowed: ${JSON.stringify(node.value)}` });
        break;
      case "link":
      case "image":
      case "definition":
        if (!isAllowedUrl(node.url)) {
          violations.push({ line: start.line, message: `URL scheme is not allowed: ${JSON.stringify(node.url)}` });
        }
        break;
      case "paragraph":
      case "heading": {
        const contentEnd = node.children.at(-1)?.position?.end;
        if (
          start.offset !== undefined &&
          contentEnd?.offset !== undefined &&
          endsWithUnescapedBackslash(source.slice(start.offset, contentEnd.offset))
        ) {
          violations.push({
            line: contentEnd.line,
            message: "an unescaped backslash ends the block (renders as a literal \\)",
          });
        }
        break;
      }
      default:
        break;
    }
  });

  source.split("\n").forEach((text, index) => {
    const line = index + 1;
    if (!codeLines.has(line) && /[ \t]$/.test(text)) {
      violations.push({ line, message: "trailing whitespace is not allowed outside code" });
    }
  });

  return violations.toSorted((a, b) => a.line - b.line);
}

export function assertContract(tree: Root, source: string, sourcePath: string): void {
  const violations = findViolations(tree, source);
  if (violations.length > 0) throw new MarkdownContractError(sourcePath, violations);
}

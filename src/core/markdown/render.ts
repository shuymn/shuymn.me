import type { Element, ElementContent, Root as HastRoot } from "hast";
import GithubSlugger, { slug } from "github-slugger";
import { toString } from "hast-util-to-string";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { CONTINUE, SKIP, visit } from "unist-util-visit";
import type { VFile } from "vfile";
import type { Root as MdastRoot } from "mdast";
import type { Locale } from "../content/types.ts";
import { assertContract } from "./contract.ts";
import { highlightToHast, PLAIN_TEXT_LANGUAGE } from "./highlight.ts";
import type { TocEntry } from "./toc.ts";

declare module "vfile" {
  interface DataMap {
    toc: TocEntry[];
  }
}

export type Variant = "page" | "feed";
export type PageOptions = { readonly sourcePath?: string; readonly locale?: Locale };
export type FeedOptions = { readonly canonicalUrl: string; readonly sourcePath?: string };
export type Rendered = { readonly html: string; readonly toc: readonly TocEntry[] };

const labels = {
  ja: { anchor: (text: string) => `「${text}」へのリンク`, table: "表", code: (lang: string) => `${lang} code` },
  en: { anchor: (text: string) => `Link to “${text}”`, table: "Table", code: (lang: string) => `${lang} code` },
} as const satisfies Record<Locale, unknown>;

export const DOCUMENT_IDS = {
  main: "main",
  tocLabel: "toc-label",
  shareDialogTitle: "share-dialog-title",
  shareHost: "share-host",
  shareHostError: "share-host-error",
  shareHostHint: "share-host-hint",
} as const;

function element(tagName: string, properties: Element["properties"], children: ElementContent[] = []): Element {
  return { type: "element", tagName, properties, children };
}

function headingAnchorIcon(): Element {
  return element(
    "svg",
    {
      className: ["heading-anchor-icon"],
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "2.1",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      ariaHidden: "true",
      focusable: "false",
    },
    [
      element("line", { x1: "4", y1: "9", x2: "20", y2: "9" }),
      element("line", { x1: "4", y1: "15", x2: "20", y2: "15" }),
      element("line", { x1: "10", y1: "3", x2: "8", y2: "21" }),
      element("line", { x1: "16", y1: "3", x2: "14", y2: "21" }),
    ],
  );
}

function contractPlugin(options: { readonly sourcePath: string }) {
  return (tree: MdastRoot, file: VFile) => {
    assertContract(tree, String(file.value), options.sourcePath);
  };
}

function isFootnoteSection(node: HastRoot | Element | undefined): boolean {
  return node?.type === "element" && node.tagName === "section" && node.properties["dataFootnotes"] !== undefined;
}

function pairFootnotes(tree: HastRoot, reserved: Set<string>) {
  const section = tree.children.find((node) => node.type === "element" && isFootnoteSection(node));
  if (section?.type !== "element") return;
  const list = section.children.find((node) => node.type === "element" && node.tagName === "ol");
  if (list?.type !== "element") return;

  const assigned = new Set<string>();
  function assignId(node: Element, id: string): string {
    let unique = id;
    if (assigned.has(id)) {
      let suffix = 1;
      while (reserved.has(`${id}-${suffix}`)) suffix += 1;
      unique = `${id}-${suffix}`;
      node.properties["id"] = unique;
      reserved.add(unique);
    }
    assigned.add(unique);
    return unique;
  }

  const citations = new Map<string, Element[]>();
  visit(tree, "element", (node) => {
    const id = node.properties["id"];
    if (node.properties["dataFootnoteRef"] === undefined || typeof id !== "string") return;
    assignId(node, id);
    const number = toString(node);
    const group = citations.get(number);
    if (group) group.push(node);
    else citations.set(number, [node]);
  });

  const notes = list.children.filter((node): node is Element => node.type === "element" && node.tagName === "li");
  for (const [index, note] of notes.entries()) {
    const id = note.properties["id"];
    if (typeof id !== "string") continue;
    const noteId = assignId(note, id);
    const refs = citations.get(String(index + 1)) ?? [];
    for (const ref of refs) ref.properties["href"] = `#${noteId}`;
    let ordinal = 0;
    visit(note, "element", (node) => {
      if (node.properties["dataFootnoteBackref"] === undefined) return;
      const refId = refs[ordinal++]?.properties["id"];
      if (typeof refId === "string") node.properties["href"] = `#${refId}`;
    });
  }
}

function slugHeadings() {
  return (tree: HastRoot) => {
    const reserved = new Set<string>(Object.values(DOCUMENT_IDS));
    visit(tree, "element", (node) => {
      const id = node.properties["id"];
      if (typeof id === "string") reserved.add(id);
    });
    pairFootnotes(tree, reserved);
    const slugger = new GithubSlugger();
    visit(tree, "element", (node, _, parent) => {
      if (!/^h[1-6]$/.test(node.tagName) || isFootnoteSection(parent) || node.properties["id"] !== undefined) return;
      const text = toString(node);
      const base = slug(text) === "" ? "section" : text;
      let id = slugger.slug(base);
      while (reserved.has(id)) id = slugger.slug(base);
      node.properties["id"] = id;
    });
  };
}

function collectToc() {
  return (tree: HastRoot, file: VFile) => {
    const toc: TocEntry[] = [];
    visit(tree, "element", (node, _, parent) => {
      const id = node.properties["id"];
      if ((node.tagName === "h2" || node.tagName === "h3") && typeof id === "string" && !isFootnoteSection(parent)) {
        toc.push({ depth: node.tagName === "h2" ? 2 : 3, id, text: toString(node) });
      }
    });
    file.data.toc = toc;
  };
}

function codeLanguage(code: Element): string | undefined {
  const classes = code.properties["className"];
  if (!Array.isArray(classes)) return undefined;
  const found = classes.find((c) => typeof c === "string" && c.startsWith("language-"));
  return typeof found === "string" ? found.slice("language-".length) : undefined;
}

function pageTransforms(options: { readonly locale: Locale }) {
  const text = labels[options.locale];
  return async (tree: HastRoot) => {
    const blocks: {
      parent: HastRoot | Element;
      index: number;
      code: Element;
      language: string | undefined;
      label: string;
      ordinal: number;
    }[] = [];
    const labelCounts = new Map<string, number>();
    visit(tree, "element", (node, index, parent) => {
      if (parent === undefined || index === undefined) return CONTINUE;
      if (node.tagName === "pre") {
        const [code] = node.children;
        if (code?.type === "element" && code.tagName === "code") {
          const language = codeLanguage(code);
          const label = language ?? PLAIN_TEXT_LANGUAGE;
          const ordinal = (labelCounts.get(label) ?? 0) + 1;
          labelCounts.set(label, ordinal);
          blocks.push({ parent, index, code, language, label, ordinal });
        }
        return SKIP;
      }
      if (node.tagName === "table") {
        visit(node, "element", (cell) => {
          const align = cell.properties["align"];
          if ((cell.tagName !== "th" && cell.tagName !== "td") || typeof align !== "string") return;
          delete cell.properties["align"];
          cell.properties["className"] = [`align-${align}`];
        });
        parent.children[index] = element(
          "div",
          { className: ["table-wrap"], tabIndex: 0, role: "region", ariaLabel: text.table },
          [node],
        );
        return SKIP;
      }
      const id = node.properties["id"];
      if (/^h[2-4]$/.test(node.tagName) && typeof id === "string" && !isFootnoteSection(parent)) {
        const anchor = element(
          "a",
          { className: ["heading-anchor"], href: `#${id}`, ariaLabel: text.anchor(toString(node)) },
          [headingAnchorIcon()],
        );
        parent.children[index] = element("div", { className: ["heading", `heading-${node.tagName}`] }, [anchor, node]);
        return SKIP;
      }
      return CONTINUE;
    });

    for (const { parent, index, code, language, label, ordinal } of blocks) {
      const repeated = (labelCounts.get(label) ?? 0) > 1;
      const highlighted = await highlightToHast(toString(code).replace(/\n$/, ""), language);
      const [shikiPre] = highlighted.children;
      if (shikiPre?.type !== "element") throw new Error("Shiki returned no <pre> element");
      const pre = element(
        "pre",
        { className: ["shiki"], tabIndex: 0, role: "region", ariaLabel: text.code(label) },
        shikiPre.children,
      );
      const header = element("div", { className: ["code-header"] }, [
        element("span", { className: ["code-lang"] }, [{ type: "text", value: label }]),
        element("div", { className: ["code-actions"] }, [
          element("span", { className: ["code-copy-status"], role: "status" }),
          element("button", { type: "button", className: ["copy-button"], hidden: true }, [
            { type: "text", value: "Copy" },
            element("span", { className: ["sr-only"] }, [
              { type: "text", value: ` ${label} code${repeated ? ` ${ordinal}` : ""}` },
            ]),
          ]),
        ]),
      ]);
      parent.children[index] = element("figure", { className: ["code-block"] }, [header, pre]);
    }
  };
}

function feedTransforms(options: { readonly canonicalUrl: string }) {
  return (tree: HastRoot) => {
    visit(tree, "element", (node) => {
      for (const attribute of ["href", "src"] as const) {
        const value = node.properties[attribute];
        if (typeof value === "string") node.properties[attribute] = new URL(value, options.canonicalUrl).href;
      }
    });
  };
}

export function renderMarkdown(markdown: string, variant: "page", options?: PageOptions): Promise<Rendered>;
export function renderMarkdown(markdown: string, variant: "feed", options: FeedOptions): Promise<Rendered>;
export function renderMarkdown(
  markdown: string,
  variant: Variant,
  options: PageOptions | FeedOptions,
): Promise<Rendered>;
export async function renderMarkdown(
  markdown: string,
  variant: Variant,
  options: PageOptions | FeedOptions = {},
): Promise<Rendered> {
  const sourcePath = options.sourcePath ?? "<markdown>";
  const base = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(contractPlugin, { sourcePath })
    .use(remarkRehype, { allowDangerousHtml: false })
    .use(slugHeadings)
    .use(collectToc);

  let processor;
  if (variant === "feed") {
    const canonicalUrl = "canonicalUrl" in options ? options.canonicalUrl : "";
    if (!URL.canParse(canonicalUrl))
      throw new Error(`feed rendering requires an absolute canonical URL: ${canonicalUrl}`);
    processor = base.use(feedTransforms, { canonicalUrl });
  } else {
    processor = base.use(pageTransforms, { locale: "locale" in options && options.locale ? options.locale : "ja" });
  }
  const file = await processor.use(rehypeStringify).process(markdown);
  return { html: String(file), toc: file.data.toc ?? [] };
}

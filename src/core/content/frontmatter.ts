import * as v from "valibot";
import { parseDocument } from "yaml";
import { FrontmatterSchema, type Frontmatter } from "./schema.ts";
import { ContentError } from "./types.ts";

const OPEN = "---\n";
const CLOSE = "\n---\n";

export type ParsedSource = { readonly frontmatter: Frontmatter; readonly body: string };

export function parsePostSource(source: string, sourcePath: string): ParsedSource {
  const fail = (message: string): never => {
    throw new ContentError(`${sourcePath}: ${message}`);
  };
  if (source.startsWith("﻿")) fail("must be UTF-8 without a BOM");
  if (source.includes("\r")) fail("must use LF line endings");
  if (!source.startsWith(OPEN)) fail("missing opening frontmatter delimiter");
  const end = source.indexOf(CLOSE, OPEN.length - 1);
  if (end === -1) fail("missing closing frontmatter delimiter");

  const yamlText = source.slice(OPEN.length, end + 1);
  const document = parseDocument(yamlText, { uniqueKeys: true, prettyErrors: false });
  if (document.errors.length > 0) {
    fail(`invalid frontmatter YAML: ${document.errors.map((e) => e.message).join("; ")}`);
  }
  const result = v.safeParse(FrontmatterSchema, document.toJS() ?? {});
  if (!result.success) {
    const issues = result.issues.map((issue) => {
      const key = issue.path?.map((p) => String(p.key)).join(".") ?? "(root)";
      return `${key}: ${issue.message}`;
    });
    throw new ContentError(`${sourcePath}: invalid frontmatter: ${issues.join("; ")}`);
  }
  return { frontmatter: result.output, body: source.slice(end + CLOSE.length) };
}

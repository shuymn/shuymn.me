import * as v from "valibot";
import { sections } from "./types.ts";

const trimmedText = v.pipe(v.string(), v.trim(), v.nonEmpty("must be a non-empty string"));

export const FrontmatterSchema = v.strictObject({
  title: trimmedText,
  description: v.optional(trimmedText),
  section: v.optional(v.picklist(sections), "writing"),
  statusNote: v.optional(trimmedText),
});

export type Frontmatter = v.InferOutput<typeof FrontmatterSchema>;

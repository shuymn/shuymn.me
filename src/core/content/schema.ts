import * as v from "valibot";
import { sections } from "./types.ts";
import { xmlTextIssue } from "./xml-text.ts";

const trimmedText = v.pipe(
  v.string(),
  v.rawCheck(({ dataset, addIssue }) => {
    if (!dataset.typed) return;
    const message = xmlTextIssue(dataset.value);
    if (message) addIssue({ message });
  }),
  v.trim(),
  v.nonEmpty("must be a non-empty string"),
);

export const FrontmatterSchema = v.strictObject({
  title: trimmedText,
  description: v.optional(trimmedText),
  section: v.optional(v.picklist(sections), "articles"),
  statusNote: v.optional(trimmedText),
});

export type Frontmatter = v.InferOutput<typeof FrontmatterSchema>;

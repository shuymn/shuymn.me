import { stringify } from "yaml";
import type { Locale } from "../content/types.ts";

export type MarkdownFileInput = {
  readonly title: string;
  readonly description: string;
  readonly publishedOn: string;
  readonly locale: Locale;
  readonly canonicalUrl: string;
  readonly body: string;
};

export function renderMarkdownFile(input: MarkdownFileInput): string {
  const frontmatter = stringify(
    {
      title: input.title,
      description: input.description,
      published: input.publishedOn,
      lang: input.locale,
      canonical: input.canonicalUrl,
    },
    { lineWidth: 0 },
  );
  return `---\n${frontmatter}---\n${input.body}`;
}

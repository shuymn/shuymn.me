import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { visit } from "unist-util-visit";
import { parseMarkdown } from "../core/markdown/parse.ts";
import { formatReviewJson, formatReviewMarkdown, resolveSubmissionEnrichments } from "./format.ts";
import { findSourceLineRange, stripFrontmatterWithLineOffset } from "./source-lines.ts";
import type { PageSnapshot, ReviewSubmission } from "./types.ts";

const SAMPLE_POST = [
  "---",
  'title: "Frontmatter Only Title"',
  'description: "Frontmatter secret phrase"',
  'statusNote: "Frontmatter status note"',
  "---",
  "",
  "## First Section",
  "",
  "Read [the guide](https://example.com/hidden-url) for **bold ideas** and `inlineCode`.",
  "Continuation on the next line.",
  "",
  "Repeated sentence appears here.",
  "",
  "## Second Section",
  "",
  "Repeated sentence appears here.",
  "",
  "```bash",
  "echo hello",
  "echo world",
  "```",
  "",
].join("\n");

describe("CLAIM-R03 source-lines mapping and deterministic formatters", () => {
  it("strips frontmatter and counts exact line offset", () => {
    const stripped = stripFrontmatterWithLineOffset(SAMPLE_POST);
    assert.ok(stripped);
    assert.equal(stripped.lineOffset, 5);
    assert.ok(stripped.body.startsWith("\n## First Section\n"));
  });

  it("maps inline Markdown (link label, bold, inline code) to exact 1-based file line ranges", () => {
    const range = findSourceLineRange({
      rawFile: SAMPLE_POST,
      quote: {
        exact: "the guide for bold ideas and inlineCode",
        prefix: "Read ",
        suffix: ".",
      },
    });
    assert.deepEqual(range, { startLine: 9, endLine: 9 });

    const multiLine = findSourceLineRange({
      rawFile: SAMPLE_POST,
      quote: {
        exact: "inlineCode. Continuation on the next line.",
        prefix: "and ",
        suffix: "",
      },
    });
    assert.deepEqual(multiLine, { startLine: 9, endLine: 10 });
  });

  it("maps lines inside fenced code blocks accurately", () => {
    const range = findSourceLineRange({
      rawFile: SAMPLE_POST,
      quote: { exact: "echo world", prefix: "echo hello\n", suffix: "" },
    });
    assert.deepEqual(range, { startLine: 20, endLine: 20 });
  });

  it("never matches frontmatter text or raw link URLs", () => {
    assert.equal(
      findSourceLineRange({
        rawFile: SAMPLE_POST,
        quote: { exact: "Frontmatter secret phrase", prefix: "", suffix: "" },
      }),
      undefined,
    );
    assert.equal(
      findSourceLineRange({
        rawFile: SAMPLE_POST,
        quote: { exact: "https://example.com/hidden-url", prefix: "", suffix: "" },
      }),
      undefined,
    );
  });

  it("disambiguates repeated passages with heading/context and omits lines when ambiguous", () => {
    assert.equal(
      findSourceLineRange({
        rawFile: SAMPLE_POST,
        quote: { exact: "Repeated sentence appears here.", prefix: "", suffix: "" },
      }),
      undefined,
    );

    const byHeading = findSourceLineRange({
      rawFile: SAMPLE_POST,
      quote: { exact: "Repeated sentence appears here.", prefix: "", suffix: "" },
      heading: "Second Section",
    });
    assert.deepEqual(byHeading, { startLine: 16, endLine: 16 });

    // Prefix disambiguates when suffix crosses into page chrome at the end of the Markdown body
    const postEndingWithRepeat = [
      "---",
      'title: "End Repeat"',
      "---",
      "",
      "## First Section",
      "",
      "Repeated sentence appears here.",
      "",
      "## Second Section",
      "",
      "Repeated sentence appears here.",
      "",
    ].join("\n");
    const byPrefixWithFooterSuffix = findSourceLineRange({
      rawFile: postEndingWithRepeat,
      quote: {
        exact: "Repeated sentence appears here.",
        prefix: "Second Section ",
        suffix: "History Shu YAMANI",
      },
    });
    assert.deepEqual(byPrefixWithFooterSuffix, { startLine: 11, endLine: 11 });
  });

  it("maps decoded newline entities (A&#10;B), list-nested fenced code, and rejects H1/date context mismatches", () => {
    const entityPost = ["---", 'title: "Entity Test"', "---", "", "A&#10;B", ""].join("\n");
    assert.deepEqual(
      findSourceLineRange({
        rawFile: entityPost,
        quote: { exact: "A\nB", prefix: "", suffix: "" },
      }),
      { startLine: 5, endLine: 5 },
    );

    const listCodePost = [
      "---",
      'title: "List Code"',
      "---",
      "",
      "- ```bash",
      "  echo inline-list-fence",
      "  ```",
      "- item",
      "  ```bash",
      "  echo nested-list-fence",
      "  ```",
      "",
    ].join("\n");
    assert.deepEqual(
      findSourceLineRange({
        rawFile: listCodePost,
        quote: { exact: "echo inline-list-fence", prefix: "", suffix: "" },
      }),
      { startLine: 6, endLine: 6 },
    );
    assert.deepEqual(
      findSourceLineRange({
        rawFile: listCodePost,
        quote: { exact: "echo nested-list-fence", prefix: "", suffix: "" },
      }),
      { startLine: 10, endLine: 10 },
    );

    const h1TitleMatchPost = [
      "---",
      'title: "Repeat me"',
      "---",
      "",
      "Intro paragraph before Repeat me in the body.",
      "",
    ].join("\n");
    // Selecting "Repeat me" inside <h1> gives suffix starting with publication date, which contradicts body neighbors
    assert.equal(
      findSourceLineRange({
        rawFile: h1TitleMatchPost,
        quote: { exact: "Repeat me", prefix: "", suffix: " 2026.01.01" },
      }),
      undefined,
    );

    // Selecting "Repeat me" outside .prose (inProse: false) skips body line mapping even without contradicting suffix
    const h1Snapshots = new Map<string, PageSnapshot>([
      [
        "ver-h1",
        {
          pagePath: "/posts/2026-01-01-h1",
          pageTitle: "Repeat me",
          sourcePath: "posts/2026-01-01-h1.md",
          rawFile: h1TitleMatchPost,
        },
      ],
    ]);
    const nonProseEnriched = resolveSubmissionEnrichments(
      {
        action: "submit",
        generalComment: "",
        pages: [
          {
            pagePath: "/posts/2026-01-01-h1",
            pageTitle: "Repeat me",
            pageVersion: "ver-h1",
            comments: [
              {
                id: "c-h1",
                quote: { exact: "Repeat me", prefix: "", suffix: "" },
                range: { startOffset: 0, endOffset: 9 },
                quoteAmbiguous: false,
                inProse: false,
                comment: "Title wording feedback",
                pageVersion: "ver-h1",
              },
            ],
          },
        ],
      },
      h1Snapshots,
    );
    assert.equal(nonProseEnriched.pages[0]?.comments[0]?.sourceLines, undefined);

    // Footnote reference omitted from context so passage adjacent to [^1] still resolves exact line
    const footnotePost = [
      "---",
      'title: "Footnote Test"',
      "---",
      "",
      "First target.[^1] Second phrase follows.[^2]",
      "",
      "[^1]: First footnote body.",
      "[^2]: Second footnote body.",
      "",
    ].join("\n");
    assert.deepEqual(
      findSourceLineRange({
        rawFile: footnotePost,
        quote: { exact: "First target.", prefix: "", suffix: " Second phrase follows." },
      }),
      { startLine: 5, endLine: 5 },
    );
    // Footnote body without backref ↩ in suffix resolves to its exact source line
    assert.deepEqual(
      findSourceLineRange({
        rawFile: footnotePost,
        quote: { exact: "First footnote body.", prefix: "Second phrase follows. ", suffix: " Second footnote body." },
      }),
      { startLine: 7, endLine: 7 },
    );

    // Footnote definitions follow first footnoteReference order (matching remark-rehype DOM order)
    const reorderedFootnotes = [
      "---",
      'title: "Reordered Footnotes"',
      "---",
      "",
      "See[^b] and[^a].",
      "",
      "[^a]: Same footnote.",
      "",
      "[^b]: Same footnote.",
      "",
    ].join("\n");
    assert.deepEqual(
      findSourceLineRange({
        rawFile: reorderedFootnotes,
        quote: { exact: "Same footnote.", prefix: "See and. ", suffix: " Same footnote." },
      }),
      { startLine: 9, endLine: 9 },
    );
    assert.deepEqual(
      findSourceLineRange({
        rawFile: reorderedFootnotes,
        quote: { exact: "Same footnote.", prefix: "Same footnote. ", suffix: "" },
      }),
      { startLine: 7, endLine: 7 },
    );

    // Nested footnote definition inside another footnote definition is still resolved in reference order
    const nestedFootnotes = [
      "---",
      'title: "Nested Footnotes"',
      "---",
      "",
      "See[^b] then[^a].",
      "",
      "[^a]: Same footnote.",
      "",
      "    [^b]: Same footnote.",
      "",
    ].join("\n");
    assert.deepEqual(
      findSourceLineRange({
        rawFile: nestedFootnotes,
        quote: { exact: "Same footnote.", prefix: "See then. ", suffix: " Same footnote." },
      }),
      { startLine: 9, endLine: 9 },
    );
  });

  it("emits quoted text literally in fenced blocks so Markdown/HTML in quotes cannot re-parse", () => {
    const literalQuote = "Check [label](https://example.com), **literal stars**, <img src=x>, and ```fence```.";
    const md = formatReviewMarkdown({
      action: "submit",
      generalComment: "",
      pages: [
        {
          pagePath: "/posts/2026-01-01-literal",
          pageTitle: "Literal Test",
          sourcePath: "posts/2026-01-01-literal.md",
          comments: [
            {
              id: "c1",
              quote: literalQuote,
              comment: "Keep literal syntax",
            },
          ],
        },
      ],
    });

    const tree = parseMarkdown(md);
    const forbiddenTypes: string[] = [];
    const codeValues: string[] = [];
    visit(tree, (node) => {
      if (node.type === "link" || node.type === "strong" || node.type === "html") {
        forbiddenTypes.push(node.type);
      }
      if (node.type === "code") {
        codeValues.push(node.value);
      }
    });
    assert.deepEqual(forbiddenTypes, []);
    assert.ok(
      codeValues.includes(literalQuote),
      `expected literal quote in a code block, got: ${JSON.stringify(codeValues)}`,
    );
  });

  it("omits source lines for version-drifted or unfound snapshots and formats Markdown/JSON safely", () => {
    const snapshots = new Map<string, PageSnapshot>([
      [
        "ver-1",
        {
          pagePath: "/posts/2026-01-01-sample",
          pageTitle: "Sample `Title` [v1]",
          sourcePath: "posts/2026-01-01-sample.md",
          rawFile: SAMPLE_POST,
        },
      ],
    ]);

    const submission: ReviewSubmission = {
      action: "submit",
      generalComment: "Overall note with ```fence``` and\n### fake heading",
      pages: [
        {
          pagePath: "/posts/2026-01-01-sample",
          pageTitle: "Sample `Title` [v1]",
          pageVersion: "ver-1",
          comments: [
            {
              id: "c2",
              quote: { exact: "Repeated sentence appears here.", prefix: "", suffix: "" },
              range: { startOffset: 100, endOffset: 131 },
              quoteAmbiguous: true,
              comment: "Second comment with ```\n## injected\n``` inside",
              pageVersion: "ver-1",
              heading: "Second Section",
            },
            {
              id: "c1",
              quote: { exact: "the guide for bold ideas and inlineCode", prefix: "Read ", suffix: "." },
              range: { startOffset: 20, endOffset: 59 },
              quoteAmbiguous: false,
              comment: "First comment (comes earlier in document)",
              pageVersion: "ver-1",
              heading: "First Section",
            },
            {
              id: "c3",
              quote: { exact: "Old text from drifted snapshot", prefix: "", suffix: "" },
              range: { startOffset: 200, endOffset: 230 },
              quoteAmbiguous: false,
              comment: "From unknown version",
              pageVersion: "ver-missing",
            },
          ],
        },
      ],
    };

    const enriched = resolveSubmissionEnrichments(submission, snapshots);
    assert.equal(enriched.pages.length, 1);
    const page = enriched.pages[0];
    assert.ok(page);
    assert.equal(page.sourcePath, "posts/2026-01-01-sample.md");
    // Ordered deterministically by range.startOffset ascending
    assert.deepEqual(
      page.comments.map((c) => c.id),
      ["c1", "c2", "c3"],
    );
    assert.deepEqual(page.comments[0]?.sourceLines, { startLine: 9, endLine: 9 });
    assert.deepEqual(page.comments[1]?.sourceLines, { startLine: 16, endLine: 16 });
    assert.equal(page.comments[2]?.sourceLines, undefined);

    const md = formatReviewMarkdown(enriched);
    assert.match(md, /posts\/2026-01-01-sample\.md:9/);
    assert.match(md, /posts\/2026-01-01-sample\.md:16/);
    // Dynamic fence length (>3 backticks) prevents triple-backtick breakout
    assert.match(md, /````text\nSecond comment with ```/);
    assert.match(md, /````text\nOverall note with ```fence```/);
    // Escaped inline title
    assert.match(md, /Sample \\`Title\\` \\\[v1\\\]/);

    const json: unknown = JSON.parse(formatReviewJson(enriched));
    assert.deepEqual(json, enriched);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatReviewJson, formatReviewMarkdown, resolveSubmissionEnrichments } from "./format.ts";
import { findSourceLineRange, stripFrontmatterWithLineOffset } from "./source-lines.ts";
import type { PageSnapshot, ReviewSubmission } from "./types.ts";

const SAMPLE_POST = [
  "---",
  'title: "Frontmatter Only Title"',
  'description: "Frontmatter secret phrase"',
  "section: articles",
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

    // Prefix disambiguates even when suffix crosses into page chrome outside the Markdown body
    const byPrefixWithFooterSuffix = findSourceLineRange({
      rawFile: SAMPLE_POST,
      quote: {
        exact: "Repeated sentence appears here.",
        prefix: "Second Section ",
        suffix: "History Shu YAMANI",
      },
    });
    assert.deepEqual(byPrefixWithFooterSuffix, { startLine: 16, endLine: 16 });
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

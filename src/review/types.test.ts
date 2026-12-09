import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_COMMENT_LENGTH, MAX_QUOTE_LENGTH, MAX_TOTAL_COMMENTS } from "./limits.ts";
import { ReviewValidationError, parseReviewSubmission, safeParseReviewSubmission } from "./types.ts";

function makeComment(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    quote: { exact: "Hello world", prefix: "Intro: ", suffix: " end." },
    range: { startOffset: 7, endOffset: 18 },
    quoteAmbiguous: false,
    comment: "Clarify this sentence.",
    pageVersion: "v1-abc123",
    heading: "Overview",
    headingId: "overview",
    ...overrides,
  };
}

function makePage(overrides: Record<string, unknown> = {}) {
  return {
    pagePath: "/posts/2020-04-02-hello-world",
    pageTitle: "Hello World",
    pageVersion: "v1-abc123",
    comments: [makeComment()],
    ...overrides,
  };
}

describe("CLAIM-R02 review submission schema validation", () => {
  it("accepts a valid multi-page submit payload", () => {
    const parsed = parseReviewSubmission({
      action: "submit",
      generalComment: "Looks solid overall.",
      pages: [
        makePage(),
        makePage({
          pagePath: "/posts/2021-01-06-toy-problem",
          pageTitle: "Toy Problem",
          pageVersion: "v2-def456",
          comments: [makeComment({ id: "c2", pageVersion: "v2-def456" })],
        }),
      ],
    });
    assert.equal(parsed.action, "submit");
    assert.equal(parsed.pages.length, 2);
    assert.equal(parsed.pages[0]?.comments[0]?.quote.exact, "Hello world");
  });

  it("accepts submit with zero comments when generalComment is non-blank", () => {
    const parsed = parseReviewSubmission({
      action: "submit",
      generalComment: "Please tighten the introduction.",
      pages: [makePage({ comments: [] })],
    });
    assert.equal(parsed.action, "submit");
    assert.equal(parsed.pages[0]?.comments.length, 0);
  });

  it("accepts approve with zero comments and blank generalComment", () => {
    const parsed = parseReviewSubmission({
      action: "approve",
      generalComment: "   ",
      pages: [makePage({ comments: [] })],
    });
    assert.equal(parsed.action, "approve");
  });

  it("rejects submit with zero comments and blank generalComment", () => {
    const result = safeParseReviewSubmission({
      action: "submit",
      generalComment: "  \n\t  ",
      pages: [makePage({ comments: [] })],
    });
    assert.equal(result.ok, false);
    assert.throws(
      () =>
        parseReviewSubmission({
          action: "submit",
          generalComment: "",
          pages: [makePage({ comments: [] })],
        }),
      ReviewValidationError,
    );
  });

  it("rejects unknown keys at every nesting level (v.strictObject)", () => {
    assert.equal(
      safeParseReviewSubmission({
        action: "approve",
        generalComment: "",
        pages: [makePage({ comments: [] })],
        extra: true,
      }).ok,
      false,
    );
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [makePage({ unexpected: 1 })],
      }).ok,
      false,
    );
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [makePage({ comments: [makeComment({ foo: "bar" })] })],
      }).ok,
      false,
    );
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [
          makePage({
            comments: [
              makeComment({
                quote: { exact: "Hello", prefix: "", suffix: "", injected: 1 },
              }),
            ],
          }),
        ],
      }).ok,
      false,
    );
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [
          makePage({
            comments: [
              makeComment({
                range: { startOffset: 0, endOffset: 5, extra: 9 },
              }),
            ],
          }),
        ],
      }).ok,
      false,
    );
  });

  it("rejects blank quotes, blank comments, invalid offsets, and invalid actions", () => {
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [makePage({ comments: [makeComment({ comment: "   \n" })] })],
      }).ok,
      false,
    );
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [
          makePage({
            comments: [makeComment({ quote: { exact: "   ", prefix: "", suffix: "" } })],
          }),
        ],
      }).ok,
      false,
    );
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [makePage({ comments: [makeComment({ range: { startOffset: 10, endOffset: 10 } })] })],
      }).ok,
      false,
    );
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [makePage({ comments: [makeComment({ range: { startOffset: -1, endOffset: 5 } })] })],
      }).ok,
      false,
    );
    assert.equal(
      safeParseReviewSubmission({
        action: "reject",
        generalComment: "nope",
        pages: [makePage()],
      }).ok,
      false,
    );
  });

  it("rejects oversized strings, comment counts exceeding MAX_TOTAL_COMMENTS, and duplicate pagePaths", () => {
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [
          makePage({
            comments: [makeComment({ quote: { exact: "a".repeat(MAX_QUOTE_LENGTH + 1), prefix: "", suffix: "" } })],
          }),
        ],
      }).ok,
      false,
    );
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [makePage({ comments: [makeComment({ comment: "x".repeat(MAX_COMMENT_LENGTH + 1) })] })],
      }).ok,
      false,
    );
    const half = Math.floor(MAX_TOTAL_COMMENTS / 2) + 1;
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [
          makePage({
            pagePath: "/posts/a",
            comments: Array.from({ length: half }, (_, i) => makeComment({ id: `a-${i}` })),
          }),
          makePage({
            pagePath: "/posts/b",
            comments: Array.from({ length: half }, (_, i) => makeComment({ id: `b-${i}` })),
          }),
        ],
      }).ok,
      false,
    );
    assert.equal(
      safeParseReviewSubmission({
        action: "submit",
        generalComment: "",
        pages: [makePage(), makePage()],
      }).ok,
      false,
    );
  });
});

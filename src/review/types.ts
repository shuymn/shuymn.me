import * as v from "valibot";
import {
  MAX_COMMENTS,
  MAX_COMMENTS_PER_PAGE,
  MAX_COMMENT_LENGTH,
  MAX_CONTEXT_LENGTH,
  MAX_GENERAL_COMMENT_LENGTH,
  MAX_HEADING_LENGTH,
  MAX_ID_LENGTH,
  MAX_PAGES,
  MAX_PAGE_TITLE_LENGTH,
  MAX_PATH_LENGTH,
  MAX_QUOTE_LENGTH,
  MAX_REQUEST_BODY_BYTES,
  MAX_REVIEW_BODY_BYTES,
  MAX_TITLE_LENGTH,
  MAX_TOTAL_COMMENTS,
  MAX_VERSION_LENGTH,
  clampTextSafe,
} from "./limits.ts";

export {
  MAX_COMMENTS,
  MAX_COMMENTS_PER_PAGE,
  MAX_COMMENT_LENGTH,
  MAX_CONTEXT_LENGTH,
  MAX_GENERAL_COMMENT_LENGTH,
  MAX_HEADING_LENGTH,
  MAX_ID_LENGTH,
  MAX_PAGES,
  MAX_PAGE_TITLE_LENGTH,
  MAX_PATH_LENGTH,
  MAX_QUOTE_LENGTH,
  MAX_REQUEST_BODY_BYTES,
  MAX_REVIEW_BODY_BYTES,
  MAX_TITLE_LENGTH,
  MAX_TOTAL_COMMENTS,
  MAX_VERSION_LENGTH,
  clampTextSafe,
};

export class ReviewValidationError extends Error {
  override name = "ReviewValidationError";
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid review submission: ${issues.join("; ")}`);
    this.issues = issues;
  }
}

const nonBlankBounded = (max: number, label: string) =>
  v.pipe(
    v.string(),
    v.minLength(1, `${label} must not be empty`),
    v.maxLength(max, `${label} must be at most ${max} characters`),
    v.check((value) => value.trim().length > 0, `${label} must not be blank`),
  );

const nonNegSafeInt = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

export const TextQuoteSchema = v.strictObject({
  exact: nonBlankBounded(MAX_QUOTE_LENGTH, "quote.exact"),
  prefix: v.pipe(v.string(), v.maxLength(MAX_CONTEXT_LENGTH)),
  suffix: v.pipe(v.string(), v.maxLength(MAX_CONTEXT_LENGTH)),
});

export const TextOffsetRangeSchema = v.pipe(
  v.strictObject({
    startOffset: nonNegSafeInt,
    endOffset: nonNegSafeInt,
  }),
  v.check((range) => range.endOffset > range.startOffset, "endOffset must be greater than startOffset"),
);

export const ReviewCommentSchema = v.strictObject({
  id: nonBlankBounded(MAX_ID_LENGTH, "id"),
  quote: TextQuoteSchema,
  range: TextOffsetRangeSchema,
  quoteAmbiguous: v.boolean(),
  inProse: v.optional(v.boolean()),
  comment: nonBlankBounded(MAX_COMMENT_LENGTH, "comment"),
  pageVersion: nonBlankBounded(MAX_VERSION_LENGTH, "pageVersion"),
  heading: v.optional(nonBlankBounded(MAX_HEADING_LENGTH, "heading")),
  headingId: v.optional(nonBlankBounded(MAX_HEADING_LENGTH, "headingId")),
  createdAt: v.optional(v.pipe(v.string(), v.maxLength(64))),
});

export const PageReviewPayloadSchema = v.strictObject({
  pagePath: v.pipe(
    v.string(),
    v.minLength(1),
    v.maxLength(MAX_PATH_LENGTH),
    v.check((path) => path.startsWith("/"), "pagePath must start with /"),
  ),
  pageTitle: v.pipe(v.string(), v.maxLength(MAX_TITLE_LENGTH)),
  pageVersion: nonBlankBounded(MAX_VERSION_LENGTH, "pageVersion"),
  comments: v.pipe(v.array(ReviewCommentSchema), v.maxLength(MAX_COMMENTS)),
});

export const ReviewActionSchema = v.picklist(["submit", "approve"]);

export const ReviewSubmissionSchema = v.pipe(
  v.strictObject({
    action: ReviewActionSchema,
    generalComment: v.pipe(v.string(), v.maxLength(MAX_GENERAL_COMMENT_LENGTH)),
    pages: v.pipe(v.array(PageReviewPayloadSchema), v.minLength(1), v.maxLength(MAX_PAGES)),
  }),
  v.check((submission) => {
    const seen = new Set<string>();
    for (const page of submission.pages) {
      if (seen.has(page.pagePath)) return false;
      seen.add(page.pagePath);
    }
    return true;
  }, "pages must not contain duplicate pagePath entries"),
  v.check((submission) => {
    let total = 0;
    for (const page of submission.pages) total += page.comments.length;
    return total <= MAX_COMMENTS;
  }, `total comments across all pages must be at most ${MAX_COMMENTS}`),
  v.check((submission) => {
    if (submission.action === "approve") return true;
    let total = 0;
    for (const page of submission.pages) total += page.comments.length;
    return total >= 1 || submission.generalComment.trim().length > 0;
  }, "submit action requires at least one comment or a non-blank generalComment"),
);

export type TextQuote = v.InferOutput<typeof TextQuoteSchema>;
export type TextOffsetRange = v.InferOutput<typeof TextOffsetRangeSchema>;
export type ReviewComment = v.InferOutput<typeof ReviewCommentSchema>;
export type PageReviewPayload = v.InferOutput<typeof PageReviewPayloadSchema>;
export type ReviewAction = v.InferOutput<typeof ReviewActionSchema>;
export type ReviewSubmission = v.InferOutput<typeof ReviewSubmissionSchema>;

export type ReviewClientConfig = {
  readonly sessionId: string;
  readonly sessionToken: string;
  readonly pagePath: string;
  readonly pageTitle: string;
  readonly pageVersion: string;
  readonly sourcePath?: string;
  readonly targetPath: string;
};

export type SourceLineRange = {
  readonly startLine: number;
  readonly endLine: number;
};

export type PageSnapshot = {
  readonly pagePath: string;
  readonly pageTitle: string;
  readonly sourcePath?: string;
  readonly rawFile?: string;
};

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly string[] };

export function safeParseReviewSubmission(input: unknown): ParseResult<ReviewSubmission> {
  const result = v.safeParse(ReviewSubmissionSchema, input);
  if (result.success) return { ok: true, value: result.output };
  const issues = result.issues.map((issue) => {
    const key = issue.path?.map((segment) => String(segment.key)).join(".") ?? "(root)";
    return `${key}: ${issue.message}`;
  });
  return { ok: false, issues };
}

export function parseReviewSubmission(input: unknown): ReviewSubmission {
  const parsed = safeParseReviewSubmission(input);
  if (!parsed.ok) throw new ReviewValidationError(parsed.issues);
  return parsed.value;
}

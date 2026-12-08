import { findSourceLineRange } from "./source-lines.ts";
import type { PageSnapshot, ReviewAction, ReviewSubmission, SourceLineRange } from "./types.ts";

export type EnrichedReviewComment = {
  readonly id: string;
  readonly quote: string;
  readonly comment: string;
  readonly heading?: string;
  readonly headingId?: string;
  readonly sourceLines?: SourceLineRange;
};

export type EnrichedPageReview = {
  readonly pagePath: string;
  readonly pageTitle: string;
  readonly sourcePath?: string;
  readonly comments: readonly EnrichedReviewComment[];
};

export type EnrichedReviewSubmission = {
  readonly action: ReviewAction;
  readonly generalComment: string;
  readonly pages: readonly EnrichedPageReview[];
};

export function resolveSubmissionEnrichments(
  submission: ReviewSubmission,
  snapshots: ReadonlyMap<string, PageSnapshot>,
): EnrichedReviewSubmission {
  const pages: EnrichedPageReview[] = submission.pages.map((page) => {
    const pageSnap = snapshots.get(page.pageVersion);
    const orderedComments = page.comments
      .map((comment, index) => ({ comment, index }))
      .toSorted(
        (a, b) =>
          a.comment.range.startOffset - b.comment.range.startOffset ||
          a.comment.range.endOffset - b.comment.range.endOffset ||
          a.index - b.index,
      );

    let resolvedSourcePath = pageSnap?.sourcePath;
    const comments: EnrichedReviewComment[] = orderedComments.map(({ comment }) => {
      const commentSnap = snapshots.get(comment.pageVersion);
      if (resolvedSourcePath === undefined && commentSnap?.sourcePath !== undefined) {
        resolvedSourcePath = commentSnap.sourcePath;
      }
      const sourceLines =
        commentSnap?.rawFile !== undefined && commentSnap.pagePath === page.pagePath
          ? findSourceLineRange({
              rawFile: commentSnap.rawFile,
              quote: comment.quote,
              ...(comment.heading !== undefined ? { heading: comment.heading } : {}),
            })
          : undefined;

      return {
        id: comment.id,
        quote: comment.quote.exact,
        comment: comment.comment,
        ...(comment.heading !== undefined ? { heading: comment.heading } : {}),
        ...(comment.headingId !== undefined ? { headingId: comment.headingId } : {}),
        ...(sourceLines !== undefined ? { sourceLines } : {}),
      };
    });

    return {
      pagePath: page.pagePath,
      pageTitle: page.pageTitle,
      ...(resolvedSourcePath !== undefined ? { sourcePath: resolvedSourcePath } : {}),
      comments,
    };
  });

  return {
    action: submission.action,
    generalComment: submission.generalComment,
    pages,
  };
}

function escapeInlineMarkdown(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_{}[\]()#+\-.!<>|]/g, "\\$&");
}

function inlineCode(text: string): string {
  const cleaned = text.replace(/\r?\n/g, " ");
  const matches = cleaned.match(/`+/g);
  const longest = matches ? Math.max(...matches.map((m) => m.length)) : 0;
  const fence = "`".repeat(longest + 1);
  const pad = cleaned.startsWith("`") || cleaned.endsWith("`") ? " " : "";
  return `${fence}${pad}${cleaned}${pad}${fence}`;
}

function fencedBlock(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n");
  const matches = normalized.match(/`{3,}/g);
  const longest = matches ? Math.max(...matches.map((m) => m.length)) : 2;
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${normalized}\n${fence}`;
}

function blockquote(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => (line.length > 0 ? `> ${line}` : ">"))
    .join("\n");
}

function formatLineRef(sourcePath: string | undefined, lines: SourceLineRange | undefined): string | undefined {
  if (!lines) return undefined;
  const linePart = lines.startLine === lines.endLine ? `${lines.startLine}` : `${lines.startLine}-${lines.endLine}`;
  return sourcePath ? `${sourcePath}:${linePart}` : `L${linePart}`;
}

export function formatReviewMarkdown(submission: EnrichedReviewSubmission): string {
  const totalComments = submission.pages.reduce((sum, page) => sum + page.comments.length, 0);
  const lines: string[] = [
    "# Review Feedback",
    "",
    `- Action: ${inlineCode(submission.action)}`,
    `- Pages: ${submission.pages.length}`,
    `- Comments: ${totalComments}`,
  ];

  if (submission.generalComment.trim().length > 0) {
    lines.push("", "## Overall Note", "", fencedBlock(submission.generalComment.trim()));
  }

  for (const page of submission.pages) {
    lines.push("", `## Page: ${inlineCode(page.pagePath)}`, "");
    if (page.pageTitle.trim().length > 0) {
      lines.push(`- Title: ${escapeInlineMarkdown(page.pageTitle)}`);
    }
    if (page.sourcePath !== undefined) {
      lines.push(`- Source: ${inlineCode(page.sourcePath)}`);
    }
    if (page.comments.length === 0) {
      lines.push("", "_No inline comments on this page._");
      continue;
    }

    for (let i = 0; i < page.comments.length; i++) {
      const comment = page.comments[i]!;
      const meta: string[] = [];
      const lineRef = formatLineRef(page.sourcePath, comment.sourceLines);
      if (lineRef) meta.push(inlineCode(lineRef));
      if (comment.heading) meta.push(`Heading: ${escapeInlineMarkdown(comment.heading)}`);
      const suffix = meta.length > 0 ? ` (${meta.join(", ")})` : "";
      lines.push(
        "",
        `### Comment ${i + 1}${suffix}`,
        "",
        "Quote:",
        blockquote(comment.quote),
        "",
        "Feedback:",
        fencedBlock(comment.comment.trim()),
      );
    }
  }

  return `${lines.join("\n")}\n`;
}

export function formatReviewJson(submission: EnrichedReviewSubmission): string {
  return `${JSON.stringify(submission, null, 2)}\n`;
}

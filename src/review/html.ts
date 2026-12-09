import { serializeScriptJson } from "../core/site/jsonld.ts";
import { MAX_PAGE_TITLE_LENGTH, clampTextSafe } from "./limits.ts";
import type { ReviewClientConfig } from "./types.ts";

export const REVIEW_CONFIG_ELEMENT_ID = "shuymn-review-config";
export const REVIEW_STYLESHEET_HREF = "/src/review/client/review.css?direct";
export const REVIEW_SCRIPT_SRC = "/src/review/client/main.ts";

export function injectReviewOverlay(html: string, config: ReviewClientConfig): string {
  const safeConfig: ReviewClientConfig = {
    ...config,
    pageTitle: clampTextSafe(config.pageTitle, MAX_PAGE_TITLE_LENGTH),
  };
  const json = serializeScriptJson(safeConfig);
  const injection =
    `\n<link rel="stylesheet" href="${REVIEW_STYLESHEET_HREF}">\n` +
    `<script type="application/json" id="${REVIEW_CONFIG_ELEMENT_ID}">${json}</script>\n` +
    `<script type="module" src="${REVIEW_SCRIPT_SRC}"></script>\n`;

  let bodyCloseIndex = -1;
  // Match directly against original HTML so characters like U+0130 (İ) whose toLowerCase() expands length cannot shift offsets.
  for (const match of html.matchAll(/<\/body>/gi)) {
    bodyCloseIndex = match.index;
  }
  if (bodyCloseIndex === -1) {
    return `${html}${injection}`;
  }
  return `${html.slice(0, bodyCloseIndex)}${injection}${html.slice(bodyCloseIndex)}`;
}

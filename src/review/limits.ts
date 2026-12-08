export const MAX_COMMENTS = 200;
export const MAX_COMMENTS_PER_PAGE = MAX_COMMENTS;
export const MAX_TOTAL_COMMENTS = MAX_COMMENTS;
export const MAX_PAGES = 100;
export const MAX_QUOTE_LENGTH = 4_000;
export const MAX_CONTEXT_LENGTH = 200;
export const MAX_COMMENT_LENGTH = 16_000;
export const MAX_GENERAL_COMMENT_LENGTH = 16_000;
export const MAX_HEADING_LENGTH = 500;
export const MAX_TITLE_LENGTH = 500;
export const MAX_PAGE_TITLE_LENGTH = MAX_TITLE_LENGTH;
export const MAX_PATH_LENGTH = 500;
export const MAX_ID_LENGTH = 128;
export const MAX_VERSION_LENGTH = 128;
export const MAX_REVIEW_BODY_BYTES = 256 * 1024;
export const MAX_REQUEST_BODY_BYTES = MAX_REVIEW_BODY_BYTES;

export function clampTextSafe(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  let end = maxLength;
  const lastCode = value.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return value.slice(0, end).trimEnd();
}

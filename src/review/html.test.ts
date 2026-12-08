import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromHtml } from "hast-util-from-html";
import { select } from "hast-util-select";
import { toString as hastToString } from "hast-util-to-string";
import { REVIEW_CONFIG_ELEMENT_ID, injectReviewOverlay } from "./html.ts";
import { hasLoneSurrogate } from "./client/text-stream.ts";
import { MAX_PAGES, MAX_PAGE_TITLE_LENGTH } from "./limits.ts";
import { type ReviewClientConfig, parseReviewSubmission, safeParseReviewSubmission } from "./types.ts";

describe("CLAIM-R04 injectReviewOverlay", () => {
  it("injects ?direct CSS, < -escaped JSON config, and module script before the last </body>", () => {
    const html = [
      "<!doctype html>",
      "<html>",
      "<head><title>Test</title></head>",
      "<body><main><p>Example containing literal </body> in text</p></main></body>",
      "</html>",
    ].join("\n");

    const config: ReviewClientConfig = {
      sessionId: "sess-123",
      sessionToken: "tok-456",
      pagePath: "/posts/2026-01-01-test",
      pageTitle: "Tricky $& $' $` </script><img src=x onerror=alert(1)>",
      pageVersion: "ver-789",
      sourcePath: "posts/2026-01-01-test.md",
      targetPath: "/posts/2026-01-01-test",
    };

    const output = injectReviewOverlay(html, config);
    // Must not corrupt HTML with $& replacement patterns or unescaped </script>
    assert.ok(!output.includes("</script><img"));
    assert.ok(output.includes("\\u003C/script>"));
    assert.ok(output.includes("/src/review/client/review.css?direct"));
    assert.ok(output.includes("/src/review/client/main.ts"));

    // Verify clean HTML structure via hast-util-from-html
    const tree = fromHtml(output);
    const link = select('link[rel="stylesheet"][href="/src/review/client/review.css?direct"]', tree);
    assert.ok(link, "missing ?direct stylesheet link");

    const configScript = select(`script#${REVIEW_CONFIG_ELEMENT_ID}[type="application/json"]`, tree);
    assert.ok(configScript, "missing review config JSON script");
    const parsedConfig: unknown = JSON.parse(hastToString(configScript));
    assert.deepEqual(parsedConfig, config);

    const moduleScript = select('script[type="module"][src="/src/review/client/main.ts"]', tree);
    assert.ok(moduleScript, "missing module script");

    // Injected before the last </body>, not the literal earlier one
    const firstLiteralBody = output.indexOf("literal </body>");
    const injectedConfigPos = output.indexOf(REVIEW_CONFIG_ELEMENT_ID);
    const lastBodyClose = output.lastIndexOf("</body>");
    assert.ok(firstLiteralBody < injectedConfigPos);
    assert.ok(injectedConfigPos < lastBodyClose);
  });

  it("preserves exact </body> offset when HTML contains U+0130 (İ) whose toLowerCase() expands length", () => {
    const html = "<!doctype html><html><head><title>İ</title></head><body><main>İstanbul İ</main></body></html>";
    const config: ReviewClientConfig = {
      sessionId: "sess-i",
      sessionToken: "tok-i",
      pagePath: "/",
      pageTitle: "İ",
      pageVersion: "v1",
      targetPath: "/",
    };

    const output = injectReviewOverlay(html, config);
    assert.ok(output.endsWith("</body></html>"), `expected intact </body></html>, got: ${output.slice(-30)}`);
    const tree = fromHtml(output);
    const configScript = select(`script#${REVIEW_CONFIG_ELEMENT_ID}[type="application/json"]`, tree);
    assert.ok(configScript);
    assert.deepEqual(JSON.parse(hastToString(configScript)), config);
  });

  it("clamps >500-char pageTitle surrogate-safely so submitted payloads stay schema-valid", () => {
    // Emoji starts at code unit MAX_PAGE_TITLE_LENGTH - 1 so naive slicing at MAX_PAGE_TITLE_LENGTH splits the pair.
    const longTitle = `${"a".repeat(MAX_PAGE_TITLE_LENGTH - 1)}🚀extra`;
    const config: ReviewClientConfig = {
      sessionId: "sess-long",
      sessionToken: "tok-long",
      pagePath: "/posts/2026-01-01-long",
      pageTitle: longTitle,
      pageVersion: "v1",
      targetPath: "/posts/2026-01-01-long",
    };

    const output = injectReviewOverlay("<html><body><main></main></body></html>", config);
    const tree = fromHtml(output);
    const configScript = select(`script#${REVIEW_CONFIG_ELEMENT_ID}[type="application/json"]`, tree);
    assert.ok(configScript);
    const parsed: unknown = JSON.parse(hastToString(configScript));
    assert.ok(parsed !== null && typeof parsed === "object" && "pageTitle" in parsed);
    const title = String(parsed.pageTitle);
    assert.ok(
      title.length <= MAX_PAGE_TITLE_LENGTH,
      `expected length <= ${MAX_PAGE_TITLE_LENGTH}, got ${title.length}`,
    );
    assert.equal(hasLoneSurrogate(title), false);

    // Clamped title passes parseReviewSubmission cleanly
    const submitted = parseReviewSubmission({
      action: "approve",
      generalComment: "",
      pages: [{ pagePath: config.pagePath, pageTitle: title, pageVersion: config.pageVersion, comments: [] }],
    });
    assert.equal(submitted.pages[0]?.pageTitle, title);

    // Verify MAX_PAGES boundary
    const pagesAtLimit = Array.from({ length: MAX_PAGES }, (_, i) => ({
      pagePath: `/posts/p-${i}`,
      pageTitle: title,
      pageVersion: "v1",
      comments: [],
    }));
    assert.equal(safeParseReviewSubmission({ action: "approve", generalComment: "", pages: pagesAtLimit }).ok, true);
    assert.equal(
      safeParseReviewSubmission({
        action: "approve",
        generalComment: "",
        pages: [...pagesAtLimit, { pagePath: "/posts/p-overflow", pageTitle: title, pageVersion: "v1", comments: [] }],
      }).ok,
      false,
    );
  });
});

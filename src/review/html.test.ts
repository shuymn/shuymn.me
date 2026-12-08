import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromHtml } from "hast-util-from-html";
import { select } from "hast-util-select";
import { toString as hastToString } from "hast-util-to-string";
import { REVIEW_CONFIG_ELEMENT_ID, injectReviewOverlay } from "./html.ts";
import type { ReviewClientConfig } from "./types.ts";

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
});

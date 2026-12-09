import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { distDir, htmlFiles, listFiles } from "./helpers.ts";

const FORBIDDEN_PATTERNS = [/shuymn-review/, /__review\/(?:submit|cancel)/, /src\/review\//];

describe("CLAIM-R08 dist isolation from local review tooling", () => {
  it("emits zero review files in dist/", () => {
    const files = listFiles(distDir);
    const reviewFiles = files.filter((file) => /(?:^|\/)review(?:[./-]|$)/i.test(file));
    assert.deepEqual(reviewFiles, []);
  });

  it("contains zero review overlay or API references in dist/ HTML, JS, CSS, and _headers", () => {
    const textFiles = listFiles(distDir).filter(
      (file) =>
        file.endsWith(".html") ||
        file.endsWith(".js") ||
        file.endsWith(".css") ||
        file === "_headers" ||
        file === "_redirects",
    );
    assert.ok(htmlFiles().length > 0);
    for (const file of textFiles) {
      const content = readFileSync(join(distDir, file), "utf8");
      for (const pattern of FORBIDDEN_PATTERNS) {
        assert.doesNotMatch(content, pattern, `unexpected review reference in dist/${file}`);
      }
    }
  });
});

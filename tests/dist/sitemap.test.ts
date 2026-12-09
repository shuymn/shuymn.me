import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { SITE, distDir, htmlFiles, readSourcePosts, urlPathForHtml } from "./helpers.ts";

describe("CLAIM-14 sitemap and robots", () => {
  const xml = readFileSync(join(distDir, "sitemap.xml"), "utf8");
  const parsed = new XMLParser({ ignoreAttributes: false, isArray: (name) => name === "url" }).parse(xml);
  const locs: string[] = parsed.urlset.url.map((u: { loc: string }) => u.loc);

  it("is a valid urlset with unique canonical URLs", () => {
    assert.equal(XMLValidator.validate(xml), true);
    assert.equal(parsed.urlset["@_xmlns"], "http://www.sitemaps.org/schemas/sitemap/0.9");
    assert.equal(new Set(locs).size, locs.length);
    for (const loc of locs) assert.ok(loc.startsWith(`${SITE}/`), loc);
  });

  it("equals the emitted public HTML files minus 404", () => {
    const expected = htmlFiles()
      .filter((file) => file !== "404.html")
      .map((file) => new URL(urlPathForHtml(file), SITE).href);
    assert.deepEqual(locs.toSorted(), expected.toSorted());
    assert.equal(locs.length, 3 + readSourcePosts().length);
    assert.equal(
      locs.some((loc) => loc.includes("404")),
      false,
    );
  });

  it("references the sitemap from robots.txt", () => {
    assert.equal(
      readFileSync(join(distDir, "robots.txt"), "utf8"),
      `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`,
    );
  });
});

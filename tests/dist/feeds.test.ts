import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { SITE, distDir, newestFirst, readSourcePosts } from "./helpers.ts";

const xml = readFileSync(join(distDir, "rss.xml"), "utf8");
const parsed = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  isArray: (name) => name === "item",
}).parse(xml);
type Item = {
  guid: { "#text": string; "@_isPermaLink": string };
  pubDate: string;
  link: string;
  "content:encoded": string;
};
const items: Item[] = parsed.rss.channel.item;
const main = newestFirst(readSourcePosts().filter((p) => !p.notes));
const RFC822 =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} 00:00:00 \+0900$/;

describe("CLAIM-13 / GOAL-05 rss.xml", () => {
  it("is well-formed RSS 2.0 with the self link", () => {
    assert.equal(XMLValidator.validate(xml), true);
    assert.equal(parsed.rss["@_version"], "2.0");
    assert.equal(parsed.rss.channel["atom:link"]["@_href"], `${SITE}/rss.xml`);
    assert.equal(parsed.rss.channel["atom:link"]["@_rel"], "self");
  });

  it("contains exactly all Articles in order and no Notes post", () => {
    assert.ok(main.length >= 8);
    assert.equal(items.length, main.length);
    assert.deepEqual(
      items.map((item) => item.guid["#text"]),
      main.map((p) => `${SITE}/posts/${p.slug}`),
    );
    for (const item of items) assert.equal(item.guid["@_isPermaLink"], "true");
  });

  it("uses RFC 822 +0900 dates matching each slug", () => {
    for (const [index, item] of items.entries()) {
      const pubDate = item.pubDate;
      assert.match(pubDate, RFC822);
      const slug = main[index]?.slug ?? "";
      assert.equal(new Date(pubDate).toISOString(), new Date(`${slug.slice(0, 10)}T00:00:00+09:00`).toISOString());
    }
  });

  it("carries full feed-variant HTML with plain code and absolute links", () => {
    const docker = items.find((item) => item.link.endsWith("2021-09-29-alt-docker-for-mac"));
    const content = docker?.["content:encoded"] ?? "";
    assert.ok(
      content.includes(
        '<pre><code class="language-bash">docker run --rm -it alpine ping -c5 google.com\n</code></pre>',
      ),
    );
    for (const forbidden of ["--shiki", "style=", "<button", "heading-anchor"])
      assert.equal(content.includes(forbidden), false);
    for (const match of content.matchAll(/(?:href|src)="([^"]+)"/g)) assert.match(match[1] ?? "", /^(https?:|mailto:)/);
  });
});

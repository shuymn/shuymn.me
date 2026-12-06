import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { rfc822Date } from "./dates.ts";
import { renderRss, type FeedItem } from "./rss.ts";

const items: FeedItem[] = [
  {
    title: "Fish & <Chips>",
    url: "https://shuymn.me/posts/2026-05-08-a",
    publishedOn: "2026-05-08",
    description: "desc <b>",
    contentHtml: "<p>Body with ]]> marker and <code>x</code></p>",
  },
  {
    title: "Second",
    url: "https://shuymn.me/posts/2021-01-06-b",
    publishedOn: "2021-01-06",
    description: "second",
    contentHtml: "<p>Second</p>",
  },
];

const RFC822 =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} 00:00:00 \+0900$/;

describe("CLAIM-13 RSS", () => {
  it("uses the full four-digit year and its weekday in pubDate and lastBuildDate", () => {
    const [item] = items;
    assert.ok(item);
    const xml = renderRss({ locale: "ja", items: [{ ...item, publishedOn: "0096-02-29" }] });
    const { channel } = new XMLParser({ parseTagValue: false }).parse(xml).rss;
    const expected = "Wed, 29 Feb 0096 00:00:00 +0900";
    assert.equal(channel.item.pubDate, expected);
    assert.equal(channel.lastBuildDate, expected);
  });

  it("formats pubDate as RFC 822 with +0900 at JST midnight", () => {
    assert.equal(rfc822Date("2026-05-08"), "Fri, 08 May 2026 00:00:00 +0900");
    assert.equal(rfc822Date("2021-01-06"), "Wed, 06 Jan 2021 00:00:00 +0900");
    assert.equal(rfc822Date("2020-02-29"), "Sat, 29 Feb 2020 00:00:00 +0900");
  });

  it("emits well-formed RSS 2.0 with channel fields, namespaces, and self link", () => {
    const xml = renderRss({ locale: "ja", items });
    assert.equal(XMLValidator.validate(xml), true);
    const parsed = new XMLParser({ ignoreAttributes: false, cdataPropName: "#cdata", parseTagValue: false }).parse(xml);
    const rss = parsed.rss;
    assert.equal(rss["@_version"], "2.0");
    assert.equal(rss["@_xmlns:atom"], "http://www.w3.org/2005/Atom");
    assert.equal(rss["@_xmlns:content"], "http://purl.org/rss/1.0/modules/content/");
    const channel = rss.channel;
    assert.equal(channel.title, "shuymn.me");
    assert.equal(channel.link, "https://shuymn.me/");
    assert.ok(String(channel.description).length > 0);
    assert.equal(channel.language, "ja");
    assert.equal(channel["atom:link"]["@_href"], "https://shuymn.me/rss.xml");
    assert.equal(channel["atom:link"]["@_rel"], "self");
    assert.equal(channel["atom:link"]["@_type"], "application/rss+xml");
    assert.equal(channel.lastBuildDate, "Fri, 08 May 2026 00:00:00 +0900");
  });

  it("keeps item order, escaping, permalink GUIDs, dates, and CDATA-safe content", () => {
    const xml = renderRss({ locale: "ja", items });
    const parsed = new XMLParser({ ignoreAttributes: false, parseTagValue: false, processEntities: false }).parse(xml);
    const parsedItems = parsed.rss.channel.item;
    assert.deepEqual(
      parsedItems.map((i: { guid: { "#text": string; "@_isPermaLink": string } }) => [
        i.guid["#text"],
        i.guid["@_isPermaLink"],
      ]),
      items.map((i) => [i.url, "true"]),
    );
    const [first] = parsedItems;
    assert.equal(first.title, "Fish &amp; &lt;Chips&gt;");
    assert.equal(first.link, items[0]?.url);
    assert.match(first.pubDate, RFC822);
    assert.equal(first.pubDate, "Fri, 08 May 2026 00:00:00 +0900");
    assert.equal(first["content:encoded"], items[0]?.contentHtml);
    assert.equal(first.description, "desc &lt;b&gt;");
    const decoded = new XMLParser({ processEntities: true, htmlEntities: true, parseTagValue: false }).parse(xml);
    assert.equal(decoded.rss.channel.item[0].title, "Fish & <Chips>");
  });

  it("uses the EN feed URL and language for the en locale", () => {
    const xml = renderRss({ locale: "en", items: [] });
    assert.match(
      xml,
      /<atom:link href="https:\/\/shuymn\.me\/en\/rss\.xml" rel="self" type="application\/rss\+xml"\/>/,
    );
    assert.match(xml, /<language>en<\/language>/);
    assert.match(xml, /<link>https:\/\/shuymn\.me\/en<\/link>/);
  });
});

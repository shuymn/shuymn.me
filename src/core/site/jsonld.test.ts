import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromHtml } from "hast-util-from-html";
import { selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { jsx } from "hono/jsx";
import { JsonLdScript } from "../../pages/json-ld.ts";
import { blogPostingJsonLd, homeJsonLd, serializeScriptJson } from "./jsonld.ts";

const value = {
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  headline: 'Breaking </script><script>alert("x")</script> & <!-- out',
  description: "a < b and </SCRIPT >",
};

describe("CLAIM-12 JSON-LD serialization", () => {
  it("replaces every < with \\u003C", () => {
    const serialized = serializeScriptJson(value);
    assert.equal(serialized.includes("<"), false);
    assert.equal(serialized.split("\\u003C").length - 1, 6);
    assert.deepEqual(JSON.parse(serialized), value);
  });

  it("survives the integrated Hono <head> output as exactly one parseable script", async () => {
    const head = jsx("head", {}, jsx("title", {}, "t"), JsonLdScript({ value }), jsx("meta", { name: "after" }));
    const rendered: string = await head.toString();
    const html = `<!doctype html><html>${rendered}<body></body></html>`;
    const tree = fromHtml(html);
    const scripts = selectAll('script[type="application/ld+json"]', tree);
    assert.equal(scripts.length, 1);
    assert.equal(selectAll("script", tree).length, 1);
    assert.equal(selectAll('meta[name="after"]', tree).length, 1);
    const [script] = scripts;
    assert.ok(script);
    assert.deepEqual(JSON.parse(toString(script)), value);
  });
});

it("publishes the author's name and all three public identities", () => {
  for (const locale of ["ja", "en"] as const) {
    const [person] = homeJsonLd(locale);
    assert.equal(person?.["name"], "Shu YAMANI");
    assert.deepEqual(person?.["sameAs"], [
      "https://github.com/shuymn",
      "https://den.shuymn.me/@shuymn",
      "https://x.com/shuymn",
    ]);
  }
});

function authorUrl(node: unknown): unknown {
  return typeof node === "object" && node !== null && "url" in node ? node.url : undefined;
}

it("identifies the author by the canonical Home URL in Home and BlogPosting JSON-LD", () => {
  const posting = blogPostingJsonLd({
    title: "t",
    description: "d",
    publishedOn: "2021-02-18",
    locale: "ja",
    url: "https://shuymn.me/posts/2021-02-18-two",
    imageUrl: "https://shuymn.me/og/default-00000000.png",
  });
  assert.equal(authorUrl(posting["author"]), "https://shuymn.me/");
  for (const locale of ["ja", "en"] as const) {
    const [person, website] = homeJsonLd(locale);
    assert.equal(authorUrl(person), "https://shuymn.me/");
    assert.equal(authorUrl(website?.["author"]), "https://shuymn.me/");
  }
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromHtml } from "hast-util-from-html";
import { selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { jsx } from "hono/jsx";
import { JsonLdScript } from "../../pages/json-ld.ts";
import { homeJsonLd, serializeJsonLd } from "./jsonld.ts";

const value = {
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  headline: 'Breaking </script><script>alert("x")</script> & <!-- out',
  description: "a < b and </SCRIPT >",
};

describe("CLAIM-12 JSON-LD serialization", () => {
  it("replaces every < with \\u003C", () => {
    const serialized = serializeJsonLd(value);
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

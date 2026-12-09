import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { instanceHost } from "./share-host.ts";

const label63 = "a".repeat(63);
const host253 = [label63, label63, label63, "a".repeat(58), "io"].join(".");

describe("CLAIM-41 Mastodon-family server hostname normalization", () => {
  const accepted: readonly (readonly [string, string])[] = [
    ["mastodon.social", "mastodon.social"],
    ["  mastodon.social  ", "mastodon.social"],
    ["Mastodon.Social", "mastodon.social"],
    ["MASTODON.SOCIAL", "mastodon.social"],
    ["mastodon.social.", "mastodon.social"],
    ["https://mastodon.social", "mastodon.social"],
    ["HTTPS://Mastodon.Social/@x", "mastodon.social"],
    ["http://misskey.io/@x", "misskey.io"],
    ["https://misskey.io/notes/abc?x=1#y", "misskey.io"],
    ["mastodon.social/@foo", "mastodon.social"],
    ["mastodon.social/@x?next=https://example.org", "mastodon.social"],
    ["example.org/path?x=1#y", "example.org"],
    ["mastodon.social#x", "mastodon.social"],
    ["mastodon.social?x", "mastodon.social"],
    ["@user@fosstodon.org", "fosstodon.org"],
    ["user@fosstodon.org", "fosstodon.org"],
    ["@user.name_1-x@Fosstodon.org", "fosstodon.org"],
    ["bücher.example", "xn--bcher-kva.example"],
    ["xn--bcher-kva.example", "xn--bcher-kva.example"],
    ["https://bücher.example/@a", "xn--bcher-kva.example"],
    ["https://l·l.example/@x", "xn--ll-0ea.example"],
    ["mastodon。social", "mastodon.social"],
    ["a-b.c-d.example", "a-b.c-d.example"],
    [host253, host253],
  ];
  for (const [input, expected] of accepted) {
    it(`accepts ${JSON.stringify(input.slice(0, 60))}`, () => assert.equal(instanceHost(input), expected));
  }

  const rejected: readonly string[] = [
    "",
    "   ",
    "localhost",
    "foo",
    "hachyderm io",
    "javascript:alert(1)",
    "javascript://mastodon.social/%0aalert(1)",
    "ftp://mastodon.social",
    "data:text/html,x",
    "//mastodon.social",
    "/share",
    "mastodon.social:443",
    "http://mastodon.social:80/@x",
    "https://mastodon.social:8443",
    "x.com:8443",
    "user:pw@x.com",
    "https://user:pw@x.com",
    "https://user@x.com",
    "@user@https://mastodon.social",
    "@user@mastodon.social/path",
    "a@b@mastodon.social",
    "@@mastodon.social",
    "[::1]",
    "https://[::1]/",
    "127.0.0.1",
    "https://127.0.0.1/",
    "0x7f.1",
    "a..b",
    "mastodon.social..",
    "-a.com",
    "a-.com",
    "a_b.com",
    "evil.com\\@mastodon.social",
    "mastodon%2esocial",
    "https://example.org\u0000/@alice",
    "example.org\u0007",
    "mastodon\u007f.social",
    "mastodon.social\u001f",
    `${"a".repeat(64)}.com`,
    `${host253.slice(0, -2)}abc`,
  ];
  for (const input of rejected) {
    it(`rejects ${JSON.stringify(input.slice(0, 60))}`, () => assert.equal(instanceHost(input), undefined));
  }
});

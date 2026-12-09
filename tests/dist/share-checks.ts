import assert from "node:assert/strict";
import type { Element, Root } from "hast";
import { select, selectAll } from "hast-util-select";
import { toString } from "hast-util-to-string";
import { attr } from "./helpers.ts";

const enc = encodeURIComponent;
const LABELS = {
  ja: {
    group: "この記事を共有",
    x: "X で共有",
    bluesky: "Bluesky で共有",
    fediverse: "Mastodon で共有",
    copyLink: "この記事のリンクをコピー",
  },
  en: {
    group: "Share this post",
    x: "Share on X",
    bluesky: "Share on Bluesky",
    fediverse: "Share on Mastodon",
    copyLink: "Copy link to this post",
  },
} as const;

export function elementChildren(node: Element): Element[] {
  return node.children.filter((child): child is Element => child.type === "element");
}

export function assertShareGroup(tree: Root, locale: keyof typeof LABELS, file: string): void {
  const labels = LABELS[locale];
  const canonical = attr(select('link[rel="canonical"]', tree), "href") ?? "";
  const title = toString(select("article h1", tree) ?? tree);
  assert.ok(canonical.startsWith("https://shuymn.me/"), file);
  const share = select(".article-foot-meta > .share:first-child", tree);
  assert.ok(share, file);
  assert.equal(selectAll(".share", tree).length, 1, file);
  assert.ok(select(".article-foot-meta + footer.author-box", tree), file);
  assert.equal(attr(share, "role"), "group");
  assert.equal(attr(share, "ariaLabel"), labels.group);
  assert.equal(attr(share, "ariaLabelledBy"), undefined);
  const text = `${title}\n${canonical}`;
  assert.equal(attr(share, "dataShareUrl"), canonical, file);
  assert.equal(attr(share, "dataSharePath"), `/share?text=${enc(text)}`, file);

  assert.equal(select("script, iframe, img, link, style, object, embed", share), undefined, file);
  const children = elementChildren(share);
  assert.deepEqual(
    children.map((child) => `${child.tagName}.${attr(child, "className")?.split(" ").at(-1) ?? ""}`),
    [
      "span.share-label",
      "a.share-link",
      "a.share-link",
      "button.share-fediverse",
      "button.share-copy",
      "span.share-copy-status",
      "dialog.share-dialog",
    ],
    file,
  );
  const [label, x, bluesky, fediverse, copyLink, status, dialog] = children;
  assert.equal(toString(label ?? share), "Share");
  assert.equal(attr(label, "ariaHidden"), "true");
  assert.equal(attr(label, "lang"), "en");

  assert.equal(attr(x, "href"), `https://x.com/intent/tweet?text=${enc(title)}&url=${enc(canonical)}`, file);
  assert.equal(attr(bluesky, "href"), `https://bsky.app/intent/compose?text=${enc(text)}`, file);
  for (const [link, name, tooltip] of [
    [x, labels.x, "X"],
    [bluesky, labels.bluesky, "Bluesky"],
  ] as const) {
    assert.equal(attr(link, "target"), "_blank");
    assert.equal(attr(link, "rel"), "noopener noreferrer");
    assert.equal(attr(link, "ariaLabel"), name);
    assert.equal(attr(link, "title"), tooltip);
    assert.notEqual(new URL(attr(link, "href") ?? "").origin, "https://shuymn.me");
  }
  for (const [button, name, tooltip] of [
    [fediverse, labels.fediverse, "Mastodon"],
    [copyLink, labels.copyLink, "Copy link"],
  ] as const) {
    assert.equal(attr(button, "type"), "button");
    assert.equal(button?.properties["hidden"], true);
    assert.equal(button?.properties["disabled"], undefined);
    assert.equal(attr(button, "ariaLabel"), name);
    assert.equal(attr(button, "title"), tooltip);
  }
  assert.equal(attr(fediverse, "ariaHasPopup"), "dialog");
  for (const control of [x, bluesky, fediverse, copyLink]) {
    const svg = select("svg", control ?? share);
    assert.equal(attr(svg, "ariaHidden"), "true");
    assert.equal(attr(svg, "focusable"), "false");
    assert.equal(toString(control ?? share), "");
  }

  assert.equal(attr(status, "role"), "status");
  assert.equal(toString(status ?? share), "");
  assert.equal(select("[role=status]", copyLink ?? share), undefined);

  assert.ok(dialog);
  assert.equal(dialog.properties["open"], undefined);
  assert.equal(attr(dialog, "role"), undefined);
  assert.equal(attr(dialog, "ariaModal"), undefined);
  assert.equal(attr(dialog, "closedBy"), "any");
  assert.equal(attr(dialog, "ariaLabelledBy"), "share-dialog-title");
  assert.equal(toString(select("#share-dialog-title", dialog) ?? dialog), labels.fediverse);
  const form = select("form", dialog);
  assert.equal(attr(form, "method"), "dialog");
  const input = select("input#share-host", form ?? dialog);
  assert.ok(input);
  assert.equal(input.properties["autoFocus"], true);
  assert.equal(input.properties["required"], undefined);
  assert.equal(attr(input, "placeholder"), "mastodon.social");
  assert.ok(select('label[for="share-host"]', form ?? dialog));
  assert.deepEqual(attr(input, "ariaDescribedBy")?.split(" "), ["share-host-error", "share-host-hint"]);
  const alert = select("#share-host-error", dialog);
  assert.equal(attr(alert, "role"), "alert");
  assert.equal(toString(alert ?? dialog), "");
  assert.ok(attr(alert, "dataMessage"));
  assert.ok(toString(select("#share-host-hint", dialog) ?? dialog));
  const buttons = selectAll("button", form ?? dialog);
  assert.equal(buttons.length, 2);
  assert.equal(attr(buttons[0], "type"), "button");
  assert.match(attr(buttons[0], "className") ?? "", /share-cancel/);
  const submits = buttons.filter((b) => (attr(b, "type") ?? "submit") === "submit");
  assert.equal(submits.length, 1);
  assert.equal(attr(submits[0], "value"), "share");
}

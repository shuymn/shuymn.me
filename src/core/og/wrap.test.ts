import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import { loadCorpus } from "../markdown/test-corpus.ts";
import { parseFont } from "./font.ts";
import { ogAssets } from "./test-assets.ts";
import { layoutTitle, OgLayoutError, segmentTitle, TITLE_BOX_WIDTH } from "./wrap.ts";

const face = parseFont(ogAssets.fonts.title);

async function renderedWidth(line: string, fontSize: number): Promise<number> {
  const svg = await satori(
    {
      type: "div",
      props: {
        style: {
          display: "flex",
          whiteSpace: "nowrap",
          fontSize,
          fontFamily: "Noto Sans JP",
          fontWeight: 700,
          color: "#000",
        },
        children: line,
      },
    },
    {
      width: 2400,
      height: 200,
      fonts: [{ name: "Noto Sans JP", data: Buffer.from(ogAssets.fonts.title), weight: 700, style: "normal" }],
    },
  );
  const box = new Resvg(svg, { font: { loadSystemFonts: false } }).getBBox();
  return box ? box.x + box.width : 0;
}

describe("CLAIM-23 title wrapping", () => {
  it("splits Japanese at BudouX phrases and English at spaces", () => {
    assert.deepEqual(segmentTitle("Docker for Macの代替を試した結果"), [
      "Docker",
      " ",
      "for",
      " ",
      "Macの",
      "代替を",
      "試した",
      "結果",
    ]);
    assert.deepEqual(
      segmentTitle("自律AIペルソナに足りなかった「初期ベクトル」の話").join(""),
      "自律AIペルソナに足りなかった「初期ベクトル」の話",
    );
    assert.ok(segmentTitle("自律AIペルソナに足りなかった「初期ベクトル」の話").length > 3);
  });

  it("keeps a short title at 72px on one line", () => {
    const layout = layoutTitle("リニューアルした", face);
    assert.equal(layout.fontSize, 72);
    assert.deepEqual(layout.lines, ["リニューアルした"]);
  });

  it("breaks only at phrase or space boundaries and never splits a word", () => {
    const title = "Building a tiny static blog generator with Vite and hono jsx for fun and learning purposes";
    const layout = layoutTitle(title, face);
    const words = new Set(title.split(" "));
    for (const line of layout.lines) for (const word of line.split(" ")) assert.ok(words.has(word), word);
    assert.equal(layout.lines.join(" "), title);
  });

  it("steps down through 64, 56, 48, and 40px", () => {
    const long =
      "日本語のタイトルがとても長くなってしまった場合に文字の大きさを一段階だけ小さくして三行以内に収めるための確認用の文章です";
    const cases = [
      { title: long.slice(0, 40), fontSize: 64 },
      { title: long.slice(0, 44), fontSize: 56 },
      { title: long, fontSize: 48 },
      { title: `${long}をさらに`, fontSize: 40 },
    ];
    for (const { title, fontSize } of cases) {
      const layout = layoutTitle(title, face);
      assert.equal(layout.fontSize, fontSize, title);
      assert.ok(layout.lines.length <= 3);
      for (const width of layout.widths) assert.ok(width <= TITLE_BOX_WIDTH);
    }
  });

  it("fails when the title exceeds three lines at 40px", () => {
    assert.throws(() => layoutTitle("とても長い文章です。".repeat(20), face), OgLayoutError);
  });

  it("fails on a single overwide unbreakable token", () => {
    assert.throws(
      () => layoutTitle(`Short ${"W".repeat(60)}`, face),
      (error: unknown) => {
        assert.ok(error instanceof OgLayoutError);
        assert.match(error.message, /WWWW/);
        return true;
      },
    );
  });

  it("fits every corpus title within the measured and rendered 1,032px budget", async () => {
    for (const post of await loadCorpus()) {
      const layout = layoutTitle(post.title, face);
      assert.ok(layout.lines.length <= 3, post.slug);
      for (const [index, line] of layout.lines.entries()) {
        assert.ok((layout.widths[index] ?? Infinity) <= TITLE_BOX_WIDTH, `${post.slug}: ${line}`);
        const rendered = await renderedWidth(line, layout.fontSize);
        assert.ok(rendered <= TITLE_BOX_WIDTH, `${post.slug}: rendered ${rendered}px`);
        assert.ok(
          Math.abs(rendered - (layout.widths[index] ?? 0)) < layout.fontSize,
          `${post.slug}: measured vs rendered`,
        );
      }
    }
  });
});

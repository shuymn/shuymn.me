import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { inflateSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";
import { colors, ogBottomLine, og } from "../../design/tokens.ts";
import { renderOgCard, type OgCard } from "./card.ts";
import { ogAssets } from "./test-assets.ts";

function decodePng(png: Uint8Array) {
  const bytes = Buffer.from(png);
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let offset = 8;
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  let sawEnd = false;
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
    }
    if (type === "IDAT") idat.push(data);
    if (type === "IEND") sawEnd = true;
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  return { width, height, rawLength: raw.length, sawEnd };
}

function pixels(png: Uint8Array) {
  const image = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${og.width}" height="${og.height}"><image href="data:image/png;base64,${Buffer.from(png).toString("base64")}" width="${og.width}" height="${og.height}"/></svg>`,
  ).render();
  return (x: number, y: number) => {
    const offset = (y * image.width + x) * 4;
    return `#${Buffer.from(image.pixels.subarray(offset, offset + 3))
      .toString("hex")
      .toUpperCase()}`;
  };
}

const card: OgCard = {
  kind: "post",
  locale: "ja",
  slug: "2026-05-08-autonomy-needs-drive",
  title: "自律AIペルソナに足りなかった「初期ベクトル」の話",
  date: "2026.05.08",
  sourcePath: "posts/2026-05-08-autonomy-needs-drive.md",
};

describe("CLAIM-24 OGP rendering", () => {
  it("renders identical decodable 1200x630 PNG bytes for the same card", async () => {
    const first = await renderOgCard(card, ogAssets);
    const second = await renderOgCard({ ...card }, ogAssets);
    assert.deepEqual(Buffer.from(first.png), Buffer.from(second.png));
    const png = decodePng(first.png);
    assert.equal(png.width, 1200);
    assert.equal(png.height, 630);
    assert.ok(png.sawEnd);
    assert.ok(png.rawLength >= 630 * (1200 * 3 + 1));
  });

  it("starts the bottom glitch line 6px above the edge under a 1px inside frame stroke", async () => {
    const at = pixels((await renderOgCard(card, ogAssets)).png);
    assert.equal(at(10, og.height - og.bottomLineHeight - 1), colors["bg-page"].dark);
    for (let y = og.height - og.bottomLineHeight; y < og.height - 1; y++)
      assert.equal(at(10, y), ogBottomLine[0].color, `row ${y}`);
    assert.equal(at(10, og.height - 1), colors["border-subtle"].dark);
    assert.equal(at(0, 300), colors["border-subtle"].dark);
    assert.equal(at(og.width - 1, 300), colors["border-subtle"].dark);
  });

  it("names the file after the first 8 hex digits of the PNG SHA-256", async () => {
    const result = await renderOgCard(card, ogAssets);
    const hash8 = createHash("sha256").update(result.png).digest("hex").slice(0, 8);
    assert.equal(result.hash8, hash8);
    assert.equal(result.path, `/og/ja/2026-05-08-autonomy-needs-drive-${hash8}.png`);
    const fallback = await renderOgCard({ kind: "default", title: "shuymn.me" }, ogAssets);
    assert.match(fallback.path, /^\/og\/default-[0-9a-f]{8}\.png$/);
    assert.equal(
      fallback.path,
      `/og/default-${createHash("sha256").update(fallback.png).digest("hex").slice(0, 8)}.png`,
    );
  });

  it("changes the bytes when the title or date changes", async () => {
    const base = await renderOgCard(card, ogAssets);
    const retitled = await renderOgCard({ ...card, title: "なぜAITuberに興味を持っているのか" }, ogAssets);
    const redated = await renderOgCard({ ...card, date: "2026.05.09" }, ogAssets);
    assert.notDeepEqual(Buffer.from(base.png), Buffer.from(retitled.png));
    assert.notDeepEqual(Buffer.from(base.png), Buffer.from(redated.png));
    assert.notEqual(base.hash8, redated.hash8);
  });
});

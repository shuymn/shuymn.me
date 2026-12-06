import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { inflateSync } from "node:zlib";
import { colors, ogBottomLine, og } from "../../design/tokens.ts";
import { renderOgCard, type OgCard } from "./card.ts";
import { ogAssets } from "./test-assets.ts";

function decodePng(png: Uint8Array) {
  const bytes = Buffer.from(png);
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  let sawEnd = false;
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.equal(data[8], 8, "bit depth");
      assert.equal(data[12], 0, "interlace");
      channels = data[9] === 6 ? 4 : data[9] === 2 ? 3 : 0;
      assert.ok(channels > 0, `color type ${data[9]}`);
    }
    if (type === "IDAT") idat.push(data);
    if (type === "IEND") sawEnd = true;
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  return { width, height, raw, rawLength: raw.length, sawEnd, channels };
}

function pixels(png: Uint8Array) {
  const { width, height, raw, channels } = decodePng(png);
  const stride = width * channels;
  assert.equal(raw.length, height * (stride + 1));
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    assert.ok(filter <= 4, `filter ${filter}`);
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x] ?? 0;
      const a = x >= channels ? (out[y * stride + x - channels] ?? 0) : 0;
      const b = y > 0 ? (out[(y - 1) * stride + x] ?? 0) : 0;
      const c = x >= channels && y > 0 ? (out[(y - 1) * stride + x - channels] ?? 0) : 0;
      const p = a + b - c;
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c;
      const predictor = [0, a, b, Math.floor((a + b) / 2), paeth][filter] ?? 0;
      out[y * stride + x] = (value + predictor) & 0xff;
    }
  }
  return (x: number, y: number) =>
    `#${[...out.subarray(y * stride + x * channels, y * stride + x * channels + 3)].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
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

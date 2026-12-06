import assert from "node:assert/strict";
import { crc32 } from "node:zlib";

export type Size = { readonly width: number; readonly height: number };

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function validPngSize(bytes: Buffer, label: string): Size {
  assert.ok(bytes.subarray(0, 8).equals(PNG_SIGNATURE), `${label}: PNG signature`);
  let offset = 8;
  let size: Size | undefined;
  let ended = false;
  while (!ended) {
    assert.ok(offset + 12 <= bytes.length, `${label}: truncated chunk header at ${offset}`);
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    const end = offset + 8 + length;
    assert.ok(end + 4 <= bytes.length, `${label}: truncated ${type} chunk`);
    assert.equal(bytes.readUInt32BE(end), crc32(bytes.subarray(offset + 4, end)), `${label}: ${type} CRC`);
    if (offset === 8) {
      assert.equal(type, "IHDR", `${label}: first chunk`);
      size = { width: bytes.readUInt32BE(offset + 8), height: bytes.readUInt32BE(offset + 12) };
    }
    ended = type === "IEND";
    offset = end + 4;
  }
  assert.equal(offset, bytes.length, `${label}: bytes after IEND`);
  assert.ok(size, label);
  return size;
}

function validBmpSize(bytes: Buffer, label: string): Size {
  assert.ok(bytes.length >= 40 && bytes.readUInt32LE(0) === 40, `${label}: BITMAPINFOHEADER`);
  return { width: bytes.readInt32LE(4), height: bytes.readInt32LE(8) / 2 };
}

export function validIcoSizes(bytes: Buffer, label: string): Size[] {
  assert.ok(bytes.length >= 6, `${label}: ICO header`);
  assert.deepEqual([bytes.readUInt16LE(0), bytes.readUInt16LE(2)], [0, 1], `${label}: ICO header`);
  const count = bytes.readUInt16LE(4);
  assert.ok(6 + count * 16 <= bytes.length, `${label}: ICO directory`);
  return Array.from({ length: count }, (_, i) => {
    const entry = 6 + i * 16;
    const declared = { width: bytes.readUInt8(entry) || 256, height: bytes.readUInt8(entry + 1) || 256 };
    const size = bytes.readUInt32LE(entry + 8);
    const offset = bytes.readUInt32LE(entry + 12);
    assert.ok(offset >= 6 + count * 16 && offset + size <= bytes.length, `${label}: entry ${i} payload`);
    const payload = bytes.subarray(offset, offset + size);
    const actual = payload.subarray(0, 8).equals(PNG_SIGNATURE)
      ? validPngSize(payload, `${label} entry ${i}`)
      : validBmpSize(payload, `${label} entry ${i}`);
    assert.deepEqual(actual, declared, `${label}: entry ${i} size`);
    return declared;
  });
}

export function validWebpSize(bytes: Buffer, label: string): Size {
  assert.ok(bytes.length >= 30, `${label}: too short`);
  assert.equal(bytes.toString("latin1", 0, 4), "RIFF", label);
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8, `${label}: RIFF size`);
  assert.equal(bytes.toString("latin1", 8, 12), "WEBP", label);
  const chunk = bytes.toString("latin1", 12, 16);
  const chunkSize = bytes.readUInt32LE(16);
  assert.ok(20 + chunkSize <= bytes.length, `${label}: truncated ${chunk} chunk`);
  if (chunk === "VP8 ") {
    assert.deepEqual([...bytes.subarray(23, 26)], [0x9d, 0x01, 0x2a], `${label}: VP8 start code`);
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === "VP8L") {
    assert.equal(bytes.readUInt8(20), 0x2f, `${label}: VP8L signature`);
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  assert.equal(chunk, "VP8X", `${label}: unknown chunk ${chunk}`);
  return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
}

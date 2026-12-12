import { expect, test } from "bun:test";
import { maybeDecompress, primeGraphDecompressor } from "./graph-compression";

test("passes a raw development payload through unchanged", async () => {
  const raw = new Uint8Array([0x28, 0xb5, 0x2f]);
  expect(await maybeDecompress(raw)).toBe(raw);
});

test("prewarming shares a decoder without changing production bytes", async () => {
  const payload = new TextEncoder().encode("六度统计全量测试 ".repeat(512));
  const compressed = await Bun.zstdCompress(payload);
  primeGraphDecompressor();
  primeGraphDecompressor();
  const [first, second] = await Promise.all([
    maybeDecompress(compressed),
    maybeDecompress(compressed),
  ]);
  expect(first).toEqual(payload);
  expect(second).toEqual(payload);
});

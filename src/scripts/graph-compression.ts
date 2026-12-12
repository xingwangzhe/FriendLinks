import type { decompress as ZstdDecompressFn } from "@bokuweb/zstd-wasm";

/** zstd magic bytes: 0x28 0xB5 0x2F 0xFD */
function isZstd(buf: Uint8Array): boolean {
  return buf.length >= 4 && buf[0] === 0x28 && buf[1] === 0xb5 && buf[2] === 0x2f && buf[3] === 0xfd;
}

let _zstdInit: Promise<typeof ZstdDecompressFn> | null = null;
async function ensureZstd(): Promise<typeof ZstdDecompressFn> {
  if (!_zstdInit) {
    _zstdInit = (async () => {
      const mod = await import("@bokuweb/zstd-wasm");
      await mod.init();
      return mod.decompress;
    })().catch((error) => {
      _zstdInit = null;
      throw error;
    });
  }
  return _zstdInit;
}

export async function maybeDecompress(buf: Uint8Array): Promise<Uint8Array> {
  if (isZstd(buf)) {
    const decompress = await ensureZstd();
    return decompress(buf);
  }
  return buf;
}

/** Production assets use zstd; overlap its startup with graph data and Three.js. */
export function primeGraphDecompressor() {
  void ensureZstd().catch(() => {}); // decode retries and reports a real load error
}

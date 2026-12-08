import jpeg from "jpeg-js";

/**
 * Hardening B13 (scoped): shrink a JPEG data URL so its longest side is
 * at most `maxDim` px before it is stored in state, uploaded, or written
 * into the offline queue.
 *
 * Receipt/odometer photos arrive from expo-image-picker (which already
 * bakes EXIF orientation into the returned file), at up to ~12 MP. Kept
 * as data URLs they cost ~48 MB of decoded bitmap every time a 42–64 px
 * thumbnail renders, and the same bytes were uploaded and duplicated
 * into SQLite. A 1600 px ceiling keeps receipt text and odometer digits
 * legible while cutting the decode to ~7.7 MB and the payload several
 * times over. Any failure (non-JPEG, corrupt bytes) returns the input
 * unchanged — a photo must never be lost to a resize error.
 */
const DEFAULT_MAX_DIM = 1600;

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function downscaleJpegDataUrl(dataUrl: string, maxDim = DEFAULT_MAX_DIM): string {
  const match = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl);
  if (!match) return dataUrl;
  try {
    const decoded = jpeg.decode(base64ToBytes(match[1]), {
      useTArray: true,
      formatAsRGBA: true,
    });
    const { width, height, data } = decoded;
    if (!width || !height || Math.max(width, height) <= maxDim) return dataUrl;
    const scale = maxDim / Math.max(width, height);
    const outW = Math.max(1, Math.round(width * scale));
    const outH = Math.max(1, Math.round(height * scale));
    const out = new Uint8Array(outW * outH * 4);
    for (let y = 0; y < outH; y++) {
      const srcY = Math.min(height - 1, Math.floor(y / scale));
      for (let x = 0; x < outW; x++) {
        const srcX = Math.min(width - 1, Math.floor(x / scale));
        const s = (srcY * width + srcX) * 4;
        const d = (y * outW + x) * 4;
        out[d] = data[s];
        out[d + 1] = data[s + 1];
        out[d + 2] = data[s + 2];
        out[d + 3] = 255;
      }
    }
    const encoded = jpeg.encode(
      { data: out, width: outW, height: outH } as Parameters<typeof jpeg.encode>[0],
      70
    );
    return `data:image/jpeg;base64,${bytesToBase64(new Uint8Array(encoded.data))}`;
  } catch {
    return dataUrl;
  }
}

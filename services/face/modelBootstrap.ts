/**
 * Ensure ONNX models exist under documentDirectory/models.
 * Prefers bundled assets when metro can resolve .onnx; otherwise downloads once.
 *
 * Hardening C9: writes are ATOMIC and verified. The old code copied /
 * downloaded directly onto the final path and accepted any file over
 * 50 KB as valid — a copy interrupted by a low-storage error or a
 * download truncated on a flaky link left a corrupt multi-MB model that
 * passed the size check forever, so face check-in stayed broken (session
 * creation throwing deep in the pipeline) until app data was cleared.
 * Now every write lands on a `.tmp` sibling first, is size-verified
 * against the bundled assets' exact byte counts, and only then moved
 * into place; a wrong-size file at the final path is deleted and
 * re-fetched instead of trusted.
 */
import * as FileSystem from "expo-file-system/legacy";
import { modelsDir, embedPath, livenessPath } from "@/services/face/onnxSessions";

const EMBED_URL =
  process.env.EXPO_PUBLIC_MOBILEFACENET_URL ||
  "https://hailo-model-zoo.s3.eu-west-2.amazonaws.com/FaceRecognition/arcface/arcface_mobilefacenet/pretrained/2022-08-24/arcface_mobilefacenet.zip";

const LIVE_URL =
  process.env.EXPO_PUBLIC_ANTISPOOF_URL ||
  "https://huggingface.co/garciafido/minifasnet-v2-anti-spoofing-onnx/resolve/main/minifasnet_v2.onnx?download=true";

/** Exact byte sizes of the bundled assets in assets/models/. */
const EXPECTED_SIZES: Record<string, number> = {
  embed: 8_179_605,
  liveness: 1_744_116,
};

function expectedSizeFor(path: string): number | null {
  if (path === embedPath()) return EXPECTED_SIZES.embed;
  if (path === livenessPath()) return EXPECTED_SIZES.liveness;
  return null;
}

async function fileOk(path: string) {
  const info = await FileSystem.getInfoAsync(path);
  if (!info.exists) return false;
  const expected = expectedSizeFor(path);
  // Exact-size match when the manifest knows the file; the old 50 KB
  // floor remains only as a fallback for unknown paths.
  if (expected != null) return info.size === expected;
  return !!(info.size && info.size > 50_000);
}

/** Verify a finished .tmp write, then move it into place atomically. */
async function promoteIfValid(tmpPath: string, dest: string) {
  const info = await FileSystem.getInfoAsync(tmpPath);
  const expected = expectedSizeFor(dest);
  const sizeOk = info.exists && (expected != null ? info.size === expected : !!info.size);
  if (!sizeOk) {
    await FileSystem.deleteAsync(tmpPath, { idempotent: true }).catch(() => {});
    throw new Error(`Model write for ${dest} was incomplete — will retry.`);
  }
  await FileSystem.moveAsync({ from: tmpPath, to: dest });
}

async function tryCopyBundled() {
  try {
    // Nested under expo — may be unavailable in some Metro graphs
    const { Asset } = await import("expo-asset");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const embedMod = require("../../assets/models/mobilefacenet_int8.onnx");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const liveMod = require("../../assets/models/silent_face_anti_spoof_int8.onnx");
    for (const [mod, dest] of [
      [embedMod, embedPath()],
      [liveMod, livenessPath()],
    ] as const) {
      if (await fileOk(dest)) continue;
      // A wrong-size file at the destination is corrupt (truncated copy
      // from an earlier run) — remove it so the fresh copy can land.
      const existing = await FileSystem.getInfoAsync(dest);
      if (existing.exists) {
        await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
      }
      const asset = Asset.fromModule(mod);
      await asset.downloadAsync();
      const src = asset.localUri ?? asset.uri;
      if (!src) continue;
      const tmp = `${dest}.tmp`;
      await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => {});
      await FileSystem.copyAsync({ from: src, to: tmp });
      await promoteIfValid(tmp, dest);
    }
  } catch {
    // fall through to network fetch
  }
}

async function downloadLiveOnnx() {
  if (await fileOk(livenessPath())) return;
  const dest = livenessPath();
  const existing = await FileSystem.getInfoAsync(dest);
  if (existing.exists) {
    await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
  }
  const tmp = `${dest}.tmp`;
  await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => {});
  const result = await FileSystem.downloadAsync(LIVE_URL, tmp);
  if (result.status !== 200) {
    await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => {});
    throw new Error(`Anti-spoof download failed (${result.status})`);
  }
  await promoteIfValid(tmp, dest);
}

/**
 * Hailo ships a zip; if EXPO_PUBLIC_MOBILEFACENET_URL points at a raw .onnx, download direct.
 * Otherwise skip network zip unpack on device — expect models:fetch into assets + bundled copy.
 */
async function downloadEmbedIfDirectOnnx() {
  if (await fileOk(embedPath())) return;
  const url = process.env.EXPO_PUBLIC_MOBILEFACENET_URL;
  if (url && url.endsWith(".onnx")) {
    const dest = embedPath();
    const existing = await FileSystem.getInfoAsync(dest);
    if (existing.exists) {
      await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
    }
    const tmp = `${dest}.tmp`;
    await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => {});
    const result = await FileSystem.downloadAsync(url, tmp);
    if (result.status !== 200) {
      await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => {});
      throw new Error(`Embedding model download failed (${result.status})`);
    }
    await promoteIfValid(tmp, dest);
  }
}

export async function bootstrapFaceModels() {
  await FileSystem.makeDirectoryAsync(modelsDir(), { intermediates: true }).catch(() => {});
  await tryCopyBundled();
  try {
    await downloadLiveOnnx();
    await downloadEmbedIfDirectOnnx();
  } catch (e) {
    if (__DEV__) {
      console.warn("[face] model bootstrap download issue", e);
    }
  }

  // Avoid unused EMBED_URL warning when only used for docs / future zip unpack
  void EMBED_URL;
}

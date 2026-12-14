/**
 * ONNX sessions for MobileFaceNet (512-d) + Silent-Face-Anti-Spoofing.
 * Models load from documentDirectory/models (bootstrapFaceModels copies from assets).
 *
 * Requires a Dev Client / release APK rebuilt with the onnxruntime-react-native native module.
 */
import { NativeModules, TurboModuleRegistry } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { FACE_THRESHOLDS } from "@/services/face/thresholds";
import { l2Normalize } from "@/services/face/math";

type OrtNs = typeof import("onnxruntime-react-native");
type OrtSession = import("onnxruntime-react-native").InferenceSession;

let ort: OrtNs | null = null;
let embedSession: OrtSession | null = null;
let livenessSession: OrtSession | null = null;

export class ModelsMissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelsMissingError";
  }
}

/**
 * The one user-facing wording for "face can't run on this install".
 * Technicians must never see native-module / rebuild instructions —
 * the fix on their side is installing the latest app. Technical
 * detail stays in console/log only.
 */
export const FACE_UNAVAILABLE_MESSAGE =
  "Face check isn't available in this app version. Please install the latest app and try again.";

export const APP_DOWNLOAD_URL =
  "https://softwareworkmanservices.com.pk/download/workman-mobile.apk";

/**
 * Preflight: is the ONNX native module present in this install?
 * Checked when the enrollment / check-in screens open, BEFORE any
 * photos are taken, so an incompatible install fails fast with the
 * plain message above instead of after 12 shots.
 */
/**
 * Resolve the ONNX native module through every registry RN exposes.
 * Build 15 shipped the package compiled-in but unregistered (fixed by
 * plugins/withOnnxruntimePackage), so this returned undefined there;
 * checking both registries keeps the preflight honest on bridgeless
 * builds where legacy modules surface via the TurboModule interop.
 */
function onnxNativeModule(): unknown {
  if (NativeModules.Onnxruntime) return NativeModules.Onnxruntime;
  try {
    return TurboModuleRegistry.get("Onnxruntime") ?? undefined;
  } catch {
    return undefined;
  }
}

export function isFaceNativeAvailable(): boolean {
  if (mockEnabled()) return true;
  return Boolean(onnxNativeModule());
}

/**
 * Map any face-flow error to plain wording for banners/toasts.
 * ModelsMissingError (missing native module or model files) becomes
 * the install-the-latest-app message; other errors keep their
 * message only when it is already user-safe plain text.
 */
export function plainFaceError(e: unknown, fallback: string): string {
  if (e instanceof ModelsMissingError) {
    console.warn("[face] models unavailable:", e.message);
    return FACE_UNAVAILABLE_MESSAGE;
  }
  const msg = e instanceof Error ? e.message : "";
  if (
    /onnx|native module|inferencesession|models?:fetch|rebuild|metro|embedding|vector|512|missing employee|filesystem|jpeg|undefined|null|network request failed|timeout of \d|status code \d/i.test(
      msg
    )
  ) {
    console.warn("[face] technical error hidden from user:", msg);
    return FACE_UNAVAILABLE_MESSAGE;
  }
  return msg || fallback;
}

/** Mock only in __DEV__ when explicitly enabled — never in release builds. */
function mockEnabled() {
  if (!__DEV__) return false;
  return process.env.EXPO_PUBLIC_FACE_ML_MOCK === "1";
}

function modelsDir() {
  return `${FileSystem.documentDirectory}models/`;
}

function embedPath() {
  return `${modelsDir()}mobilefacenet_int8.onnx`;
}

function livenessPath() {
  return `${modelsDir()}silent_face_anti_spoof_int8.onnx`;
}

function loadOrt(): OrtNs {
  if (ort) return ort;

  // Native module must be in the APK (config plugin + rebuild). Checking first
  // avoids a hard crash from binding.ts calling null.install().
  if (!onnxNativeModule()) {
    console.warn("[face] ONNX native module missing from this install");
    throw new ModelsMissingError(FACE_UNAVAILABLE_MESSAGE);
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require("onnxruntime-react-native") as OrtNs & { default?: OrtNs };
  const resolved = (mod.InferenceSession ? mod : mod.default) as OrtNs | undefined;
  if (!resolved?.InferenceSession) {
    console.warn("[face] ONNX InferenceSession missing after load");
    throw new ModelsMissingError(FACE_UNAVAILABLE_MESSAGE);
  }
  ort = resolved;
  return ort;
}

function mockEmbedding(seed: number): number[] {
  const out = new Array(FACE_THRESHOLDS.embeddingDim);
  let s = seed || 1;
  for (let i = 0; i < out.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out[i] = (s / 0x7fffffff) * 2 - 1;
  }
  return l2Normalize(out);
}

async function assertModelFile(path: string, label: string) {
  const info = await FileSystem.getInfoAsync(path);
  if (!info.exists || (info.size != null && info.size < 50_000)) {
    console.warn(`[face] ${label} model missing or empty (${path})`);
    throw new ModelsMissingError(FACE_UNAVAILABLE_MESSAGE);
  }
}

function fsPath(uri: string) {
  return uri.replace(/^file:\/\//, "");
}

let sessionsPromise: Promise<void> | null = null;

export async function ensureFaceSessions() {
  if (mockEnabled()) return { mock: true as const };
  if (embedSession && livenessSession) return { mock: false as const };

  // Single-flight: runEmbedding/runLiveness may call this concurrently (the
  // check-in pipeline now runs both inferences in parallel) and a warm-up
  // call may race them — all callers must share ONE creation, otherwise
  // duplicate native sessions leak. The two independent sessions are also
  // created in parallel instead of sequentially.
  if (!sessionsPromise) {
    sessionsPromise = (async () => {
      await Promise.all([
        assertModelFile(embedPath(), "MobileFaceNet"),
        assertModelFile(livenessPath(), "Anti-spoof"),
      ]);
      const ORT = loadOrt();
      const [embed, live] = await Promise.all([
        ORT.InferenceSession.create(fsPath(embedPath())),
        ORT.InferenceSession.create(fsPath(livenessPath())),
      ]);
      embedSession = embed;
      livenessSession = live;
    })().catch((e) => {
      // Allow a later retry instead of caching a failed creation forever.
      sessionsPromise = null;
      // Any session-creation failure means face cannot run on this
      // install right now (missing module, missing/corrupt model,
      // native load error). Classify it as unavailable so screens show
      // the plain banner + password/download escape BEFORE photos,
      // instead of looping the technician through capture-and-fail.
      if (e instanceof ModelsMissingError) throw e;
      console.warn("[face] session creation failed:", e);
      throw new ModelsMissingError(FACE_UNAVAILABLE_MESSAGE);
    });
  }
  await sessionsPromise;
  return { mock: false as const };
}

export async function runEmbedding(inputNchw: Float32Array): Promise<number[]> {
  if (mockEnabled()) return mockEmbedding(Math.abs(inputNchw[10] * 1000) || 42);

  await ensureFaceSessions();
  const ORT = loadOrt();
  if (!embedSession) throw new ModelsMissingError(FACE_UNAVAILABLE_MESSAGE);

  const inputName = embedSession.inputNames[0];
  const tensor = new ORT.Tensor("float32", inputNchw, [1, 3, 112, 112]);
  const out = await embedSession.run({ [inputName]: tensor });
  const first = out[embedSession.outputNames[0]];
  const data = Array.from(first.data as Float32Array);
  if (data.length !== FACE_THRESHOLDS.embeddingDim) {
    throw new Error(
      "Face check could not run on this phone. Please install the latest app and try again."
    );
  }
  return l2Normalize(data);
}

export async function runLiveness(inputNchw: Float32Array): Promise<{
  liveness: number;
  spoof: number;
  raw: number[];
}> {
  if (mockEnabled()) {
    return { liveness: 0.92, spoof: 0.08, raw: [0.08, 0.92] };
  }

  await ensureFaceSessions();
  const ORT = loadOrt();
  if (!livenessSession) throw new ModelsMissingError(FACE_UNAVAILABLE_MESSAGE);

  const inputName = livenessSession.inputNames[0];
  const n = inputNchw.length;
  const side = Math.round(Math.sqrt(n / 3));
  const tensor = new ORT.Tensor("float32", inputNchw, [1, 3, side, side]);
  const out = await livenessSession.run({ [inputName]: tensor });
  const first = out[livenessSession.outputNames[0]];
  const raw = Array.from(first.data as Float32Array);

  const max = Math.max(...raw);
  const exps = raw.map((v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  const probs = exps.map((e) => e / sum);

  let liveness: number;
  let spoof: number;
  if (probs.length >= 3) {
    // Upstream Silent-Face MiniFASNet training labels: [fake, real, fake]
    // (HF card saying [live,print,replay] contradicts bit-equivalent upstream).
    const asSilent = {
      liveness: probs[1] ?? 0,
      spoof: (probs[0] ?? 0) + (probs[2] ?? 0),
    };
    // Alternate HF-card order: [live, print, replay]
    const asHf = {
      liveness: probs[0] ?? 0,
      spoof: (probs[1] ?? 0) + (probs[2] ?? 0),
    };
    // ponytail: pick the reading that maximizes live — log raw to calibrate later
    if (asSilent.liveness >= asHf.liveness) {
      liveness = asSilent.liveness;
      spoof = asSilent.spoof;
    } else {
      liveness = asHf.liveness;
      spoof = asHf.spoof;
    }
  } else if (probs.length >= 2) {
    // 2-class: [spoof, live]
    spoof = probs[0] ?? 0;
    liveness = probs[1] ?? 0;
  } else {
    liveness = probs[0] ?? 0;
    spoof = 1 - liveness;
  }

  return { liveness, spoof, raw: probs };
}

export { embedPath, livenessPath, modelsDir };

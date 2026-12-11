import {
  alignFaceToNchw,
  cropLivenessNchw,
  loadJpegRgb,
  type FaceBox,
  type RgbImage,
} from "@/services/face/imagePrep";
import {
  runEmbedding,
  runLiveness,
  ensureFaceSessions,
  ModelsMissingError,
  plainFaceError,
} from "@/services/face/onnxSessions";
import {
  FACE_THRESHOLDS,
  logFaceScores,
  matchScoreForErp,
} from "@/services/face/thresholds";
import { cosineSimilarity } from "@/services/face/math";
import { assessCropBrightness } from "@/services/face/quality";
import { resolvePhotoFace } from "@/services/face/photoFace";

export type DetectedFace = {
  box: FaceBox;
  eyes?: { left: { x: number; y: number }; right: { x: number; y: number } };
  landmarks?: {
    leftEyeOpenProb?: number;
    rightEyeOpenProb?: number;
    yaw?: number;
    pitch?: number;
  };
};

export type CheckInFaceResult =
  | {
      ok: true;
      faceMatchScore: number;
      livenessScore: number;
      embedding: number[];
    }
  | {
      ok: false;
      reason: "no_face" | "spoof" | "low_match" | "quality" | "models" | "error";
      message: string;
      faceMatchScore?: number;
      livenessScore?: number;
    };

/**
 * Enrollment shot quality failure (brightness, inconsistency, egregious
 * spoof): the fix is re-shooting, not retrying the save. The enrollment
 * screen uses this type to choose Retake vs Retry-save.
 */
export class FaceQualityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FaceQualityError";
  }
}

export const LIVE_FACE_RETRY_MESSAGE =
  "Face check couldn't confirm a live face — try again in even light.";

type PreparedShot = {
  img: RgbImage;
  face: DetectedFace;
  source: string;
};

/** One JPEG decode + one face resolve — used for quality, liveness, and embed. */
async function prepareShot(
  photoUri: string,
  previewFace: DetectedFace
): Promise<PreparedShot> {
  const img = await loadJpegRgb(photoUri);
  const { face, source } = await resolvePhotoFace(photoUri, previewFace, img);
  return { img, face, source };
}

export async function warmFaceModels() {
  // Hardening B1: model files are copied/downloaded HERE — at the moment
  // face is actually about to be used — instead of on every cold start in
  // the root layout. bootstrapFaceModels is idempotent and cheap when the
  // files already exist (two size checks); ensureFaceSessions throws
  // ModelsMissingError if they don't, so the bootstrap must run first.
  const { bootstrapFaceModels } = await import("@/services/face/modelBootstrap");
  await bootstrapFaceModels();
  return ensureFaceSessions();
}

async function embedPrepared(shot: PreparedShot): Promise<number[]> {
  return runEmbedding(alignFaceToNchw(shot.img, shot.face.box, shot.face.eyes, 112));
}

async function livenessPrepared(shot: PreparedShot) {
  // Device-calibrated: BGR float 0–255
  const scored = await runLiveness(
    cropLivenessNchw(shot.img, shot.face.box, 80, 2.7, true, false)
  );
  return {
    liveness: scored.liveness,
    spoof: scored.spoof,
    raw: scored.raw,
    source: `${shot.source}/bgr/raw`,
  };
}

export async function embedFromPhoto(
  photoUri: string,
  face: DetectedFace
): Promise<number[]> {
  return embedPrepared(await prepareShot(photoUri, face));
}

export async function livenessFromPhoto(
  photoUri: string,
  face: DetectedFace
): Promise<{ liveness: number; spoof: number; raw: number[]; source: string }> {
  return livenessPrepared(await prepareShot(photoUri, face));
}

export async function evaluateCheckInFace(opts: {
  photoUri: string;
  face: DetectedFace | null;
  enrolledEmbedding: number[];
  /** Blink/head challenge already passed in camera UI. */
  challengeOk?: boolean;
}): Promise<CheckInFaceResult> {
  try {
    if (!opts.face) {
      logFaceScores({ outcome: "no_face" });
      return { ok: false, reason: "no_face", message: "No face detected. Center your face and retry." };
    }

    const shot = await prepareShot(opts.photoUri, opts.face);
    const q = assessCropBrightness(shot.img, shot.face);
    if (!q.ok) {
      logFaceScores({ outcome: `quality_${q.reason}` });
      return { ok: false, reason: "quality", message: q.message };
    }

    // Liveness and embedding are independent inferences on the same prepared
    // shot (different ONNX sessions) — run them concurrently instead of
    // back-to-back. Every gate below still applies in the same order with the
    // same thresholds; only the wall-clock overlap changes.
    const [live, embedding] = await Promise.all([
      livenessPrepared(shot),
      embedPrepared(shot),
    ]);
    logFaceScores({
      outcome: "liveness_raw",
      liveness: live.liveness,
      spoof: live.spoof,
      challenge: live.source,
    });

    // Blink (camera challenge) is the primary liveness proof. The ONNX
    // score is uncalibrated (label order ambiguous — see thresholds.ts),
    // so after a passed blink it blocks ONLY egregious spoof scores
    // (both candidate live classes near zero); softer suspect scores are
    // logged for calibration, never a lockout. A spoof rejection counts
    // toward the caller's attempt cap, which surfaces password backup.
    let livenessForErp = live.liveness;
    if (opts.challengeOk) {
      if (live.spoof >= FACE_THRESHOLDS.egregiousSpoofMin) {
        logFaceScores({
          outcome: "spoof_reject_egregious",
          liveness: live.liveness,
          spoof: live.spoof,
        });
        return {
          ok: false,
          reason: "spoof",
          message: LIVE_FACE_RETRY_MESSAGE,
          livenessScore: live.liveness,
        };
      }
      if (
        live.liveness < FACE_THRESHOLDS.livenessMinWithChallenge ||
        live.spoof > FACE_THRESHOLDS.spoofMaxWithChallenge
      ) {
        logFaceScores({
          outcome: "spoof_suspect_logged",
          liveness: live.liveness,
          spoof: live.spoof,
        });
      }
      livenessForErp = Math.max(live.liveness, 0.95);
      logFaceScores({
        outcome: "liveness_blink_ok",
        liveness: livenessForErp,
        spoof: live.spoof,
      });
    } else {
      const liveMin = FACE_THRESHOLDS.livenessMin;
      const spoofMax = FACE_THRESHOLDS.spoofMax;
      if (live.liveness < liveMin || live.spoof > spoofMax) {
        logFaceScores({
          outcome: "spoof_reject",
          liveness: live.liveness,
          spoof: live.spoof,
        });
        return {
          ok: false,
          reason: "spoof",
          message: LIVE_FACE_RETRY_MESSAGE,
          livenessScore: live.liveness,
        };
      }
    }

    const cosine = cosineSimilarity(embedding, opts.enrolledEmbedding);
    logFaceScores({
      outcome: "match_raw",
      cosine,
      liveness: livenessForErp,
    });

    if (cosine < FACE_THRESHOLDS.cosineSimilarityMin) {
      return {
        ok: false,
        reason: "low_match",
        message: "Face does not match enrolled profile. Retry with better lighting.",
        faceMatchScore: matchScoreForErp(cosine),
        livenessScore: livenessForErp,
      };
    }

    logFaceScores({
      outcome: "accept",
      cosine,
      liveness: livenessForErp,
    });

    return {
      ok: true,
      faceMatchScore: matchScoreForErp(cosine),
      livenessScore: livenessForErp,
      embedding,
    };
  } catch (e: unknown) {
    // Classify by type, not message text: the old substring checks
    // ("onnx" lowercase / "Missing ONNX" / "models") never matched the
    // real messages, so developer wording leaked into the banner.
    const isModels = e instanceof ModelsMissingError;
    logFaceScores({ outcome: "error" });
    return {
      ok: false,
      reason: isModels ? "models" : "error",
      message: plainFaceError(e, "Face check failed. Try again."),
    };
  }
}

/**
 * Build enrollment embedding — multi-angle shots → robust average template.
 */
export async function buildEnrollmentEmbedding(
  shots: { uri: string; face: DetectedFace }[],
  onProgress?: (msg: string) => void
): Promise<number[]> {
  const { robustAverageEmbeddings, cosineSimilarity: cos } = await import(
    "@/services/face/math"
  );
  if (shots.length < FACE_THRESHOLDS.enrollmentShots) {
    throw new Error(`Need ${FACE_THRESHOLDS.enrollmentShots} clear face shots`);
  }

  const vectors: number[][] = [];
  const spoofScores: number[] = [];
  const livenessScores: number[] = [];
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    onProgress?.(`Encoding ${i + 1}/${shots.length}…`);
    const prepared = await prepareShot(shot.uri, shot.face);

    const q = assessCropBrightness(prepared.img, prepared.face);
    if (!q.ok) throw new FaceQualityError(q.message);

    const live = await livenessPrepared(prepared);
    spoofScores.push(live.spoof);
    livenessScores.push(live.liveness);
    logFaceScores({
      outcome: "enroll_liveness",
      liveness: live.liveness,
      spoof: live.spoof,
      challenge: `${live.source}|raw:${live.raw.map((v) => v.toFixed(3)).join(",")}`,
    });

    vectors.push(await embedPrepared(prepared));
  }

  // Anti-spoof gate, aggregate only: the median across all angles must be
  // egregiously fake before enrollment is refused (see thresholds.ts for
  // why the softer enrollment thresholds are log-only suspect markers —
  // the score is uncalibrated and enrollment has no password escape, so a
  // per-shot hard gate would lock real technicians out of setup entirely).
  const median = (xs: number[]) => {
    const sorted = [...xs].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2
      ? sorted[mid]
      : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  };
  const medianSpoof = median(spoofScores);
  const medianLiveness = median(livenessScores);
  const suspect =
    medianLiveness < FACE_THRESHOLDS.enrollmentLivenessMin ||
    medianSpoof > FACE_THRESHOLDS.enrollmentSpoofMax;
  logFaceScores({
    outcome: suspect ? "enroll_liveness_suspect_logged" : "enroll_liveness_ok",
    liveness: medianLiveness,
    spoof: medianSpoof,
  });
  if (medianSpoof >= FACE_THRESHOLDS.egregiousSpoofMin) {
    logFaceScores({
      outcome: "enroll_spoof_reject_egregious",
      liveness: medianLiveness,
      spoof: medianSpoof,
    });
    throw new FaceQualityError(LIVE_FACE_RETRY_MESSAGE);
  }

  onProgress?.("Building strong face code…");
  try {
    const { embedding, kept, dropped } = robustAverageEmbeddings(
      vectors,
      0.5,
      FACE_THRESHOLDS.enrollmentConsistencyMin
    );
    logFaceScores({
      outcome: "enroll_average",
      challenge: `kept:${kept}|dropped:${dropped}`,
    });
    return embedding;
  } catch (e) {
    // Fall back: log weakest pair for debugging
    let worst = 1;
    for (let i = 0; i < vectors.length; i++) {
      for (let j = i + 1; j < vectors.length; j++) {
        worst = Math.min(worst, cos(vectors[i], vectors[j]));
      }
    }
    logFaceScores({ outcome: "enroll_inconsistent", cosine: worst });
    throw new FaceQualityError(
      e instanceof Error
        ? e.message
        : "Shots don't match. Retake — stay in the oval through all angles."
    );
  }
}

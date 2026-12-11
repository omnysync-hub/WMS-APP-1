import * as Application from "expo-application";
import Constants from "expo-constants";

/**
 * Minimum-version gate (audit fix 1, 2026-12-11): stranded old installs.
 *
 * Before this, an install whose native build fell behind had NO signal:
 * OTA updates are fingerprint-gated, so a native change silently orphaned
 * every phone that didn't manually reinstall, and the first symptom was a
 * developer-worded native-module error in the face flow.
 *
 * Mechanism: the ERP already sends `appConfig` with login and profile
 * refresh (GET/POST /api/mobile/auth, stored in authStore). When the ERP
 * includes either field below, installs older than it get a plain-words
 * reinstall screen (MinVersionGate) instead of a broken app:
 *
 *   appConfig.minAppVersion   e.g. "1.0.14"  (native version floor)
 *   appConfig.minBuildNumber  e.g. 16        (native build floor)
 *
 * Until the ERP sends them, both are absent and NOTHING is enforced —
 * current 1.0.13 build 15 installs can never be locked out by defaults.
 * The one ERP change needed to activate: add the two fields to the
 * appConfig payload in the mobile auth route and set them when a native
 * build supersedes older installs.
 *
 * Honest limit: installs already orphaned on an old native runtime
 * cannot receive this OTA, so they cannot see this screen either. This
 * protects from the next native change onward; today's stranded phones
 * still need a manual reinstall (now identifiable via the version label
 * on the login screen / Profile).
 */

export const APP_DOWNLOAD_URL =
  "https://softwareworkmanservices.com.pk/download/workman-mobile.apk";

export type MinVersionConfig = {
  minAppVersion?: string | number | null;
  minBuildNumber?: string | number | null;
};

export type MinVersionVerdict = {
  blocked: boolean;
  /** Human label of the requirement, e.g. "Version 1.0.14 (build 16)". */
  requiredLabel: string | null;
};

/** Parse "1.0.13" / "1.0" / 1.0 into numeric parts; null if unusable. */
export function parseVersionParts(value: unknown): number[] | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    value = String(value);
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/^v/i, "");
  if (!trimmed) return null;
  const parts = trimmed.split(".").map((p) => {
    const n = Number(p.replace(/[^0-9].*$/, ""));
    return Number.isFinite(n) ? n : NaN;
  });
  if (parts.some((n) => Number.isNaN(n))) return null;
  return parts;
}

/** -1 / 0 / 1 comparing dotted versions; missing parts count as 0. */
export function compareVersions(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

function parseBuild(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Pure verdict, exported for testing. Missing/unparseable data on either
 * side NEVER blocks — a gate that locks out a working phone on bad data
 * is worse than the stranding it prevents.
 */
export function evaluateMinVersion(
  config: MinVersionConfig | null | undefined,
  nativeVersion: string | null | undefined,
  nativeBuild: string | number | null | undefined,
): MinVersionVerdict {
  if (!config) return { blocked: false, requiredLabel: null };

  const minVersionParts = parseVersionParts(config.minAppVersion);
  const minBuild = parseBuild(config.minBuildNumber);
  if (!minVersionParts && minBuild === null) {
    return { blocked: false, requiredLabel: null };
  }

  const requiredLabel = [
    minVersionParts ? `Version ${minVersionParts.join(".")}` : null,
    minBuild !== null ? `(build ${minBuild})` : null,
  ]
    .filter(Boolean)
    .join(" ");

  const currentParts = parseVersionParts(nativeVersion);
  if (minVersionParts && currentParts) {
    if (compareVersions(currentParts, minVersionParts) < 0) {
      return { blocked: true, requiredLabel };
    }
    // Version at/above floor: build floor only applies within the same
    // version line — a newer version with a lower build counter (store
    // reset) must not be blocked.
    if (compareVersions(currentParts, minVersionParts) > 0) {
      return { blocked: false, requiredLabel };
    }
  }

  const currentBuild = parseBuild(nativeBuild);
  if (minBuild !== null && currentBuild !== null && currentBuild < minBuild) {
    // Only enforce the build floor when version data agrees we're on the
    // floor version (or version floor absent). If native version is
    // unknown, build alone still identifies the binary — enforce.
    return { blocked: true, requiredLabel };
  }

  return { blocked: false, requiredLabel };
}

/** Verdict for this install against the server-provided appConfig. */
export function currentMinVersionVerdict(
  appConfig: unknown,
): MinVersionVerdict {
  const config =
    appConfig && typeof appConfig === "object"
      ? (appConfig as MinVersionConfig)
      : null;
  return evaluateMinVersion(
    config,
    Application.nativeApplicationVersion ?? Constants.expoConfig?.version,
    Application.nativeBuildVersion,
  );
}

import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Updates from "expo-updates";

/**
 * One-line app identity for support: which APK is installed AND which
 * JS bundle is running. Shown on the login screen (before sign-in) and
 * in Profile, so the client or support can read it off any phone.
 *
 * Example: "Version 1.0.13 (build 15) · production · embedded"
 *      or: "Version 1.0.13 (build 15) · production · update a1b2c3d4"
 *
 * Native version/build come from expo-application (the installed
 * binary — an OTA update cannot change them); channel/update id come
 * from expo-updates (the running bundle). Both modules already ship
 * in the production APK, so this is OTA-safe.
 */
export function appVersionLabel(): string {
  const nativeVersion =
    Application.nativeApplicationVersion ?? Constants.expoConfig?.version;
  const build = Application.nativeBuildVersion;

  const head = nativeVersion
    ? `Version ${nativeVersion}${build ? ` (build ${build})` : ""}`
    : "Workman Field Companion";

  const parts = [head];
  if (Updates.channel) parts.push(Updates.channel);
  if (Updates.isEmbeddedLaunch || !Updates.updateId) {
    parts.push("embedded");
  } else {
    parts.push(`update ${Updates.updateId.slice(0, 8)}`);
  }
  return parts.join(" · ");
}

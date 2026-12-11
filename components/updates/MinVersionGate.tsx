import type { ReactNode } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { useAuthStore } from "@/store/authStore";
import { AppVersionLabel } from "@/components/ui/AppVersionLabel";
import { APP_DOWNLOAD_URL, currentMinVersionVerdict } from "@/lib/minVersion";
import { colors, radius, space, tapMin, type, layout } from "@/constants/theme";

/**
 * Minimum-version gate (audit fix 1, 2026-12-11). When the ERP's
 * appConfig declares a minimum native version/build newer than this
 * install, the whole app is replaced by a plain-words reinstall screen
 * with a download button — instead of the old behaviour where a stranded
 * install silently stayed broken and the first symptom was a
 * developer-worded native-module error.
 *
 * With no minimum declared (today's server payload), this renders
 * children untouched. See lib/minVersion for the contract and limits.
 */
export function MinVersionGate({ children }: { children: ReactNode }) {
  const appConfig = useAuthStore((s) => s.appConfig);
  const verdict = currentMinVersionVerdict(appConfig);

  if (!verdict.blocked) return <>{children}</>;

  return (
    <View testID="min-version-screen" style={styles.root}>
      <View style={styles.center}>
        <Text style={styles.title}>App update required</Text>
        <Text style={styles.body}>
          This version of the app is too old and some features will not work.
          Please install the latest app to continue.
        </Text>
        {verdict.requiredLabel ? (
          <Text style={styles.required}>
            Required: {verdict.requiredLabel} or newer
          </Text>
        ) : null}
        <PressableScale
          testID="min-version-download"
          accessibilityRole="button"
          onPress={() => {
            void Linking.openURL(APP_DOWNLOAD_URL).catch(() => {});
          }}
          style={({ pressed }) => [
            styles.button,
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={styles.buttonText}>Download the latest app</Text>
        </PressableScale>
        <Text style={styles.hint}>
          If the new app does not install over this one, uninstall this app
          first, then install the downloaded file. Your login stays the same.
        </Text>
        <AppVersionLabel />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: "center",
    paddingHorizontal: layout.screen,
    paddingVertical: layout.screenBottom,
  },
  center: {
    alignItems: "center",
    gap: space.md,
  },
  title: {
    color: colors.text,
    textAlign: "center",
    ...type.title,
  },
  body: {
    color: colors.textMuted,
    textAlign: "center",
    ...type.body,
  },
  required: {
    color: colors.warning,
    textAlign: "center",
    ...type.label,
  },
  button: {
    minHeight: 58,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    marginTop: space.sm,
  },
  buttonPressed: {
    backgroundColor: colors.primaryPressed,
  },
  buttonText: {
    color: colors.text,
    ...type.label,
    fontSize: 16,
  },
  hint: {
    color: colors.textDim,
    textAlign: "center",
    ...type.caption,
  },
});

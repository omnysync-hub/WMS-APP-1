import { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  Image,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { Progress, Spinner } from "tamagui";
import { colors, radius, space, type, layout, depth } from "@/constants/theme";

/**
 * The OTA update screen (UpdateGate). Purely presentational — every
 * decision lives in UpdateGate; this component only renders a stage:
 *
 *  - "starting"    branded splash while the launch update check races
 *                  its budget (looks like an ordinary app launch).
 *  - "downloading" an update was found and is being fetched.
 *  - "applying"    the update is downloaded; the app is about to reload.
 *
 * There are deliberately NO error states here: any failure in the gate
 * dismisses this screen and opens the app on the current version, so a
 * technician never sees an update error, a stuck screen, or jargon.
 *
 * expo-updates exposes no real download percentage, so the bar is an
 * honest indeterminate animation — never a fake percentage.
 */

export type UpdateScreenStage = "starting" | "downloading" | "applying";

const TRACK_WIDTH = 232;
const BAR_WIDTH = 88;

export function UpdateScreen({
  stage,
  currentLabel,
  newLabel,
}: {
  stage: UpdateScreenStage;
  /** Short identifier of the version currently running (footer). */
  currentLabel: string;
  /** Short identifier of the incoming update, when one is being applied. */
  newLabel?: string | null;
}) {
  const slide = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (stage === "starting") return;
    slide.setValue(0);
    const animation = Animated.loop(
      Animated.timing(slide, {
        toValue: 1,
        duration: 1200,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [stage, slide]);

  const barTranslateX = slide.interpolate({
    inputRange: [0, 1],
    outputRange: [-BAR_WIDTH, TRACK_WIDTH],
  });

  return (
    <View testID="update-screen" style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.center}>
        <View style={styles.logoTile}>
          <Image
            source={require("@/assets/workman-logo.png")}
            style={styles.logo}
          />
        </View>
        <Text style={styles.appName}>Workman Field Companion</Text>

        {stage === "starting" ? (
          <View style={{ marginTop: space.xl, alignItems: "center", gap: space.lg }}>
            <Spinner size="large" color={colors.primary} />
            <Progress value={62} width={232} height={6} bg={colors.surfaceElevated} rounded={999}>
              <Progress.Indicator transition="bouncy" bg={colors.primary} rounded={999} />
            </Progress>
          </View>
        ) : (
          <>
            <Text style={styles.status}>
              {stage === "downloading"
                ? "Updating to the latest version…"
                : "Almost done…"}
            </Text>
            <View style={styles.track}>
              <Animated.View
                style={[
                  styles.bar,
                  { transform: [{ translateX: barTranslateX }] },
                ]}
              />
            </View>
            <Text style={styles.sub}>
              {stage === "downloading"
                ? "This only takes a few seconds."
                : "The app will restart on its own."}
            </Text>
          </>
        )}
      </View>

      <View style={styles.footer}>
        <Text style={styles.version}>Current: {currentLabel}</Text>
        {newLabel ? (
          <Text style={styles.version}>New: {newLabel}</Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: layout.screen,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  // Mirrors the login screen's logo treatment so launch surfaces match.
  logoTile: {
    width: 104,
    height: 104,
    borderRadius: 24,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    padding: 10,
    marginBottom: space.lg,
    ...depth.raised,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
  },
  logo: {
    width: "100%",
    height: "100%",
    resizeMode: "contain",
  },
  appName: {
    ...type.title,
    color: colors.text,
    textAlign: "center",
  },
  status: {
    ...type.subtitle,
    color: colors.text,
    textAlign: "center",
    marginTop: space.xxl,
  },
  track: {
    width: TRACK_WIDTH,
    maxWidth: "100%",
    height: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElevated,
    overflow: "hidden",
    marginTop: space.lg,
  },
  bar: {
    width: BAR_WIDTH,
    height: "100%",
    borderRadius: radius.full,
    backgroundColor: colors.focus,
  },
  sub: {
    ...type.caption,
    color: colors.textMuted,
    textAlign: "center",
    marginTop: space.md,
  },
  footer: {
    alignItems: "center",
    gap: 2,
    paddingBottom: space.xxl,
  },
  version: {
    ...type.caption,
    color: colors.textDim,
    textAlign: "center",
  },
});

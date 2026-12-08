import { Component, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { colors, space } from "@/constants/theme";

/**
 * Hardening A1: the app had NO React error boundary anywhere — a single
 * render throw in any screen unmounted the whole tree and left the
 * technician staring at the OS desktop (or a crash-loop on relaunch if
 * the bad data was cached). This boundary catches render errors, shows a
 * plain recovery card, and lets the user retry the screen in place; the
 * app-level instance in the root layout additionally offers a full reset
 * back to a clean state. Errors are never swallowed silently in dev.
 */
type Props = {
  children: ReactNode;
  /** Called when the user taps "Try again" (e.g. invalidate queries). */
  onReset?: () => void;
  /** Short label for the surface, shown in the fallback ("this screen"). */
  label?: string;
};

type State = { hasError: boolean };

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    if (__DEV__) {
      console.warn("[ui] render error caught by boundary", error);
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          padding: space.lg,
          backgroundColor: colors.background,
          gap: space.md,
        }}
      >
        <Text style={{ color: colors.text, fontSize: 17, fontWeight: "700", textAlign: "center" }}>
          Something went wrong on {this.props.label ?? "this screen"}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: "center" }}>
          Your saved work and offline actions are safe on this phone. Try again — if it keeps
          happening, tell the office what you were doing.
        </Text>
        <Pressable
          onPress={this.handleReset}
          style={{
            backgroundColor: colors.primary,
            paddingHorizontal: space.lg,
            paddingVertical: space.sm,
            borderRadius: 10,
          }}
        >
          <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>Try again</Text>
        </Pressable>
      </View>
    );
  }
}

/** Wrap a screen's default export so its render errors stay on that screen. */
export function withErrorBoundary<P extends object>(
  Screen: React.ComponentType<P>,
  label?: string
) {
  return function ErrorBoundedScreen(props: P) {
    return (
      <AppErrorBoundary label={label}>
        <Screen {...props} />
      </AppErrorBoundary>
    );
  };
}

import { Redirect, Tabs } from "expo-router";
import { useEffect, type ComponentType } from "react";
import { Text, View } from "react-native";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LayoutDashboard, Briefcase, Receipt, Gauge, Clock, CalendarDays, User } from "lucide-react-native";
import { useAuthStore } from "@/store/authStore";
import { SKIP_LOGIN } from "@/constants/dev";
import { LoadingCards } from "@/components/ui/Skeleton";
import { colors, icon, layout, motion, radius } from "@/constants/theme";
import { useLiveRequestsStream } from "@/hooks/useLiveRequestsStream";

/**
 * Tab icon with an animated active pill. The selected tab is never
 * colour-only: it gains a soft emerald disc and a slightly larger,
 * heavier icon, scaling in over 180ms on the UI thread.
 */
function TabIcon({
  Icon,
  color,
  focused,
}: {
  Icon: ComponentType<{ color: string; size: number; strokeWidth?: number }>;
  color: string;
  focused: boolean;
}) {
  const progress = useSharedValue(focused ? 1 : 0);

  useEffect(() => {
    progress.value = withSpring(focused ? 1 : 0, {
      ...motion.springPop,
      reduceMotion: ReduceMotion.System,
    });
  }, [focused, progress]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: 0.55 + progress.value * 0.45,
    transform: [{ scale: 0.88 + progress.value * 0.12 }, { translateY: (1 - progress.value) * 2 }],
  }));

  return (
    <Animated.View
      style={[
        {
          // M3 navigation-bar active indicator: 56x32 pill in
          // secondaryContainer (spec 64x32; 56 keeps 7 tabs fitting).
          width: 52,
          height: 34,
          borderTopLeftRadius: radius.full,
          borderTopRightRadius: radius.full,
          borderBottomRightRadius: radius.full,
          borderBottomLeftRadius: 10,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: focused ? colors.primary : "transparent",
          borderWidth: focused ? 1 : 0,
          borderColor: "rgba(198,241,109,0.65)",
          shadowColor: colors.primary,
          shadowOpacity: focused ? 0.65 : 0,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: focused ? 6 : 0,
        },
        animatedStyle,
      ]}
    >
      <Icon color={focused ? colors.onPrimary : color} size={icon.tab} strokeWidth={focused ? 2.6 : 2.1} />
    </Animated.View>
  );
}

export default function TabLayout() {
  const { employee, isAuthenticated, isHydrated } = useAuthStore();
  const isTechnician = employee?.role === "technician";
  const insets = useSafeAreaInsets();
  // The tab bar must clear the system navigation / gesture area on every
  // phone: grow the bar by the device's bottom inset (never less than the
  // original 10px breathing room) so icons and labels stay fully visible
  // and tappable above the system bar. The old fixed height: 72 /
  // paddingBottom: 10 ignored the inset, so on gesture-nav and
  // translucent-nav phones the system bar overlapped the labels.
  // 62 = the original content zone (72 total − 10 bottom padding), so
  // zero-inset devices render exactly as before.
  const tabBarBottomPad = Math.max(insets.bottom, 10);

  useLiveRequestsStream(employee?.id, isAuthenticated && !!isTechnician);

  if (!isHydrated || (SKIP_LOGIN && !isAuthenticated)) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.background,
          padding: layout.screen,
          paddingTop: layout.screenTop,
        }}
      >
        <LoadingCards label="Opening your workspace…" count={3} />
      </View>
    );
  }

  if (isHydrated && !isAuthenticated && !SKIP_LOGIN) {
    return <Redirect href="/(auth)/login" />;
  }
  return (
    <Tabs
      initialRouteName="dashboard"
      screenOptions={{
        // Hardening B4: freeze inactive tab scenes — without this, all 8
        // tab screens stayed mounted and live (timers, subscriptions,
        // re-renders) for the whole session on a 2 GB phone. Freeze is
        // visual only; queries keep their cache and refresh on focus.
        freezeOnBlur: true,
        // Familiar tab motion: scenes shift/fade in 220ms (Jakob's law),
        // never a hard cut and never slow enough to feel like waiting.
        animation: "fade",
        transitionSpec: {
          animation: "timing",
          config: { duration: motion.duration.medium2 },
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.onSurfaceVariant,
        // Variant B floating glass dock: in-flow (never overlaps
        // content), lit emerald hairline, deep shadow.
        tabBarStyle: {
          backgroundColor: "rgba(8,22,15,0.96)",
          borderWidth: 1,
          borderColor: "rgba(140,255,205,0.28)",
          borderRadius: 28,
          marginHorizontal: 12,
          marginBottom: tabBarBottomPad,
          height: 72,
          paddingBottom: 8,
          paddingTop: 6,
          shadowColor: colors.primary,
          shadowOpacity: 0.35,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
          elevation: 10,
        },
        tabBarLabelStyle: { fontSize: 11, lineHeight: 14, fontWeight: "700", letterSpacing: 0.2 },
        tabBarLabel: ({ focused, color, children }) => (
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            maxFontSizeMultiplier={1.2}
            style={{
              color,
              fontSize: 11,
              lineHeight: 14,
              fontWeight: focused ? "800" : "600",
              letterSpacing: 0.2,
              textAlign: "center",
            }}
          >
            {children}
          </Text>
        ),
        tabBarAllowFontScaling: true,
        tabBarIconStyle: { marginBottom: 1 },
        tabBarItemStyle: { paddingHorizontal: 0 },
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{
          title: "Home",
          tabBarButtonTestID: "tab-home",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon Icon={LayoutDashboard} color={String(color)} focused={focused} />
          ),
          href: isTechnician ? ("/dashboard" as never) : null,
        }}
      />
      <Tabs.Screen
        name="index"
        options={{
          title: "Jobs",
          tabBarButtonTestID: "tab-jobs",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon Icon={Briefcase} color={String(color)} focused={focused} />
          ),
          href: isTechnician ? "/" : null,
        }}
      />
      <Tabs.Screen
        name="expenses"
        options={{
          title: "Expenses",
          tabBarButtonTestID: "tab-expenses",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon Icon={Receipt} color={String(color)} focused={focused} />
          ),
          href: isTechnician ? ("/expenses" as never) : null,
        }}
      />
      <Tabs.Screen
        name="meter"
        options={{
          title: "Meter",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon Icon={Gauge} color={String(color)} focused={focused} />
          ),
          href: isTechnician ? ("/meter" as never) : null,
        }}
      />
      <Tabs.Screen
        name="requests"
        options={{
          title: "Requests",
          href: null,
        }}
      />
      <Tabs.Screen
        name="attendance"
        options={{
          title: "Attendance",
          tabBarButtonTestID: "tab-attendance",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon Icon={Clock} color={String(color)} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="leaves"
        options={{
          title: "Leaves",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon Icon={CalendarDays} color={String(color)} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon Icon={User} color={String(color)} focused={focused} />
          ),
        }}
      />
    </Tabs>
  );
}

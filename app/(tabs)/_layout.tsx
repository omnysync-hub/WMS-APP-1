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
import { LayoutDashboard, Briefcase, Receipt, Gauge, Clock, CalendarDays, HardHat, User } from "lucide-react-native";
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
    transform: [{ scale: 0.94 + progress.value * 0.06 }],
  }));

  return (
    <Animated.View
      style={[
        {
          width: 42,
          height: 30,
          borderRadius: radius.full,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: focused ? colors.primarySoft : "transparent",
          borderWidth: 1,
          borderColor: focused ? "rgba(52,211,153,0.28)" : "transparent",
        },
        animatedStyle,
      ]}
    >
      <Icon color={color} size={icon.tab} strokeWidth={focused ? 2.6 : 2.1} />
    </Animated.View>
  );
}

/**
 * Tab label that always fits its seventh of the bar: full word kept
 * ("Attendance", never "Attenda…"), shrinking only as far as the
 * phone's width forces (QA D1 2026-12-14). Other labels render at the
 * shared 11sp; the longest auto-shrinks instead of ellipsising, on
 * 1080px and smaller phones alike.
 */
function TabLabel({ label, color }: { label: string; color: string }) {
  return (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.65}
      maxFontSizeMultiplier={1.15}
      style={{
        fontSize: 11,
        lineHeight: 14,
        fontWeight: "800",
        letterSpacing: -0.2,
        color,
        textAlign: "center",
        alignSelf: "stretch",
        paddingHorizontal: 1,
      }}
    >
      {label}
    </Text>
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
        animation: "shift",
        transitionSpec: {
          animation: "timing",
          config: { duration: motion.base },
        },
        tabBarActiveTintColor: colors.focus,
        tabBarInactiveTintColor: colors.textDim,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.borderSubtle,
          borderTopWidth: 1,
          height: 68 + tabBarBottomPad,
          paddingBottom: tabBarBottomPad,
          paddingTop: 6,
          elevation: 8,
        },
        tabBarLabel: ({ color, children }) => (
          <TabLabel label={String(children)} color={String(color)} />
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
      {/* Technicians already have seven tabs, so their Projects open from
          Home. Site staff without Jobs/Expenses/Meter get it as a tab. */}
      <Tabs.Screen
        name="my-projects"
        options={{
          title: "Projects",
          tabBarButtonTestID: "tab-projects",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon Icon={HardHat} color={String(color)} focused={focused} />
          ),
          href: isTechnician ? null : ("/my-projects" as never),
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

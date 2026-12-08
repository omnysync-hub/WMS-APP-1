import { Redirect, Tabs } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LayoutDashboard, Briefcase, Receipt, Gauge, Clock, CalendarDays, User } from "lucide-react-native";
import { useAuthStore } from "@/store/authStore";
import { SKIP_LOGIN } from "@/constants/dev";
import { colors } from "@/constants/theme";
import { useLiveRequestsStream } from "@/hooks/useLiveRequestsStream";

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
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: "center" }}>
        <ActivityIndicator color={colors.primary} />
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
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textDim,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.surfaceElevated,
          height: 62 + tabBarBottomPad,
          paddingBottom: tabBarBottomPad,
          paddingTop: 8,
        },
        tabBarLabelStyle: { fontSize: 12, fontWeight: "800" },
        tabBarIconStyle: { marginBottom: -2 },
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
          tabBarIcon: ({ color }) => <LayoutDashboard color={color} size={25} />,
          href: isTechnician ? ("/dashboard" as never) : null,
        }}
      />
      <Tabs.Screen
        name="index"
        options={{
          title: "Jobs",
          tabBarButtonTestID: "tab-jobs",
          tabBarIcon: ({ color }) => <Briefcase color={color} size={26} />,
          href: isTechnician ? "/" : null,
        }}
      />
      <Tabs.Screen
        name="expenses"
        options={{
          title: "Expenses",
          tabBarButtonTestID: "tab-expenses",
          tabBarIcon: ({ color }) => <Receipt color={color} size={25} />,
          href: isTechnician ? ("/expenses" as never) : null,
        }}
      />
      <Tabs.Screen
        name="meter"
        options={{
          title: "Meter",
          tabBarIcon: ({ color }) => <Gauge color={color} size={25} />,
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
          tabBarIcon: ({ color }) => <Clock color={color} size={26} />,
        }}
      />
      <Tabs.Screen
        name="leaves"
        options={{
          title: "Leaves",
          tabBarIcon: ({ color }) => <CalendarDays color={color} size={25} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color }) => <User color={color} size={26} />,
        }}
      />
    </Tabs>
  );
}

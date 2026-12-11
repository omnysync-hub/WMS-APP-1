import { Redirect } from "expo-router";
import { View } from "react-native";
import { LoadingCards } from "@/components/ui/Skeleton";
import { useAuthStore } from "@/store/authStore";
import { SKIP_LOGIN } from "@/constants/dev";
import { colors, layout } from "@/constants/theme";

export default function Index() {
  const { isAuthenticated, isHydrated, employee } = useAuthStore();

  if (!isHydrated || (SKIP_LOGIN && !isAuthenticated)) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, padding: layout.screen, paddingTop: layout.screenTop }}>
        <LoadingCards label="Opening Workman…" count={2} />
      </View>
    );
  }

  if (!isAuthenticated) {
    if (SKIP_LOGIN) return <Redirect href={"/(tabs)/dashboard" as never} />;
    return <Redirect href="/(auth)/login" />;
  }

  if (employee?.role === "technician") return <Redirect href={"/(tabs)/dashboard" as never} />;
  return <Redirect href="/(tabs)/attendance" />;
}

import { Text } from "react-native";
import { appVersionLabel } from "@/lib/appVersion";
import { colors, type } from "@/constants/theme";

/**
 * App version + build + update identity, readable by the client and
 * support on any phone (login footer + Profile). See lib/appVersion.
 */
export function AppVersionLabel({ align = "center" }: { align?: "center" | "left" }) {
  return (
    <Text
      testID="app-version-label"
      style={{
        color: colors.textDim,
        textAlign: align,
        ...type.caption,
      }}
    >
      {appVersionLabel()}
    </Text>
  );
}

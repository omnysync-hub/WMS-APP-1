import { Linking, type StyleProp, type ViewStyle } from "react-native";
import { Phone } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { useAuthStore } from "@/store/authStore";
import { colors, icon } from "@/constants/theme";

/**
 * "Call Storekeeper" — the number comes from the ERP via `appConfig`
 * (login / profile responses). Renders nothing until a number is provided,
 * so the button appears automatically once the ERP is configured.
 */
export function CallStorekeeperButton({ style }: { style?: StyleProp<ViewStyle> }) {
  const appConfig = useAuthStore((s) => s.appConfig);
  const raw = appConfig?.storekeeperPhone?.trim();
  if (!raw) return null;

  const number = raw.replace(/\s+/g, "");
  if (!number) return null;

  return (
    <Button
      title="Call Storekeeper"
      size="md"
      variant="secondary"
      icon={<Phone size={icon.control} strokeWidth={icon.stroke} color={colors.text} />}
      onPress={() => {
        void Linking.openURL(`tel:${number}`);
      }}
      style={style}
    />
  );
}

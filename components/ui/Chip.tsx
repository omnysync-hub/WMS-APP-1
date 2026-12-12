import type { ReactNode } from "react";
import { Check } from "lucide-react-native";
import { Button as TamaguiButton } from "tamagui";
import { brand, colors, control } from "@/constants/theme";

/** Real Tamagui Button as filter chip: selected = emerald gradient
 *  pill + check (never colour-only), spring press, 48dp target. */
export function Chip({ label, selected, onPress, icon: chipIcon, disabled, accessibilityLabel }: {
  label: string; selected?: boolean; onPress: () => void; icon?: ReactNode; disabled?: boolean; accessibilityLabel?: string;
}) {
  return (
    <TamaguiButton
      transition="bouncy"
      scale="1 press:0.94"
      disabled={disabled}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      height={control.chip}
      rounded={999}
      px={16}
      bg={selected ? colors.primary : brand.glass}
      borderWidth={1}
      borderColor={selected ? colors.primary : brand.glassBorder}
      color={selected ? colors.onPrimary : colors.textMuted}
      fontSize={14}
      fontWeight={selected ? "800" : "600"}
      opacity={disabled ? 0.45 : 1}
      shadowColor={selected ? brand.gradient[0] : "#000000"}
      shadowOpacity={selected ? 0.5 : 0.2}
      shadowRadius={selected ? 12 : 4}
      shadowOffset={{ width: 0, height: 4 }}
      icon={selected ? <Check size={16} color={colors.onPrimary} strokeWidth={3} /> : chipIcon ? <>{chipIcon}</> : undefined}
    >
      {label}
    </TamaguiButton>
  );
}

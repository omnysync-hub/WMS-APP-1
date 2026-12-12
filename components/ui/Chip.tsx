import type { ReactNode } from "react";
import { Check } from "lucide-react-native";
import { Toggle } from "@/components/ui/reusables/toggle";
import { Text } from "@/components/ui/reusables/text";
import { colors } from "@/constants/theme";

/** Filter chip on the Reusables Toggle primitive (@rn-primitives):
 *  selected = glowing emerald pill + check (never colour-only),
 *  springy press, 48dp target. */
export function Chip({ label, selected, onPress, icon: chipIcon, disabled, accessibilityLabel }: {
  label: string; selected?: boolean; onPress: () => void; icon?: ReactNode; disabled?: boolean; accessibilityLabel?: string;
}) {
  return (
    <Toggle
      pressed={!!selected}
      onPressedChange={() => onPress()}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
    >
      {selected ? <Check size={16} color={colors.onPrimary} strokeWidth={3} /> : chipIcon}
      <Text>{label}</Text>
    </Toggle>
  );
}

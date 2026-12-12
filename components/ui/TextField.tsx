import { StyleSheet, Text, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from "react-native";
import { AlertCircle, CheckCircle2 } from "lucide-react-native";
import { Input } from "@/components/ui/reusables/input";
import { Label } from "@/components/ui/reusables/label";
import { colors, icon, space } from "@/constants/theme";

type Props = TextInputProps & { label?: string; helper?: string; error?: string | null; valid?: boolean; containerStyle?: StyleProp<ViewStyle> };
const CONTAINER_KEYS = ["flex","flexGrow","flexShrink","flexBasis","width","minWidth","maxWidth","alignSelf","margin","marginTop","marginBottom","marginLeft","marginRight","marginHorizontal","marginVertical","position","top","bottom","left","right"] as const;

/** Real React Native Reusables Input + Label (@rn-primitives):
 *  glass field, emerald focus ring, error/success icon + words.
 *  Same props/testIDs as production. */
export function TextField({ label, helper, error, valid, containerStyle, style, editable = true, placeholderTextColor, accessibilityLabel, placeholder, ...rest }: Props) {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle & ViewStyle;
  const containerFromStyle: ViewStyle = {};
  for (const key of CONTAINER_KEYS) if (flat[key] != null) (containerFromStyle as Record<string, unknown>)[key] = flat[key];
  return (
    <View style={[containerFromStyle, containerStyle]}>
      {label ? (
        <Label className="mb-1.5">
          <Text className="text-[13px] font-bold text-muted-foreground">{label}</Text>
        </Label>
      ) : null}
      <View className="flex-row items-center">
        <Input
          {...rest}
          className={`flex-1 ${error ? "border-destructive" : valid ? "border-brand-bright" : ""}`}
          placeholder={placeholder}
          editable={editable}
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityState={{ disabled: !editable }}
          placeholderTextColor={placeholderTextColor ?? colors.textDim}
        />
        {error || valid ? (
          <View pointerEvents="none" className="absolute right-3.5">
            {error ? <AlertCircle size={icon.control} color={colors.error} /> : <CheckCircle2 size={icon.control} color={colors.success} />}
          </View>
        ) : null}
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 13, marginTop: 6 }}>{error}</Text>
        : helper ? <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 6 }}>{helper}</Text> : null}
    </View>
  );
}

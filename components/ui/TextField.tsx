import { StyleSheet, Text, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from "react-native";
import { AlertCircle, CheckCircle2 } from "lucide-react-native";
import { Input as TamaguiInput, Label } from "tamagui";
import { brand, colors, icon, space } from "@/constants/theme";

type Props = TextInputProps & { label?: string; helper?: string; error?: string | null; valid?: boolean; containerStyle?: StyleProp<ViewStyle> };
const CONTAINER_KEYS = ["flex","flexGrow","flexShrink","flexBasis","width","minWidth","maxWidth","alignSelf","margin","marginTop","marginBottom","marginLeft","marginRight","marginHorizontal","marginVertical","position","top","bottom","left","right"] as const;

/** Real Tamagui Input + Label: glass field, emerald focus ring,
 *  error/success states with icon + words. Same props/testIDs. */
export function TextField({ label, helper, error, valid, containerStyle, style, editable = true, placeholderTextColor, accessibilityLabel, placeholder, ...rest }: Props) {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle & ViewStyle;
  const containerFromStyle: ViewStyle = {};
  for (const key of CONTAINER_KEYS) if (flat[key] != null) (containerFromStyle as Record<string, unknown>)[key] = flat[key];
  const border = error ? colors.error : valid ? colors.success : brand.glassBorder;
  return (
    <View style={[containerFromStyle, containerStyle]}>
      {label ? <Label color={colors.textMuted} fontSize={13} fontWeight="700" mb={6}>{label}</Label> : null}
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <TamaguiInput
          {...(rest as object)}
          flex={1}
          placeholder={placeholder}
          disabled={!editable}
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityState={{ disabled: !editable }}
          placeholderTextColor={(placeholderTextColor ?? colors.textDim) as never}
          selectionColor={colors.primary as never}
          cursorColor={colors.primary as never}
          maxFontSizeMultiplier={1.35}
          height={58}
          rounded={18}
          borderWidth={1.5}
          borderColor={border}
          bg={brand.glass}
          color={colors.text}
          fontSize={16}
          px={space.lg}
          
          opacity={editable ? 1 : 0.55}
        />
        {error || valid ? (
          <View pointerEvents="none" style={{ position: "absolute", right: 14 }}>
            {error ? <AlertCircle size={icon.control} color={colors.error} /> : <CheckCircle2 size={icon.control} color={colors.success} />}
          </View>
        ) : null}
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 13, marginTop: 6 }}>{error}</Text>
        : helper ? <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 6 }}>{helper}</Text> : null}
    </View>
  );
}

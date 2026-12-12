import {
  StyleSheet,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { AlertCircle, CheckCircle2 } from "lucide-react-native";
import { HelperText, TextInput as PaperTextInput } from "react-native-paper";
import { colors, icon, space } from "@/constants/theme";

type Props = TextInputProps & {
  label?: string;
  helper?: string;
  error?: string | null;
  valid?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
};

const CONTAINER_KEYS = [
  "flex",
  "flexGrow",
  "flexShrink",
  "flexBasis",
  "width",
  "minWidth",
  "maxWidth",
  "alignSelf",
  "margin",
  "marginTop",
  "marginBottom",
  "marginLeft",
  "marginRight",
  "marginHorizontal",
  "marginVertical",
  "position",
  "top",
  "bottom",
  "left",
  "right",
] as const;

/**
 * Real Material 3 outlined text field (react-native-paper): floating
 * label, outline → primary on focus, error role + supporting text,
 * trailing state icon. Same props/testID behaviour as production;
 * caller layout keys move to the wrapper so rows never break.
 */
export function TextField({
  label,
  helper,
  error,
  valid,
  containerStyle,
  style,
  editable = true,
  placeholderTextColor,
  accessibilityLabel,
  placeholder,
  ...rest
}: Props) {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle & ViewStyle;
  const containerFromStyle: ViewStyle = {};
  for (const key of CONTAINER_KEYS) {
    if (flat[key] != null) {
      (containerFromStyle as Record<string, unknown>)[key] = flat[key];
    }
  }
  return (
    <View style={[containerFromStyle, containerStyle]}>
      <PaperTextInput
        {...rest}
        mode="outlined"
        label={label}
        placeholder={placeholder}
        editable={editable}
        error={!!error}
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ disabled: !editable }}
        placeholderTextColor={placeholderTextColor ?? colors.textDim}
        selectionColor={colors.primary}
        cursorColor={colors.primary}
        maxFontSizeMultiplier={1.35}
        outlineColor={valid && !error ? colors.success : colors.outline}
        activeOutlineColor={error ? colors.error : valid ? colors.success : colors.primary}
        outlineStyle={{ borderRadius: 12, borderWidth: 1 }}
        style={{
          backgroundColor: colors.surfaceContainerLow,
          fontSize: 16,
          minHeight: 56,
        }}
        contentStyle={{ paddingHorizontal: space.lg }}
        right={
          error || valid ? (
            <PaperTextInput.Icon
              icon={() =>
                error ? (
                  <AlertCircle size={icon.control} color={colors.error} />
                ) : (
                  <CheckCircle2 size={icon.control} color={colors.success} />
                )
              }
            />
          ) : undefined
        }
      />
      {error ? (
        <HelperText type="error" visible accessibilityLiveRegion="polite" style={{ fontSize: 13 }}>
          {error}
        </HelperText>
      ) : helper ? (
        <HelperText type="info" visible style={{ fontSize: 13, color: colors.onSurfaceVariant }}>
          {helper}
        </HelperText>
      ) : null}
    </View>
  );
}

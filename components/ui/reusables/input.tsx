import * as React from "react";
import { TextInput, type TextInputProps } from "react-native";
import { cn } from "@/lib/utils";

/**
 * React Native Reusables Input (copy-paste, owned): tall glass
 * field, emerald ring on focus (tracked in state — RN has no CSS
 * :focus), brand placeholder. Same props/testIDs as production.
 */
function Input({
  className,
  placeholderClassName,
  onFocus,
  onBlur,
  style,
  ...props
}: TextInputProps & { className?: string; placeholderClassName?: string }) {
  const [focused, setFocused] = React.useState(false);
  return (
    <TextInput
      className={cn(
        "h-[58px] rounded-[18px] border-[1.5px] bg-brand-glass px-4 text-base text-foreground",
        focused ? "border-ring shadow-lg shadow-primary/30" : "border-brand-bright/25",
        props.editable === false && "opacity-55",
        className,
      )}
      placeholderClassName={cn("text-muted-foreground/70", placeholderClassName)}
      selectionColor="#2EE6A8"
      cursorColor="#2EE6A8"
      maxFontSizeMultiplier={1.35}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      style={style}
      {...props}
    />
  );
}

export { Input };

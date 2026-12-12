import * as React from "react";
import { Text as RNText, type TextProps as RNTextProps } from "react-native";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * React Native Reusables Text (copy-paste, owned) — shadcn type
 * variants restyled to the Workman brand via Tailwind tokens.
 */
const textVariants = cva("text-foreground", {
  variants: {
    variant: {
      default: "text-base",
      h1: "text-4xl font-extrabold tracking-tight",
      h2: "text-3xl font-bold tracking-tight",
      h3: "text-2xl font-bold tracking-tight",
      h4: "text-xl font-bold tracking-tight",
      p: "text-base leading-6",
      blockquote: "text-base italic",
      code: "text-sm font-mono",
      lead: "text-xl text-muted-foreground",
      large: "text-lg font-bold",
      small: "text-sm font-medium leading-none",
      muted: "text-sm text-muted-foreground",
    },
  },
  defaultVariants: { variant: "default" },
});

const TextClassContext = React.createContext<string | undefined>(undefined);

type TextProps = RNTextProps & VariantProps<typeof textVariants> & { className?: string };

function Text({ className, variant, ...props }: TextProps) {
  const textClass = React.useContext(TextClassContext);
  return (
    <RNText className={cn(textVariants({ variant }), textClass, className)} {...props} />
  );
}

export { Text, TextClassContext, textVariants };
export type { TextProps };

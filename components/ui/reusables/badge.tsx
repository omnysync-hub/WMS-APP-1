import * as React from "react";
import { View, type ViewProps } from "react-native";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { TextClassContext } from "@/components/ui/reusables/text";

/**
 * React Native Reusables Badge (copy-paste, owned): shadcn variants
 * in brand dress — glowing emerald default, lime accent, glass
 * outline. Pill, dot-friendly, never colour-only (callers add icon
 * or words).
 */
const badgeVariants = cva(
  "flex-row items-center justify-center gap-1.5 self-start rounded-full border px-3 py-1",
  {
    variants: {
      variant: {
        default: "border-brand-bright/60 bg-primary shadow-md shadow-primary/40",
        secondary: "border-brand-bright/25 bg-secondary",
        destructive: "border-destructive/50 bg-destructive/20",
        outline: "border-brand-bright/30 bg-brand-glass",
        accent: "border-accent/60 bg-accent shadow-md shadow-accent/30",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

const badgeTextVariants = cva("text-xs font-extrabold tracking-wide", {
  variants: {
    variant: {
      default: "text-primary-foreground",
      secondary: "text-secondary-foreground",
      destructive: "text-destructive",
      outline: "text-foreground",
      accent: "text-accent-foreground",
    },
  },
  defaultVariants: { variant: "default" },
});

type BadgeProps = ViewProps & VariantProps<typeof badgeVariants> & { className?: string };

function Badge({ className, variant, children, ...props }: BadgeProps) {
  return (
    <TextClassContext.Provider value={badgeTextVariants({ variant })}>
      <View className={cn(badgeVariants({ variant }), className)} {...props}>
        {children}
      </View>
    </TextClassContext.Provider>
  );
}

export { Badge, badgeVariants, badgeTextVariants };
export type { BadgeProps };

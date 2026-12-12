import * as React from "react";
import * as TogglePrimitive from "@rn-primitives/toggle";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { TextClassContext } from "@/components/ui/reusables/text";

/**
 * React Native Reusables Toggle on @rn-primitives/toggle (owned) —
 * the segmented/filter-chip primitive: pressed = glowing emerald
 * pill, unpressed = glass. 48dp target for gloved field use.
 */
const toggleVariants = cva(
  "h-12 flex-row items-center justify-center gap-1.5 rounded-full border px-4 active:scale-[0.94]",
  {
    variants: {
      variant: {
        default: "border-brand-bright/25 bg-brand-glass",
        outline: "border-brand-bright/40 bg-transparent",
      },
      pressed: {
        true: "border-brand-bright bg-primary shadow-lg shadow-primary/50",
        false: "",
      },
    },
    defaultVariants: { variant: "default", pressed: false },
  },
);

const toggleTextVariants = cva("text-sm", {
  variants: {
    pressed: {
      true: "font-extrabold text-primary-foreground",
      false: "font-semibold text-muted-foreground",
    },
  },
  defaultVariants: { pressed: false },
});

type ToggleProps = TogglePrimitive.RootProps &
  VariantProps<typeof toggleVariants> & { className?: string };

function Toggle({ className, variant, pressed, children, ...props }: ToggleProps) {
  return (
    <TextClassContext.Provider value={toggleTextVariants({ pressed: !!pressed })}>
      <TogglePrimitive.Root
        pressed={pressed}
        className={cn(
          toggleVariants({ variant, pressed: !!pressed }),
          props.disabled && "opacity-45",
          className,
        )}
        {...props}
      >
        {children as React.ReactNode}
      </TogglePrimitive.Root>
    </TextClassContext.Provider>
  );
}

export { Toggle, toggleVariants, toggleTextVariants };
export type { ToggleProps };

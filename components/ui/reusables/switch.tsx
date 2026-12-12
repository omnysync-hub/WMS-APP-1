import * as SwitchPrimitive from "@rn-primitives/switch";
import { cn } from "@/lib/utils";

/**
 * React Native Reusables Switch on @rn-primitives/switch (owned).
 * No switch exists in today's technician flows — shipped as kit
 * completeness, ready for the first settings toggle.
 */
function Switch({
  className,
  checked,
  ...props
}: SwitchPrimitive.RootProps & { className?: string }) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      className={cn(
        "h-8 w-[52px] shrink-0 flex-row items-center rounded-full border px-0.5",
        checked
          ? "justify-end border-brand-bright/70 bg-primary shadow-md shadow-primary/50"
          : "justify-start border-brand-bright/25 bg-secondary",
        props.disabled && "opacity-45",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          "h-6 w-6 rounded-full shadow",
          checked ? "bg-primary-foreground" : "bg-muted-foreground",
        )}
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };

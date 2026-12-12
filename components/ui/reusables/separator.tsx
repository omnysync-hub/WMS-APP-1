import * as SeparatorPrimitive from "@rn-primitives/separator";
import { cn } from "@/lib/utils";

/** React Native Reusables Separator on @rn-primitives/separator. */
function Separator({
  className,
  orientation = "horizontal",
  decorative = true,
  ...props
}: SeparatorPrimitive.RootProps & { className?: string }) {
  return (
    <SeparatorPrimitive.Root
      decorative={decorative}
      orientation={orientation}
      className={cn(
        "shrink-0 bg-brand-bright/20",
        orientation === "horizontal" ? "h-px w-full" : "h-full w-px",
        className,
      )}
      {...props}
    />
  );
}

export { Separator };

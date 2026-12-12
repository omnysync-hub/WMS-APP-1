import * as LabelPrimitive from "@rn-primitives/label";
import { cn } from "@/lib/utils";

/** React Native Reusables Label on @rn-primitives/label (owned). */
function Label({
  className,
  ...props
}: LabelPrimitive.RootProps & { className?: string }) {
  return (
    <LabelPrimitive.Root className={cn("flex-row items-center gap-2", className)} {...props} />
  );
}

export { Label };

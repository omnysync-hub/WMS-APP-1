import * as ProgressPrimitive from "@rn-primitives/progress";
import { cn } from "@/lib/utils";

/**
 * React Native Reusables Progress on @rn-primitives/progress
 * (owned): emerald indicator with lime tip glow on a deep track.
 */
function Progress({
  className,
  indicatorClassName,
  value,
  ...props
}: ProgressPrimitive.RootProps & { className?: string; indicatorClassName?: string }) {
  return (
    <ProgressPrimitive.Root
      className={cn("relative h-2 w-full overflow-hidden rounded-full bg-secondary", className)}
      value={value}
      {...props}
    >
      <ProgressPrimitive.Indicator
        className={cn("h-full rounded-full bg-primary shadow-md shadow-primary/60", indicatorClassName)}
        style={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%` }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };

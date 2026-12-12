import * as CheckboxPrimitive from "@rn-primitives/checkbox";
import { Check } from "lucide-react-native";
import { cn } from "@/lib/utils";

/**
 * React Native Reusables Checkbox on @rn-primitives/checkbox
 * (owned). No checkbox exists in today's flows — kit completeness.
 */
function Checkbox({
  className,
  checked,
  ...props
}: CheckboxPrimitive.RootProps & { className?: string }) {
  return (
    <CheckboxPrimitive.Root
      checked={checked}
      className={cn(
        "h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border",
        checked
          ? "border-brand-bright bg-primary shadow-md shadow-primary/40"
          : "border-brand-bright/40 bg-brand-glass",
        props.disabled && "opacity-45",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="items-center justify-center">
        <Check size={16} color="#032117" strokeWidth={3.5} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };

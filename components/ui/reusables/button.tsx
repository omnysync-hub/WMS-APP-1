import * as React from "react";
import { Pressable, type PressableProps } from "react-native";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { TextClassContext } from "@/components/ui/reusables/text";

/**
 * React Native Reusables Button (copy-paste, owned). shadcn variant
 * grammar (default/destructive/outline/secondary/ghost/link ×
 * default/sm/lg/icon) dressed in Workman emerald: glowing primary,
 * glass outline, springy active scale via NativeWind `active:`.
 */
const buttonVariants = cva(
  "group flex-row items-center justify-center gap-2 rounded-full active:scale-[0.965] disabled:opacity-45",
  {
    variants: {
      variant: {
        default: "bg-primary shadow-lg shadow-primary/50",
        destructive: "bg-destructive shadow-lg shadow-destructive/40",
        outline: "border border-brand-bright/25 bg-brand-glass",
        secondary: "bg-secondary border border-brand-bright/15",
        ghost: "bg-transparent",
        link: "bg-transparent",
      },
      size: {
        default: "h-[52px] px-6",
        sm: "h-11 px-4",
        lg: "h-[62px] px-8",
        icon: "h-14 w-14",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

const buttonTextVariants = cva("text-base font-extrabold", {
  variants: {
    variant: {
      default: "text-primary-foreground",
      destructive: "text-destructive-foreground",
      outline: "text-foreground",
      secondary: "text-secondary-foreground",
      ghost: "text-primary",
      link: "text-primary underline",
    },
    size: {
      default: "text-base",
      sm: "text-sm",
      lg: "text-[17px]",
      icon: "text-base",
    },
  },
  defaultVariants: { variant: "default", size: "default" },
});

type ButtonProps = PressableProps &
  VariantProps<typeof buttonVariants> & { className?: string };

function Button({ className, variant, size, children, ...props }: ButtonProps) {
  return (
    <TextClassContext.Provider value={buttonTextVariants({ variant, size })}>
      <Pressable
        role="button"
        className={cn(props.disabled && "opacity-45", buttonVariants({ variant, size }), className)}
        {...props}
      >
        {children as React.ReactNode}
      </Pressable>
    </TextClassContext.Provider>
  );
}

export { Button, buttonVariants, buttonTextVariants };
export type { ButtonProps };

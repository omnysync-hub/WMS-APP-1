import * as React from "react";
import { View, type ViewProps } from "react-native";
import * as TabsPrimitive from "@rn-primitives/tabs";
import { cn } from "@/lib/utils";
import { TextClassContext } from "@/components/ui/reusables/text";

/**
 * React Native Reusables Tabs on @rn-primitives/tabs (owned):
 * shadcn segmented control — deep glass track, glowing emerald
 * active trigger. Filter chips in today's flows use Toggle (same
 * segmented language); Tabs ships for the first true tab set.
 */
function Tabs({ className, ...props }: TabsPrimitive.RootProps & { className?: string }) {
  return <TabsPrimitive.Root className={cn("flex-col gap-2", className)} {...props} />;
}

function TabsList({ className, ...props }: TabsPrimitive.ListProps & { className?: string }) {
  return (
    <TabsPrimitive.List
      className={cn(
        "h-12 flex-row items-center justify-center gap-1 rounded-full border border-brand-bright/20 bg-brand-glass p-1",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({
  className,
  value,
  children,
  ...props
}: TabsPrimitive.TriggerProps & { className?: string }) {
  const root = TabsPrimitive.useRootContext();
  const active = root.value === value;
  return (
    <TextClassContext.Provider
      value={cn("text-sm font-extrabold", active ? "text-primary-foreground" : "text-muted-foreground")}
    >
      <TabsPrimitive.Trigger
        value={value}
        className={cn(
          "h-10 flex-1 flex-row items-center justify-center gap-1.5 rounded-full px-3 active:scale-[0.96]",
          active && "bg-primary shadow-md shadow-primary/50",
          props.disabled && "opacity-45",
          className,
        )}
        {...props}
      >
        {children as React.ReactNode}
      </TabsPrimitive.Trigger>
    </TextClassContext.Provider>
  );
}

function TabsContent({
  className,
  ...props
}: TabsPrimitive.ContentProps & { className?: string }) {
  return <TabsPrimitive.Content className={cn("flex-1", className)} {...props} />;
}

export { Tabs, TabsList, TabsTrigger, TabsContent };

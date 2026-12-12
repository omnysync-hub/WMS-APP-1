import * as React from "react";
import { View, type ViewProps } from "react-native";
import { cn } from "@/lib/utils";
import { Text } from "@/components/ui/reusables/text";

/**
 * React Native Reusables Card (copy-paste, owned): obsidian glass
 * board, lit emerald hairline, asymmetric cut corner (26/26/26/10)
 * — the brand shape — with shadcn CardHeader/Title/Description/
 * Content/Footer slots.
 */
function Card({ className, style, ...props }: ViewProps & { className?: string }) {
  return (
    <View
      className={cn(
        "border border-brand-bright/20 bg-card shadow-lg shadow-black/40",
        className,
      )}
      style={[
        {
          borderTopLeftRadius: 26,
          borderTopRightRadius: 26,
          borderBottomRightRadius: 26,
          borderBottomLeftRadius: 10,
        },
        style,
      ]}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: ViewProps & { className?: string }) {
  return <View className={cn("flex-col gap-1.5 p-5 pb-0", className)} {...props} />;
}

function CardTitle({ className, ...props }: React.ComponentProps<typeof Text>) {
  return <Text variant="h4" className={cn("text-card-foreground", className)} {...props} />;
}

function CardDescription({ className, ...props }: React.ComponentProps<typeof Text>) {
  return <Text variant="muted" className={className} {...props} />;
}

function CardContent({ className, ...props }: ViewProps & { className?: string }) {
  return <View className={cn("p-5", className)} {...props} />;
}

function CardFooter({ className, ...props }: ViewProps & { className?: string }) {
  return <View className={cn("flex-row items-center p-5 pt-0", className)} {...props} />;
}

export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter };

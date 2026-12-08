import React from "react";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Bike, Wrench, RotateCcw, User, Gauge } from "lucide-react-native";

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  // Grow the tab bar by the device's bottom inset so it clears the system
  // navigation / gesture area on every phone (52 = original content zone,
  // 60 total − 8 bottom padding; zero-inset devices render as before).
  const tabBarBottomPad = Math.max(insets.bottom, 8);
  return (
    <Tabs
      screenOptions={{
        tabBarStyle: {
          backgroundColor: "#121215",
          borderTopColor: "#27272A",
          height: 52 + tabBarBottomPad,
          paddingBottom: tabBarBottomPad,
          paddingTop: 6,
        },
        tabBarActiveTintColor: "#F59E0B",
        tabBarInactiveTintColor: "#71717A",
        headerStyle: { backgroundColor: "#121215" },
        headerTintColor: "#FFFFFF",
        headerTitleStyle: { fontWeight: "bold" },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "My Jobs",
          tabBarLabel: "Jobs",
          tabBarIcon: ({ color, size }) => <Bike color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="tools"
        options={{
          title: "Workshop Tools",
          tabBarLabel: "Tools",
          tabBarIcon: ({ color, size }) => <Wrench color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="scrap"
        options={{
          title: "Scrap & Parts",
          tabBarLabel: "Scrap",
          tabBarIcon: ({ color, size }) => <RotateCcw color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="meter"
        options={{
          title: "Bike Meter Readings",
          tabBarLabel: "Meter",
          tabBarIcon: ({ color, size }) => <Gauge color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Mechanic Profile",
          tabBarLabel: "Profile",
          tabBarIcon: ({ color, size }) => <User color={color} size={size} />,
        }}
      />
    </Tabs>
  );
}

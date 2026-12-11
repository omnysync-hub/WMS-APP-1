import { View, type ViewProps } from "react-native";
import { card } from "@/constants/theme";

export function Card({ style, ...rest }: ViewProps) {
  return (
    <View
      style={[
        // Shared board treatment (theme `card`): lighter fill + stronger
        // outline so panels read clearly on the dark background.
        card,
        style,
      ]}
      {...rest}
    />
  );
}

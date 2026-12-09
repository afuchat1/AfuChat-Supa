import React from "react";
import { Platform, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";

type AuthContentProps = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

export default function AuthContent({ children, style }: AuthContentProps) {
  const { width } = useWindowDimensions();
  const desktopWeb = Platform.OS === "web" && width >= 1024;
  return <View style={[styles.content, desktopWeb && styles.contentDesktop, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  content: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  contentDesktop: {
    maxWidth: 600,
  },
});

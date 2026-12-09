import React from "react";
import { StyleProp, StyleSheet, Text, TextStyle } from "react-native";

type Props = {
  userId?: string | null;
  name: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
};

const styles = StyleSheet.create({
  emphasizedName: { fontFamily: "Inter_700Bold" },
});

export default function UserName({ name, style, numberOfLines }: Props) {
  return (
    <Text
      style={[style, styles.emphasizedName]}
      numberOfLines={numberOfLines}
    >
      {name}
    </Text>
  );
}

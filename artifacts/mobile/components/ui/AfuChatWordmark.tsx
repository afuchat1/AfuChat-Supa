import React from "react";
import { Text, type TextProps } from "react-native";
import { AFUCHAT_BRAND_NAME } from "@/lib/brandName";

type AfuChatWordmarkProps = Omit<TextProps, "children">;

export default function AfuChatWordmark({
  style,
  ...props
}: AfuChatWordmarkProps) {
  return (
    <Text {...props} style={style}>
      {AFUCHAT_BRAND_NAME}
    </Text>
  );
}

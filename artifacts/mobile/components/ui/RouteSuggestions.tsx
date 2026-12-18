/**
 * RouteSuggestions — the `/` autocomplete row under a composer.
 *
 * While a draft ends with `/` and some letters, this lists the pages of ours
 * whose route name matches, so the writer can pick the exact page instead of
 * guessing it. Only public pages are offered (see lib/publicRoutes).
 */
import React from "react";
import { ScrollView, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { inkOn } from "@/lib/contrastInk";
import { searchPublicRoutes } from "@/lib/publicRoutes";

export default function RouteSuggestions({
  query,
  onPick,
}: {
  /** What was typed after the slash ("" right after typing `/`). */
  query: string;
  onPick: (path: string) => void;
}) {
  const { colors } = useTheme();
  // A bare `/` is not a request for help — wait until the writer types a
  // keyword after it before offering pages.
  if (!query.trim()) return null;
  const routes = searchPublicRoutes(query);
  if (!routes.length) return null;
  const ink = inkOn(colors.accent);

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      style={{ maxHeight: 52, borderTopColor: colors.border, backgroundColor: colors.surface }}
      contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 7, gap: 8, flexDirection: "row" }}
    >
      {routes.map((route) => (
        <TouchableOpacity
          key={route.path}
          onPress={() => onPick(route.path)}
          activeOpacity={0.7}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            backgroundColor: colors.accent,
            borderRadius: 16,
            paddingHorizontal: 10,
            paddingVertical: 4,
          }}
        >
          <Ionicons name="link" size={12} color={ink} />
          <Text style={{ fontSize: 13, fontFamily: "Inter_600SemiBold", color: ink }}>
            {route.label}
          </Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";

/**
 * The search assistant card.
 *
 * It sits above the plain search results and adds what the result list cannot
 * know: a direct answer to a question, a short "how to" for a platform feature,
 * and refined follow-up searches. Every string it shows comes from the
 * assistant itself, so it never introduces untranslated UI copy.
 *
 * It renders nothing when there is nothing useful to add, which is also the
 * state when the user's shared AI allowance is spent — search keeps working,
 * just with plain results.
 */
export type SearchAssistantInsight = {
  summary?: string;
  directAnswer?: string;
  actions?: string[];
  suggestions?: string[];
  navigateTo?: string;
  navigateLabel?: string;
};

export function SearchAssistantCard({
  insight,
  onSuggestion,
  onNavigate,
}: {
  insight: SearchAssistantInsight;
  onSuggestion: (term: string) => void;
  onNavigate: (route: string) => void;
}) {
  const { colors } = useTheme();

  const answer = (insight.directAnswer || insight.summary || "").trim();
  const steps = (insight.actions || []).filter((step) => !!step && step.trim().length > 0).slice(0, 3);
  const suggestions = (insight.suggestions || []).filter((term) => !!term && term.trim().length > 0).slice(0, 4);
  const destination = insight.navigateTo && insight.navigateLabel
    ? { route: insight.navigateTo, label: insight.navigateLabel }
    : null;

  if (!answer && steps.length === 0 && suggestions.length === 0 && !destination) return null;

  const chipStyle = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  };

  return (
    <View
      testID="search-assistant-card"
      style={{
        marginHorizontal: 12,
        marginTop: 12,
        marginBottom: 4,
        padding: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
      }}
    >
      {!!answer && (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <Ionicons name="sparkles" size={15} color={colors.accent} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, color: colors.text, fontSize: 14, lineHeight: 20 }}>
            {answer}
          </Text>
        </View>
      )}

      {steps.length > 0 && (
        <View style={{ marginTop: 10, gap: 6 }}>
          {steps.map((step) => (
            <View key={step} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <Text style={{ color: colors.accent, fontSize: 13, lineHeight: 19 }}>•</Text>
              <Text style={{ flex: 1, color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>
                {step}
              </Text>
            </View>
          ))}
        </View>
      )}

      {(destination || suggestions.length > 0) && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          {destination && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={destination.label}
              onPress={() => onNavigate(destination.route)}
              style={chipStyle}
            >
              <Ionicons name="arrow-forward" size={12} color={colors.accent} />
              <Text style={{ color: colors.accent, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>
                {destination.label}
              </Text>
            </TouchableOpacity>
          )}
          {suggestions.map((term) => (
            <TouchableOpacity
              key={term}
              accessibilityRole="button"
              accessibilityLabel={term}
              onPress={() => onSuggestion(term)}
              style={chipStyle}
            >
              <Ionicons name="search" size={12} color={colors.accent} />
              <Text style={{ color: colors.accent, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>
                {term}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

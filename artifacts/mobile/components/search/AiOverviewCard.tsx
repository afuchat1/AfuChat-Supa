import React, { useState } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "@/context/LanguageContext";
import { AiOverviewFollowUp } from "@/components/search/AiOverviewFollowUp";

/**
 * The search "AI Overview" card.
 *
 * It replaces the older, flatter assistant card above the plain results and
 * groups everything the search assistant knows into one Google-style overview:
 * a short prose answer, the words the results actually matched, a "Key
 * Details" list where every bullet starts with a bold lead-in, and a
 * "Show more" expander for the remainder.
 *
 * Everything the assistant itself produced (answer, details, suggestions) is
 * already written for the selected language by the AI, so only the card
 * chrome goes through `t()`.
 */
export type AiOverviewDetail = { lead: string; detail: string };

export type AiOverviewInsight = {
  summary?: string;
  directAnswer?: string;
  keyDetails?: AiOverviewDetail[];
  differentWords?: string[];
  actions?: string[];
  suggestions?: string[];
  navigateTo?: string;
  navigateLabel?: string;
};

/** How many key details stay visible before the expander takes over. */
const VISIBLE_DETAILS = 3;

export function AiOverviewCard({
  insight,
  query,
  searchSummary,
  onSuggestion,
  onNavigate,
  onQuotaSpent,
}: {
  insight: AiOverviewInsight;
  /** The search this overview answers; the follow-up thread is scoped to it. */
  query: string;
  /** One-line summary of the real search results, grounding follow-up answers. */
  searchSummary?: string;
  onSuggestion: (term: string) => void;
  onNavigate: (route: string) => void;
  /** Called after a follow-up spends an AI action, so the allowance refreshes. */
  onQuotaSpent?: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);

  const answer = (insight.directAnswer || insight.summary || "").trim();
  const differentWords = (insight.differentWords || [])
    .map((word) => word.trim())
    .filter(Boolean)
    .slice(0, 4);
  // Prefer the assistant's structured details; older insights only carry
  // plain steps, which still render correctly with an empty lead-in.
  const details: AiOverviewDetail[] = (insight.keyDetails && insight.keyDetails.length > 0
    ? insight.keyDetails
    : (insight.actions || []).map((action) => ({ lead: "", detail: action }))
  )
    .filter((item) => !!item && typeof item.detail === "string" && item.detail.trim().length > 0)
    .slice(0, 6);
  const suggestions = (insight.suggestions || []).filter((term) => !!term && term.trim().length > 0).slice(0, 4);
  const destination = insight.navigateTo && insight.navigateLabel
    ? { route: insight.navigateTo, label: insight.navigateLabel }
    : null;

  if (!answer && details.length === 0 && differentWords.length === 0 && suggestions.length === 0 && !destination) {
    return null;
  }

  // The overview expands the way Google's does: a long answer collapses to a
  // few lines and the extra key details stay folded behind "Show more". Short
  // overviews stay fully open.
  const answerIsLong = answer.length > 220;
  const hasOverflow = answerIsLong || details.length > VISIBLE_DETAILS;
  const collapsed = hasOverflow && !expanded;
  const visibleDetails = collapsed ? details.slice(0, VISIBLE_DETAILS) : details;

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
      testID="search-ai-overview-card"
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
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 10 }}>
        <Ionicons name="sparkles" size={15} color={colors.accent} />
        <Text style={{ color: colors.text, fontSize: 14, fontFamily: "Inter_700Bold" }}>
          {t("AI Overview")}
        </Text>
      </View>

      {!!answer && (
        <Text
          numberOfLines={collapsed && answerIsLong ? 4 : undefined}
          style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}
        >
          {answer}
        </Text>
      )}

      {differentWords.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 10 }}>
          <Ionicons name="swap-horizontal-outline" size={12} color={colors.textMuted} />
          {differentWords.map((word) => (
            <View
              key={word}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 999,
                backgroundColor: colors.accent + "14",
              }}
            >
              <Text style={{ color: colors.accent, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>
                {word}
              </Text>
            </View>
          ))}
        </View>
      )}

      {visibleDetails.length > 0 && (
        <View style={{ marginTop: 12, gap: 8 }}>
          <Text style={{ color: colors.textSecondary, fontSize: 12, fontFamily: "Inter_700Bold", letterSpacing: 0.2 }}>
            {t("Key Details")}
          </Text>
          {visibleDetails.map((item, index) => (
            <View key={`${item.lead}-${index}`} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <Text style={{ color: colors.accent, fontSize: 13, lineHeight: 19 }}>•</Text>
              <Text style={{ flex: 1, color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>
                {!!item.lead && item.lead.trim() && (
                  <Text style={{ color: colors.text, fontFamily: "Inter_700Bold" }}>
                    {item.lead.trim()}:{" "}
                  </Text>
                )}
                {item.detail.trim()}
              </Text>
            </View>
          ))}
        </View>
      )}

      {hasOverflow && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={expanded ? t("Show less") : t("Show more")}
          onPress={() => setExpanded((value) => !value)}
          style={{ alignSelf: "flex-start", marginTop: 10, paddingVertical: 4 }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <Text style={{ color: colors.accent, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>
              {expanded ? t("Show less") : t("Show more")}
            </Text>
            <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={13} color={colors.accent} />
          </View>
        </TouchableOpacity>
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

      {!!query.trim() && (
        <AiOverviewFollowUp
          key={query.trim()}
          query={query.trim()}
          overview={answer}
          details={details}
          searchSummary={searchSummary}
          onQuotaSpent={onQuotaSpent}
        />
      )}
    </View>
  );
}

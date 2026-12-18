import React from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "@/context/LanguageContext";
import type { AiBudget } from "@/lib/featureUsage";

// The app's real plan/upgrade screen — the same route the allowance notice uses.
const UPGRADE_ROUTE = "/premium";

/**
 * The AI Overview once the shared daily AI allowance is spent.
 *
 * The overview does not disappear when the allowance runs out: the card keeps
 * its place above the results with the answer blurred behind a lock, so a
 * search never looks like the assistant simply stopped working. The card shows
 * the usage that spent the allowance (used of limit, plus a meter) and the
 * upgrade path, because the next overview only becomes readable when the
 * allowance resets or the plan grows.
 */
export function AiOverviewLockedCard({ budget }: { budget: AiBudget }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const router = useRouter();

  const limit = Number.isFinite(budget.limit) ? Math.max(1, budget.limit) : 0;
  const used = Math.max(0, Math.min(budget.used, limit));
  const remainingRatio = limit > 0 ? Math.max(0, Math.min(1, budget.remaining / limit)) : 0;
  // `t()` only interpolates once a translation exists, so the two counts are
  // filled in here — every language keeps its own word order around them.
  const usageLine = t("{{used}} of {{limit}} AI actions used today")
    .replace("{{used}}", String(used))
    .replace("{{limit}}", String(limit));
  // The answer that is held back. Web takes the CSS filter string, native takes
  // the filter list; both soften the same placeholder lines.
  const blurStyle = (Platform.OS === "web" ? { filter: "blur(4px)" } : { filter: [{ blur: 4 }] }) as any;

  return (
    <View
      testID="search-ai-overview-locked"
      style={{
        marginHorizontal: 12,
        marginTop: 10,
        marginBottom: 2,
        padding: 11,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 7 }}>
        <Ionicons name="sparkles" size={13} color={colors.accent} />
        <Text style={{ flex: 1, color: colors.text, fontSize: 13, fontFamily: "Inter_700Bold" }}>
          {t("AI Overview")}
        </Text>
        <Ionicons name="lock-closed" size={12} color={colors.textMuted} />
      </View>

      {/* The overview this search would have had, blurred behind a lock. */}
      <View style={{ borderRadius: 10, overflow: "hidden", marginBottom: 9 }} testID="search-ai-overview-locked-blur">
        <View
          style={[{ gap: 7, paddingVertical: 6 }, blurStyle]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {[0.94, 0.88, 0.7, 0.52].map((width, index) => (
            <View
              key={`line-${index}`}
              style={{ height: 10, borderRadius: 5, width: `${width * 100}%`, backgroundColor: colors.textMuted + "59" }}
            />
          ))}
          <View style={{ marginTop: 4, gap: 7 }}>
            {[0.82, 0.66].map((width, index) => (
              <View key={`detail-${index}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.textMuted + "59" }} />
                <View style={{ height: 9, borderRadius: 5, width: `${width * 100}%`, backgroundColor: colors.textMuted + "59" }} />
              </View>
            ))}
          </View>
        </View>
        <View
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 14,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: colors.accent + "1F",
            }}
          >
            <Ionicons name="lock-closed" size={14} color={colors.accent} />
          </View>
        </View>
      </View>

      <View style={{ alignItems: "center", gap: 6 }}>
        <Text
          style={{
            color: colors.text,
            fontSize: 12,
            lineHeight: 17,
            textAlign: "center",
            fontFamily: "Inter_600SemiBold",
          }}
        >
          {t("You've used today's AI allowance. It resets tomorrow.")}
        </Text>

        {/* The usage that spent the allowance, and how much of it is gone, so
            the card explains itself instead of only blocking. */}
        <View style={{ width: "100%", maxWidth: 240, gap: 6 }}>
          <View
            style={{ height: 5, borderRadius: 3, overflow: "hidden", backgroundColor: colors.border }}
            accessibilityRole="progressbar"
          >
            <View
              style={{
                height: 5,
                borderRadius: 3,
                width: `${Math.round(remainingRatio * 100)}%`,
                backgroundColor: colors.accent,
              }}
            />
          </View>
          <Text
            testID="search-ai-overview-locked-usage"
            style={{ color: colors.textSecondary, fontSize: 11, textAlign: "center" }}
          >
            {usageLine}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => router.push(UPGRADE_ROUTE as never)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t("Upgrade for more")}
          testID="search-ai-overview-locked-upgrade"
          style={{
            marginTop: 2,
            paddingHorizontal: 14,
            paddingVertical: 6,
            borderRadius: 9,
            backgroundColor: colors.accent,
          }}
        >
          <Text style={{ color: "#FFFFFF", fontSize: 12, fontFamily: "Inter_600SemiBold" }}>
            {t("Upgrade for more")}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default AiOverviewLockedCard;

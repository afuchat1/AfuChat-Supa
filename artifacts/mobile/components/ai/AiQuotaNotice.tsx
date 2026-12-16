import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useLanguage } from "@/context/LanguageContext";
import { useTheme } from "@/hooks/useTheme";
import type { AiBudget } from "@/lib/featureUsage";

// The app's real plan/upgrade screen — the same route every other screen
// (me, settings, channel create, company pages) sends users to.
const UPGRADE_ROUTE = "/premium";

/**
 * Compact notice about the user's shared daily AI allowance.
 *
 * Two states, driven purely by the budget passed in:
 *  - NEAR-LIMIT: `remaining > 0` and `remaining <= max(1, ceil(limit * 0.2))`
 *    (finite limits only) — "N AI actions left today" + a subtle upgrade link.
 *  - EXHAUSTED: `remaining <= 0` — the allowance is used up until tomorrow,
 *    with a primary "Upgrade for more" button.
 *
 * Unlimited plans (infinite limit) render nothing.
 */
export function AiQuotaNotice({ budget }: { budget: AiBudget }) {
  const { colors } = useTheme();
  const { t, tp } = useLanguage();
  const router = useRouter();

  const { limit, remaining } = budget;
  // Unlimited tiers (Infinity) never see the notice.
  if (!Number.isFinite(limit)) return null;

  const openUpgrade = () => router.push(UPGRADE_ROUTE as never);

  if (remaining <= 0) {
    return (
      <View
        style={{
          marginHorizontal: 16,
          marginTop: 6,
          marginBottom: 4,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingHorizontal: 12,
          paddingVertical: 10,
          borderRadius: 14,
          backgroundColor: colors.surface,
        }}
      >
        <Ionicons name="flash" size={18} color={colors.accent} />
        <View style={{ flex: 1, gap: 8 }}>
          <Text
            style={{
              color: colors.text,
              fontSize: 13,
              lineHeight: 18,
              fontFamily: "Inter_500Medium",
            }}
          >
            {t("You've used today's AI allowance. It resets tomorrow.")}
          </Text>
          <TouchableOpacity
            onPress={openUpgrade}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t("Upgrade for more")}
            style={{
              alignSelf: "flex-start",
              paddingHorizontal: 14,
              paddingVertical: 7,
              borderRadius: 10,
              backgroundColor: colors.accent,
            }}
          >
            <Text
              style={{
                color: "#FFFFFF",
                fontSize: 13,
                fontFamily: "Inter_600SemiBold",
              }}
            >
              {t("Upgrade for more")}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // Only warn when the allowance is nearly gone.
  const nearLimitThreshold = Math.max(1, Math.ceil(limit * 0.2));
  if (remaining > nearLimitThreshold) return null;

  return (
    <View
      style={{
        marginHorizontal: 16,
        marginTop: 6,
        marginBottom: 4,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 12,
        backgroundColor: colors.surface,
      }}
    >
      <Ionicons name="information-circle" size={14} color={colors.textSecondary} />
      <Text
        style={{
          flex: 1,
          color: colors.textSecondary,
          fontSize: 12,
          fontFamily: "Inter_400Regular",
        }}
      >
        {tp("{{count}} AI action left today", "{{count}} AI actions left today", remaining)}
      </Text>
      <TouchableOpacity
        onPress={openUpgrade}
        hitSlop={8}
        activeOpacity={0.7}
        accessibilityRole="link"
        accessibilityLabel={t("Upgrade")}
      >
        <Text
          style={{
            color: colors.accent,
            fontSize: 12,
            fontFamily: "Inter_600SemiBold",
          }}
        >
          {t("Upgrade")}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

export default AiQuotaNotice;

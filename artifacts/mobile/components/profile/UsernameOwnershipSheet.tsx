// ─── UsernameOwnershipSheet ──────────────────────────────────────────────────
// Small, content-first sheet shown when a purchased username on a public
// profile is tapped: what was paid, when, and the marketplace it came from.
// ─────────────────────────────────────────────────────────────────────────────

import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import SwipeableBottomSheet from "@/components/SwipeableBottomSheet";
import { useTheme } from "@/hooks/useTheme";
import { supabase } from "@/lib/supabase";
import { showToast } from "@/lib/toast";
import * as Haptics from "@/lib/haptics";

type Ownership = {
  handle: string;
  price: number | null;
  purchased_at: string | null;
  source: string | null;
};

type Props = {
  handle: string | null;
  visible: boolean;
  onClose: () => void;
};

function formatCoins(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function UsernameOwnershipSheet({ handle, visible, onClose }: Props) {
  const { colors, isDark } = useTheme();
  const [details, setDetails] = useState<Ownership | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !handle) return;
    let active = true;
    setDetails(null);
    setLoading(true);
    (async () => {
      try {
        const { data } = await supabase.rpc("get_username_ownership", { p_handle: handle });
        if (active) {
          setDetails((data as Ownership | null) ?? { handle, price: null, purchased_at: null, source: null });
        }
      } catch {
        if (active) setDetails({ handle, price: null, purchased_at: null, source: null });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [visible, handle]);

  const current = details?.handle ?? handle ?? "";
  const rows = [
    details?.price != null
      ? { icon: "wallet-outline" as const, label: "Paid", value: `${formatCoins(details.price)} ACoin` }
      : null,
    details?.purchased_at
      ? { icon: "calendar-outline" as const, label: "Bought", value: formatDate(details.purchased_at) }
      : null,
  ].filter(Boolean) as { icon: "wallet-outline" | "calendar-outline"; label: string; value: string }[];

  const handleCopy = async () => {
    if (!current) return;
    try {
      await Clipboard.setStringAsync(`@${current}`);
    } catch {
      // Clipboard permissions can be unavailable (web iframe); the toast still
      // confirms the handle the user can select manually.
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    showToast("Username copied", { type: "success" });
  };

  const openMarketplace = () => {
    onClose();
    router.push("/app/afuusernames" as any);
  };

  const hairline = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.07)";

  return (
    <SwipeableBottomSheet visible={visible} onClose={onClose} maxHeight={360} backgroundColor={colors.surface}>
      <View style={{ paddingHorizontal: 18, paddingTop: 2, paddingBottom: 16, gap: 14 }}>
        {/* Handle + copy */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text
            style={{ flex: 1, minWidth: 0, color: colors.text, fontSize: 19, fontFamily: "Inter_700Bold", letterSpacing: -0.3 }}
            numberOfLines={1}
          >
            @{current}
          </Text>
          <TouchableOpacity
            onPress={handleCopy}
            activeOpacity={0.8}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 20,
              backgroundColor: colors.accent + "18",
            }}
          >
            <Ionicons name="copy-outline" size={14} color={colors.accent} />
            <Text style={{ color: colors.accent, fontSize: 12.5, fontFamily: "Inter_600SemiBold" }}>Copy</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={{ paddingVertical: 18, alignItems: "center" }}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : (
          <>
            {rows.length > 0 && (
              <View style={{ borderRadius: 14, backgroundColor: isDark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.035)" }}>
                {rows.map((row, i) => (
                  <View
                    key={row.label}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 9,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                      borderTopColor: hairline,
                    }}
                  >
                    <Ionicons name={row.icon} size={14} color={colors.textMuted} />
                    <Text style={{ flex: 1, minWidth: 0, color: colors.textMuted, fontSize: 12.5, fontFamily: "Inter_400Regular" }}>
                      {row.label}
                    </Text>
                    <Text style={{ color: colors.text, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>{row.value}</Text>
                  </View>
                ))}
              </View>
            )}

            {!!details?.source && (
              <TouchableOpacity
                onPress={openMarketplace}
                activeOpacity={0.8}
                style={{ flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 2 }}
              >
                <Ionicons name="storefront-outline" size={14} color={colors.textMuted} />
                <Text style={{ flex: 1, minWidth: 0, color: colors.textMuted, fontSize: 12.5, fontFamily: "Inter_400Regular" }}>
                  Bought on
                </Text>
                <Text style={{ color: colors.accent, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>
                  {details.source}
                </Text>
                <Ionicons name="open-outline" size={13} color={colors.accent} />
              </TouchableOpacity>
            )}

            {rows.length === 0 && !details?.source && (
              <Text style={{ color: colors.textMuted, fontSize: 12.5, fontFamily: "Inter_400Regular" }}>
                Owned on AfuChat
              </Text>
            )}
          </>
        )}
      </View>
    </SwipeableBottomSheet>
  );
}

// ─── UsernameOwnershipSheet ──────────────────────────────────────────────────
// Focused sheet shown when a collectible (marketplace-purchased) username is
// tapped on a public profile: what was paid, when, and the marketplace it came
// from. Free handles never open this sheet — they copy instead.
// ─────────────────────────────────────────────────────────────────────────────

import React, { useEffect, useState } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import SwipeableBottomSheet from "@/components/SwipeableBottomSheet";
import { Avatar } from "@/components/ui/Avatar";
import { useTheme } from "@/hooks/useTheme";
import { supabase } from "@/lib/supabase";
import { getProfileUrl } from "@/lib/share";
import { showToast } from "@/lib/toast";
import * as Haptics from "@/lib/haptics";

type Ownership = {
  handle: string;
  price: number | null;
  purchased_at: string | null;
  source: string | null;
};

type Owner = {
  display_name: string | null;
  avatar_url: string | null;
};

type Props = {
  handle: string | null;
  visible: boolean;
  owner?: Owner | null;
  onClose: () => void;
};

function formatCoins(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  const day = date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${day}, ${time}`;
}

export function UsernameOwnershipSheet({ handle, visible, owner, onClose }: Props) {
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
  const marketplace = details?.source ?? "Afu Usernames";
  const purchased = details?.price != null;

  const profileLink = current ? getProfileUrl(current) : "";

  const detailRows = purchased
    ? [
        { label: "Price paid", value: `${formatCoins(details!.price!)} ACoin` },
        { label: "Purchased", value: details?.purchased_at ? formatDateTime(details.purchased_at) : "Earlier date" },
        { label: "Marketplace", value: marketplace },
      ]
    : [];

  const handleCopy = async () => {
    if (!profileLink) return;
    try {
      await Clipboard.setStringAsync(profileLink);
    } catch {
      // Clipboard permissions can be unavailable (web iframe); the toast still
      // confirms the link the user can select manually.
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    showToast("Profile link copied", { type: "success" });
  };

  const openMarketplace = () => {
    onClose();
    router.push("/app/afuusernames" as any);
  };

  const subtleBg = isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.045)";

  return (
    <SwipeableBottomSheet visible={visible} onClose={onClose} maxHeight={480} backgroundColor={colors.surface}>
      <View style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20, alignItems: "center" }}>
        {/* Collectible mark */}
        <View
          style={{
            width: 60,
            height: 60,
            borderRadius: 30,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.accent + "1A",
            marginBottom: 12,
          }}
        >
          <Ionicons name="at" size={32} color={colors.accent} />
        </View>

        <Text
          style={{
            color: colors.text,
            fontSize: 21,
            fontFamily: "Inter_700Bold",
            letterSpacing: -0.3,
            textAlign: "center",
          }}
          numberOfLines={1}
        >
          @{current}
        </Text>

        <Text
          style={{
            marginTop: 6,
            color: colors.textSecondary,
            fontSize: 13.5,
            lineHeight: 19,
            fontFamily: "Inter_500Medium",
            textAlign: "center",
          }}
        >
          {purchased ? "Collectible username owned by" : "Username owned by"}
        </Text>

        {!!owner?.display_name && (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              marginTop: 10,
              paddingLeft: 4,
              paddingRight: 12,
              paddingVertical: 4,
              borderRadius: 999,
              backgroundColor: subtleBg,
            }}
          >
            <Avatar uri={owner.avatar_url ?? undefined} name={owner.display_name} size={24} />
            <Text
              style={{ color: colors.text, fontSize: 13.5, fontFamily: "Inter_600SemiBold" }}
              numberOfLines={1}
            >
              {owner.display_name}
            </Text>
          </View>
        )}

        {loading ? (
          <View style={{ paddingVertical: 28 }}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : (
          <>
            {detailRows.length > 0 ? (
              <View
                style={{
                  marginTop: 16,
                  alignSelf: "stretch",
                  borderRadius: 18,
                  backgroundColor: subtleBg,
                  paddingHorizontal: 14,
                  paddingVertical: 2,
                }}
              >
                {detailRows.map((row, index) => (
                  <View
                    key={row.label}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      paddingVertical: 11,
                      borderTopWidth: index === 0 ? 0 : 0.5,
                      borderTopColor: isDark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.08)",
                    }}
                  >
                    <Text
                      style={{
                        color: colors.textSecondary,
                        fontSize: 13.5,
                        fontFamily: "Inter_500Medium",
                      }}
                    >
                      {row.label}
                    </Text>
                    <Text
                      style={{
                        flexShrink: 1,
                        textAlign: "right",
                        color: colors.text,
                        fontSize: 14,
                        fontFamily: "Inter_600SemiBold",
                      }}
                      numberOfLines={1}
                    >
                      {row.value}
                    </Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text
                style={{
                  marginTop: 16,
                  color: colors.textSecondary,
                  fontSize: 13.5,
                  lineHeight: 19,
                  fontFamily: "Inter_500Medium",
                  textAlign: "center",
                }}
              >
                This username is owned on AfuChat.
              </Text>
            )}

            <TouchableOpacity
              onPress={openMarketplace}
              activeOpacity={0.9}
              style={{
                marginTop: 18,
                alignSelf: "stretch",
                height: 50,
                borderRadius: 999,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                backgroundColor: colors.accent,
              }}
            >
              <Ionicons name="storefront-outline" size={17} color="#fff" />
              <Text style={{ color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" }}>
                View in marketplace
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleCopy}
              activeOpacity={0.9}
              style={{
                marginTop: 10,
                alignSelf: "stretch",
                height: 50,
                borderRadius: 999,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                backgroundColor: subtleBg,
              }}
            >
              <Ionicons name="link-outline" size={17} color={colors.text} />
              <Text style={{ color: colors.text, fontSize: 15, fontFamily: "Inter_600SemiBold" }}>
                Copy profile link
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </SwipeableBottomSheet>
  );
}

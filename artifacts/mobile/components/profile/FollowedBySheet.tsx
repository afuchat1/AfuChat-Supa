// ─── FollowedBySheet ────────────────────────────────────────────────────────
// Detail view opened from the tiny avatar stack beside a profile's name: the
// people you follow who also follow this account. Tapping a row opens their
// profile; the footer hands off to the full followers list.
// ─────────────────────────────────────────────────────────────────────────────

import React from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import SwipeableBottomSheet from "@/components/SwipeableBottomSheet";
import { Avatar } from "@/components/ui/Avatar";
import UserName from "@/components/ui/UserName";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "@/context/LanguageContext";

export type FollowedByUser = {
  id: string;
  handle: string;
  avatar_url: string | null;
  display_name?: string | null;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  users: FollowedByUser[];
  ownerId: string;
  ownerHandle: string;
};

export function FollowedBySheet({ visible, onClose, users, ownerId, ownerHandle }: Props) {
  const { colors, accent } = useTheme();
  const { t } = useLanguage();

  const openUser = (handle: string) => {
    onClose();
    router.push(`/@${handle}` as any);
  };

  const seeAll = () => {
    onClose();
    router.push({
      pathname: "/followers",
      params: { userId: ownerId, type: "followers", ownerHandle },
    } as any);
  };

  return (
    <SwipeableBottomSheet
      visible={visible}
      onClose={onClose}
      maxHeight={520}
      backgroundColor={colors.surface}
    >
      <View style={{ paddingBottom: 20 }}>
        <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <Text style={{ color: colors.text, fontSize: 19, fontFamily: "Inter_700Bold", letterSpacing: -0.2 }}>
            {t("profile.followed_by")}
          </Text>
          <Text
            style={{
              color: colors.textMuted,
              fontSize: 12.5,
              fontFamily: "Inter_400Regular",
              marginTop: 3,
              lineHeight: 17,
            }}
          >
            {t("profile.followed_by_sub", { handle: ownerHandle })}
          </Text>
        </View>

        <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
          {users.map((u) => (
            <TouchableOpacity
              key={u.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingHorizontal: 20,
                paddingVertical: 10,
              }}
              activeOpacity={0.7}
              onPress={() => openUser(u.handle)}
            >
              <Avatar uri={u.avatar_url} name={u.handle} size={40} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <UserName
                  userId={u.id}
                  name={u.display_name || `@${u.handle}`}
                  style={{ color: colors.text, fontSize: 14, fontFamily: "Inter_600SemiBold" }}
                  numberOfLines={1}
                />
                <Text
                  style={{
                    color: colors.textSecondary,
                    fontSize: 12,
                    fontFamily: "Inter_500Medium",
                    marginTop: 1,
                  }}
                  numberOfLines={1}
                >
                  @{u.handle}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={15} color={colors.textMuted} />
            </TouchableOpacity>
          ))}
        </ScrollView>

        <TouchableOpacity
          style={{
            marginTop: 8,
            marginHorizontal: 20,
            paddingVertical: 12,
            borderRadius: 14,
            alignItems: "center",
            backgroundColor: accent + "14",
          }}
          activeOpacity={0.75}
          onPress={seeAll}
        >
          <Text style={{ color: accent, fontSize: 13.5, fontFamily: "Inter_600SemiBold" }}>
            {t("profile.see_all_followers")}
          </Text>
        </TouchableOpacity>
      </View>
    </SwipeableBottomSheet>
  );
}

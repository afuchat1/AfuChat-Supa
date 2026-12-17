import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "@/components/ui/SafeGradient";
import { GlassBackButton } from "@/components/ui/GlassBackButton";
import { AvatarFigure } from "@/components/avatar/AvatarFigure";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useTheme } from "@/hooks/useTheme";
import { showAlert } from "@/lib/alert";
import { formatCompactAmount } from "@/lib/formatCompactAmount";
import {
  AVATAR_SLOTS,
  AvatarCharacter,
  AvatarSlot,
  AvatarState,
  AvatarWearable,
  EMPTY_LOADOUT,
  RARITY_COLORS,
  equipAvatarCharacter,
  equipAvatarWearable,
  fetchAvatarCatalog,
  fetchAvatarState,
  isWearing,
  purchaseAvatarCharacter,
  purchaseAvatarWearable,
} from "@/lib/avatarStudio";

type Tab = "characters" | "wardrobe";

const GUTTER = 16;
const CARD_GAP = 10;

export default function AvatarStudioScreen() {
  const { user, refreshProfile } = useAuth();
  const { t } = useLanguage();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  const cardW = (screenW - GUTTER * 2 - CARD_GAP) / 2;

  const [characters, setCharacters] = useState<AvatarCharacter[]>([]);
  const [wearables, setWearables] = useState<AvatarWearable[]>([]);
  const [state, setState] = useState<AvatarState>({
    characterIds: [],
    wearableIds: [],
    loadout: EMPTY_LOADOUT,
    balance: 0,
  });
  const [tab, setTab] = useState<Tab>("characters");
  const [slotFilter, setSlotFilter] = useState<AvatarSlot | "all">("all");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const hairline = isDark ? "rgba(255,255,255,0.08)" : "rgba(28,22,12,0.07)";

  const load = useCallback(async () => {
    if (!user?.id) return;
    const [catalog, mine] = await Promise.all([fetchAvatarCatalog(), fetchAvatarState(user.id)]);
    setCharacters(catalog.characters);
    setWearables(catalog.wearables);
    setState(mine);
  }, [user?.id]);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, [load]);

  const wearableById = useCallback(
    (id: string | null) => (id ? wearables.find((w) => w.id === id) ?? null : null),
    [wearables],
  );

  const equippedCharacter = useMemo(
    () => characters.find((c) => c.id === state.loadout.character_id) ?? null,
    [characters, state.loadout.character_id],
  );
  const previewCharacter = equippedCharacter ?? characters[0] ?? null;

  const wornHead = wearableById(state.loadout.head_id);
  const wornOutfit = wearableById(state.loadout.outfit_id);
  const wornAccessory = wearableById(state.loadout.accessory_id);

  const figureSize = Math.min(screenW - 120, 210);

  const finishAction = useCallback(async () => {
    await load();
    refreshProfile?.();
  }, [load, refreshProfile]);

  const confirmBuy = useCallback(
    (name: string, price: number, onConfirm: () => void) => {
      if (state.balance < price) {
        showAlert(t("avatar_studio.title"), t("avatar_studio.insufficient"));
        return;
      }
      showAlert(
        t("avatar_studio.buy_title", { name }),
        t("avatar_studio.buy_body", { name, price: formatCompactAmount(price) }),
        [
          { text: t("Cancel"), style: "cancel" },
          { text: t("avatar_studio.buy"), onPress: onConfirm },
        ],
      );
    },
    [state.balance, t],
  );

  const buyCharacter = useCallback(
    (character: AvatarCharacter) => {
      confirmBuy(character.name, character.price_acoin, async () => {
        setBusyId(character.id);
        const result = await purchaseAvatarCharacter(character.id);
        setBusyId(null);
        if (!result.success) showAlert(t("avatar_studio.title"), result.message);
        await finishAction();
      });
    },
    [confirmBuy, finishAction, t],
  );

  const buyWearable = useCallback(
    (wearable: AvatarWearable) => {
      confirmBuy(wearable.name, wearable.price_acoin, async () => {
        setBusyId(wearable.id);
        const result = await purchaseAvatarWearable(wearable.id);
        setBusyId(null);
        if (!result.success) showAlert(t("avatar_studio.title"), result.message);
        await finishAction();
      });
    },
    [confirmBuy, finishAction, t],
  );

  const wearCharacter = useCallback(
    async (character: AvatarCharacter) => {
      setBusyId(character.id);
      const result = await equipAvatarCharacter(character.id);
      setBusyId(null);
      if (!result.success) showAlert(t("avatar_studio.title"), result.message);
      await finishAction();
    },
    [finishAction, t],
  );

  const toggleWearable = useCallback(
    async (wearable: AvatarWearable) => {
      setBusyId(wearable.id);
      const result = await equipAvatarWearable(wearable.id);
      setBusyId(null);
      if (!result.success) showAlert(t("avatar_studio.title"), result.message);
      await finishAction();
    },
    [finishAction, t],
  );

  const visibleWearables = useMemo(
    () => (slotFilter === "all" ? wearables : wearables.filter((w) => w.slot === slotFilter)),
    [slotFilter, wearables],
  );

  const heroRarity = equippedCharacter ? RARITY_COLORS[equippedCharacter.rarity] : colors.accent;

  const renderActionButton = (
    owned: boolean,
    equipped: boolean,
    price: number,
    onPress: () => void,
    id: string,
  ) => {
    const busy = busyId === id;
    const label = equipped
      ? t("avatar_studio.equipped")
      : owned
        ? t("avatar_studio.equip")
        : `${t("avatar_studio.buy")} · ${formatCompactAmount(price)}`;
    return (
      <TouchableOpacity
        style={[
          s.cardBtn,
          {
            backgroundColor: equipped
              ? colors.accent + "1A"
              : owned
                ? isDark
                  ? "rgba(255,255,255,0.10)"
                  : "rgba(0,0,0,0.05)"
                : colors.accent,
          },
        ]}
        onPress={onPress}
        disabled={busy || equipped}
        activeOpacity={0.85}
      >
        {busy ? (
          <ActivityIndicator size="small" color={equipped ? colors.accent : "#FFFFFF"} />
        ) : (
          <Text
            style={[s.cardBtnText, { color: equipped ? colors.accent : owned ? colors.text : "#FFFFFF" }]}
            numberOfLines={1}
          >
            {label}
          </Text>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={[s.root, { backgroundColor: colors.backgroundSecondary }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 48 }}
      >
        {/* ── Nav ─────────────────────────────────────────────────────────── */}
        <View style={[s.nav, { paddingTop: insets.top + 6 }]}>
          <GlassBackButton onPress={() => router.back()} icon="chevron-back" />
          <Text style={[s.navTitle, { color: colors.text }]} numberOfLines={1}>
            {t("avatar_studio.title")}
          </Text>
          <View
            style={[
              s.balancePill,
              { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.05)" },
            ]}
          >
            <Ionicons name="wallet-outline" size={13} color={colors.textMuted} />
            <Text style={[s.balanceText, { color: colors.text }]}>
              {formatCompactAmount(state.balance)}
            </Text>
          </View>
        </View>

        {/* ── Hero: the figure you are wearing ────────────────────────────── */}
        <LinearGradient
          colors={isDark ? ["#1C1B2B", "#101017"] : ["#EFEBFF", "#F7F4EC"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[s.hero, { borderColor: hairline }]}
        >
          <AvatarFigure
            character={equippedCharacter}
            head={wornHead}
            outfit={wornOutfit}
            accessory={wornAccessory}
            size={figureSize}
            dimmed={!equippedCharacter}
          />
          <View style={s.heroMeta}>
            <Text style={[s.heroName, { color: colors.text }]} numberOfLines={1}>
              {equippedCharacter?.name ?? t("avatar_studio.empty")}
            </Text>
            {equippedCharacter ? (
              <View style={s.heroStatusRow}>
                <Text style={[s.heroStatusLabel, { color: colors.textMuted }]}>
                  {t("avatar_studio.status")}
                </Text>
                <View
                  style={[
                    s.statusChip,
                    { backgroundColor: heroRarity + "1F", borderColor: heroRarity + "55" },
                  ]}
                >
                  <View style={[s.statusDot, { backgroundColor: heroRarity }]} />
                  <Text style={[s.statusText, { color: heroRarity }]}>
                    {equippedCharacter.status_label}
                  </Text>
                </View>
              </View>
            ) : null}
          </View>
        </LinearGradient>

        {/* ── Tabs ────────────────────────────────────────────────────────── */}
        <View
          style={[
            s.tabs,
            { backgroundColor: isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.045)" },
          ]}
        >
          {(["characters", "wardrobe"] as Tab[]).map((key) => {
            const active = tab === key;
            return (
              <TouchableOpacity
                key={key}
                style={[s.tab, active && { backgroundColor: colors.surface }]}
                onPress={() => setTab(key)}
                activeOpacity={0.9}
              >
                <Text
                  style={[s.tabText, { color: active ? colors.text : colors.textMuted }]}
                  numberOfLines={1}
                >
                  {key === "characters"
                    ? t("avatar_studio.characters")
                    : t("avatar_studio.wardrobe")}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {loading ? (
          <View style={s.loadingWrap}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : tab === "characters" ? (
          <View style={s.grid}>
            {characters.map((character) => {
              const owned = state.characterIds.includes(character.id);
              const equipped = state.loadout.character_id === character.id;
              return (
                <View
                  key={character.id}
                  style={[s.card, { width: cardW, backgroundColor: colors.surface, borderColor: hairline }]}
                >
                  <View style={s.cardFigureWrap}>
                    <AvatarFigure
                      character={character}
                      head={wornHead}
                      outfit={wornOutfit}
                      accessory={wornAccessory}
                      size={cardW - 16}
                    />
                  </View>
                  <View style={s.cardBody}>
                    <View style={s.cardTitleRow}>
                      <Text style={[s.cardName, { color: colors.text }]} numberOfLines={1}>
                        {character.name}
                      </Text>
                      <View
                        style={[s.rarityDot, { backgroundColor: RARITY_COLORS[character.rarity] }]}
                      />
                    </View>
                    <Text style={[s.cardSub, { color: colors.textMuted }]} numberOfLines={1}>
                      {character.status_label}
                    </Text>
                    {renderActionButton(
                      owned,
                      equipped,
                      character.price_acoin,
                      () => (owned ? wearCharacter(character) : buyCharacter(character)),
                      character.id,
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.slotRow}
            >
              {(["all", ...AVATAR_SLOTS] as (AvatarSlot | "all")[]).map((slot) => {
                const active = slotFilter === slot;
                const label =
                  slot === "all" ? t("avatar_studio.wardrobe") : t(`avatar_studio.slot_${slot}`);
                return (
                  <TouchableOpacity
                    key={slot}
                    onPress={() => setSlotFilter(slot)}
                    style={[
                      s.slotChip,
                      {
                        backgroundColor: active
                          ? colors.accent
                          : isDark
                            ? "rgba(255,255,255,0.07)"
                            : "rgba(0,0,0,0.045)",
                      },
                    ]}
                    activeOpacity={0.85}
                  >
                    <Text
                      style={[s.slotChipText, { color: active ? "#FFFFFF" : colors.textMuted }]}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={s.grid}>
              {visibleWearables.map((wearable) => {
                const owned = state.wearableIds.includes(wearable.id);
                const equipped = isWearing(state.loadout, wearable);
                return (
                  <View
                    key={wearable.id}
                    style={[s.card, { width: cardW, backgroundColor: colors.surface, borderColor: hairline }]}
                  >
                    <View style={s.cardFigureWrap}>
                      <AvatarFigure
                        character={previewCharacter}
                        head={wearable.slot === "head" ? wearable : wornHead}
                        outfit={wearable.slot === "outfit" ? wearable : wornOutfit}
                        accessory={wearable.slot === "accessory" ? wearable : wornAccessory}
                        size={cardW - 16}
                      />
                    </View>
                    <View style={s.cardBody}>
                      <View style={s.cardTitleRow}>
                        <Text style={[s.cardName, { color: colors.text }]} numberOfLines={1}>
                          {wearable.name}
                        </Text>
                        <View
                          style={[s.rarityDot, { backgroundColor: RARITY_COLORS[wearable.rarity] }]}
                        />
                      </View>
                      <Text style={[s.cardSub, { color: colors.textMuted }]} numberOfLines={1}>
                        {t(`avatar_studio.slot_${wearable.slot}`)}
                      </Text>
                      {renderActionButton(
                        owned,
                        equipped,
                        wearable.price_acoin,
                        () => (owned ? toggleWearable(wearable) : buyWearable(wearable)),
                        wearable.id,
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
            {visibleWearables.length === 0 ? (
              <Text style={[s.empty, { color: colors.textMuted }]}>{t("avatar_studio.empty")}</Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  nav: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: GUTTER,
    paddingBottom: 10,
  },
  navTitle: { flexGrow: 1, flexShrink: 1, fontSize: 20, fontWeight: "700", letterSpacing: -0.3 },
  balancePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  balanceText: { fontSize: 12.5, fontWeight: "700" },

  hero: {
    marginHorizontal: GUTTER,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
    alignItems: "center",
    overflow: "hidden",
  },
  heroMeta: { alignItems: "center", gap: 6, paddingBottom: 14, paddingTop: 0 },
  heroName: { fontSize: 17, fontWeight: "800", letterSpacing: -0.2 },
  heroStatusRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  heroStatusLabel: { fontSize: 11.5, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.7 },
  statusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 12, fontWeight: "700" },

  tabs: {
    flexDirection: "row",
    marginHorizontal: GUTTER,
    marginTop: 16,
    padding: 3,
    borderRadius: 14,
  },
  tab: { flexGrow: 1, flexBasis: 0, alignItems: "center", paddingVertical: 9, borderRadius: 11 },
  tabText: { fontSize: 13.5, fontWeight: "700" },

  loadingWrap: { paddingVertical: 60, alignItems: "center" },

  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: CARD_GAP,
    paddingHorizontal: GUTTER,
    paddingTop: 14,
  },
  card: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    paddingTop: 6,
  },
  cardFigureWrap: { alignItems: "center" },
  cardBody: { paddingHorizontal: 12, paddingBottom: 12, paddingTop: 4, gap: 3 },
  cardTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  cardName: { flexGrow: 1, flexShrink: 1, fontSize: 14, fontWeight: "700" },
  rarityDot: { width: 7, height: 7, borderRadius: 3.5 },
  cardSub: { fontSize: 11.5, fontWeight: "600" },
  cardBtn: {
    marginTop: 8,
    height: 34,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  cardBtnText: { fontSize: 12.5, fontWeight: "700" },

  slotRow: { flexDirection: "row", gap: 8, paddingHorizontal: GUTTER, paddingTop: 14 },
  slotChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  slotChipText: { fontSize: 12.5, fontWeight: "700" },

  empty: { textAlign: "center", fontSize: 13, paddingVertical: 32 },
});

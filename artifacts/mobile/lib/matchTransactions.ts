import { supabase } from "./supabase";

export const MATCH_PRICES = {
  GIFT: 2,
  SUPER_LIKE: 5,
  BOOST_30MIN: 50,
  FREE_SUPER_LIKES_PER_DAY: 3,
} as const;

export type GiftItem = { emoji: string; name: string; price: number };

export const GIFT_CATALOG: GiftItem[] = [
  { emoji: "🌹", name: "Rose",        price: 2  },
  { emoji: "💐", name: "Bouquet",     price: 5  },
  { emoji: "🎁", name: "Gift Box",    price: 3  },
  { emoji: "💎", name: "Diamond",     price: 20 },
  { emoji: "🍫", name: "Chocolate",   price: 2  },
  { emoji: "🦋", name: "Butterfly",   price: 4  },
  { emoji: "⭐", name: "Star",        price: 3  },
  { emoji: "🎵", name: "Music Note",  price: 2  },
  { emoji: "🌙", name: "Moon",        price: 5  },
  { emoji: "⭐", name: "Star",        price: 3  },
  { emoji: "🏆", name: "Trophy",      price: 10 },
  { emoji: "👑", name: "Crown",       price: 15 },
];

export function getGiftItem(emoji: string): GiftItem {
  return GIFT_CATALOG.find((g) => g.emoji === emoji) ?? { emoji, name: "Gift", price: MATCH_PRICES.GIFT };
}

export async function getAcoinBalance(userId: string): Promise<number> {
  const { data } = await supabase
    .from("profiles")
    .select("acoin")
    .eq("id", userId)
    .single();
  return data?.acoin ?? 0;
}

export async function deductAcoins(
  userId: string,
  amount: number,
  transactionType: string,
  metadata: Record<string, any>
): Promise<{ success: boolean; error?: string; newBalance?: number }> {
  if (amount <= 0) return { success: false, error: "Invalid amount" };

  // The debit and its ledger row are written together on the server, so two
  // taps can never both pass the balance check.
  const { data, error } = await supabase
    .rpc("spend_acoin_recorded", {
      p_amount: amount,
      p_transaction_type: transactionType,
      p_metadata: metadata ?? {},
    })
    .retry(false);

  if (error) return { success: false, error: "Failed to deduct ACoins" };

  const result = (data ?? {}) as {
    success?: boolean;
    message?: string;
    new_balance?: number;
    current_acoin?: number;
  };
  if (!result.success) {
    if (result.current_acoin !== undefined) {
      return {
        success: false,
        error: `Insufficient ACoins. You need ${amount} AC but have ${result.current_acoin} AC.`,
      };
    }
    return { success: false, error: result.message || "Failed to deduct ACoins" };
  }

  return { success: true, newBalance: result.new_balance };
}

export async function chargeMatchGift(
  userId: string,
  giftEmoji: string,
  recipientName: string,
  matchId: string,
  price?: number
): Promise<{ success: boolean; error?: string; newBalance?: number }> {
  const cost = price ?? getGiftItem(giftEmoji).price;
  return deductAcoins(userId, cost, "match_gift", {
    gift_emoji: giftEmoji,
    gift_price: cost,
    recipient_name: recipientName,
    match_id: matchId,
    description: `Sent ${giftEmoji} gift in AfuMatch`,
  });
}

export async function chargeMatchSuperLike(
  userId: string,
  targetName: string
): Promise<{ success: boolean; error?: string; newBalance?: number; wasFree?: boolean }> {
  const todayKey = new Date().toISOString().slice(0, 10);
  const { count } = await supabase
    .from("match_swipes")
    .select("id", { count: "exact", head: true })
    .eq("swiper_id", userId)
    .eq("direction", "superlike")
    .gte("created_at", `${todayKey}T00:00:00.000Z`);

  const todayCount = count ?? 0;

  if (todayCount < MATCH_PRICES.FREE_SUPER_LIKES_PER_DAY) {
    return { success: true, wasFree: true };
  }

  const result = await deductAcoins(userId, MATCH_PRICES.SUPER_LIKE, "match_super_like", {
    target_name: targetName,
    description: `Super Liked ${targetName} in AfuMatch`,
  });
  return { ...result, wasFree: false };
}

export async function chargeProfileBoost(
  userId: string
): Promise<{ success: boolean; error?: string; newBalance?: number }> {
  return deductAcoins(userId, MATCH_PRICES.BOOST_30MIN, "match_boost", {
    duration_minutes: 30,
    description: "AfuMatch profile boost (30 minutes)",
  });
}

export type ReceivedMatchGift = {
  id: string;
  match_id: string;
  sender_id: string;
  sender_name: string;
  gift_emoji: string;
  sent_at: string;
};

export async function getReceivedMatchGifts(userId: string): Promise<ReceivedMatchGift[]> {
  const { data: matches } = await supabase
    .from("match_matches")
    .select("id")
    .or(`user1_id.eq.${userId},user2_id.eq.${userId}`);

  if (!matches || matches.length === 0) return [];

  const matchIds = matches.map((m: any) => m.id);

  const { data: gifts } = await supabase
    .from("match_messages")
    .select("id, match_id, sender_id, gift_emoji, sent_at")
    .in("match_id", matchIds)
    .eq("is_gift", true)
    .neq("sender_id", userId)
    .order("sent_at", { ascending: false });

  if (!gifts || gifts.length === 0) return [];

  const senderIds = [...new Set(gifts.map((g: any) => g.sender_id))] as string[];
  const { data: profiles } = await supabase
    .from("match_profiles")
    .select("user_id, name")
    .in("user_id", senderIds);

  const nameMap: Record<string, string> = {};
  (profiles ?? []).forEach((p: any) => { nameMap[p.user_id] = p.name ?? "Someone"; });

  return gifts.map((g: any) => ({
    id: g.id,
    match_id: g.match_id,
    sender_id: g.sender_id,
    sender_name: nameMap[g.sender_id] ?? "Someone",
    gift_emoji: g.gift_emoji ?? "🎁",
    sent_at: g.sent_at,
  }));
}

/** Gifts visible on a user's public profile — only from matches the viewer is part of */
export async function getPublicProfileGifts(
  viewerId: string,
  ownerId: string
): Promise<{ id: string; sender_id: string; gift_emoji: string; sender_name: string; sent_at: string }[]> {
  const { data: match } = await supabase
    .from("match_matches")
    .select("id")
    .or(
      `and(user1_id.eq.${viewerId},user2_id.eq.${ownerId}),and(user1_id.eq.${ownerId},user2_id.eq.${viewerId})`
    )
    .maybeSingle();

  if (!match) return [];

  const { data: gifts } = await supabase
    .from("match_messages")
    .select("id, sender_id, gift_emoji, sent_at")
    .eq("match_id", match.id)
    .eq("is_gift", true)
    .neq("sender_id", ownerId)
    .order("sent_at", { ascending: false });

  if (!gifts || gifts.length === 0) return [];

  const senderIds = [...new Set(gifts.map((g: any) => g.sender_id))] as string[];
  const { data: profiles } = await supabase
    .from("match_profiles")
    .select("user_id, name")
    .in("user_id", senderIds);

  const nameMap: Record<string, string> = {};
  (profiles ?? []).forEach((p: any) => { nameMap[p.user_id] = p.name ?? "Someone"; });

  return gifts.map((g: any) => ({
    id: g.id,
    sender_id: g.sender_id,
    gift_emoji: g.gift_emoji ?? "🎁",
    sender_name: nameMap[g.sender_id] ?? "Someone",
    sent_at: g.sent_at,
  }));
}

export async function getConvertedGiftIds(userId: string): Promise<Set<string>> {
  const { data } = await supabase
    .from("acoin_transactions")
    .select("metadata")
    .eq("user_id", userId)
    .eq("transaction_type", "match_gift_conversion");

  const ids = new Set<string>();
  (data ?? []).forEach((t: any) => {
    const msgIds: string[] = t.metadata?.message_ids ?? [];
    msgIds.forEach((id) => ids.add(id));
  });
  return ids;
}

export async function sendMatchGiftFromDb(
  senderId: string,
  receiverId: string,
  giftId: string,
  giftName: string,
  giftEmoji: string,
  price: number,
  matchId: string
): Promise<{ success: boolean; error?: string; newBalance?: number }> {
  const result = await deductAcoins(senderId, price, "match_gift", {
    gift_id: giftId,
    gift_name: giftName,
    gift_emoji: giftEmoji,
    gift_price: price,
    receiver_id: receiverId,
    match_id: matchId,
    description: `Sent ${giftEmoji} ${giftName} gift in AfuMatch`,
  });

  if (!result.success) return result;

  const { data: txData } = await supabase.from("gift_transactions").insert({
    gift_id: giftId,
    sender_id: senderId,
    receiver_id: receiverId,
    xp_cost: price,
    message: null,
  }).select("id").single();

  await supabase.from("user_gifts").insert({
    user_id: receiverId,
    gift_id: giftId,
    transaction_id: txData?.id ?? null,
    acquired_at: new Date().toISOString(),
    is_pinned: false,
  });

  const { data: currentStats } = await supabase
    .from("gift_statistics")
    .select("price_multiplier, total_sent, last_sale_price")
    .eq("gift_id", giftId)
    .maybeSingle();

  const currentMultiplier = currentStats ? parseFloat(String(currentStats.price_multiplier)) : 1;
  const newMultiplier = Math.min(currentMultiplier + 0.01, 3.0);

  await supabase.from("gift_statistics").upsert({
    gift_id: giftId,
    price_multiplier: newMultiplier,
    total_sent: (currentStats?.total_sent || 0) + 1,
    last_sale_price: currentStats?.last_sale_price ?? null,
    last_updated: new Date().toISOString(),
  }, { onConflict: "gift_id" });

  return result;
}

export async function convertMatchGiftsToAcoins(
  userId: string,
  messageIds: string[]
): Promise<{ success: boolean; error?: string; credited?: number; fee?: number }> {
  if (messageIds.length === 0) return { success: false, error: "No gifts to convert" };

  // The server verifies each gift really was received in one of this user's
  // matches and has not already been converted, then credits the wallet.
  const { data, error } = await supabase
    .rpc("convert_match_gifts", { p_message_ids: messageIds })
    .retry(false);

  if (error) return { success: false, error: "Failed to credit ACoins" };

  const result = (data ?? {}) as { success?: boolean; message?: string; credited?: number; fee?: number };
  if (!result.success) {
    return { success: false, error: result.message || "Conversion failed. Try again." };
  }

  return { success: true, credited: result.credited, fee: result.fee };
}

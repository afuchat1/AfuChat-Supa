import { supabase } from "@/lib/supabase";

/**
 * Avatar Studio data access.
 *
 * The catalog, ownership and the equipped loadout all live in Postgres. Buying
 * and equipping go through SECURITY DEFINER RPCs, so the device never computes
 * a price or writes a wallet balance.
 */

export type AvatarRarity = "rare" | "epic" | "legendary" | "mythic";
export type AvatarSlot = "head" | "outfit" | "accessory";

export type CharacterPalette = {
  skin: string;
  hair: string;
  suit: string;
  accent: string;
  metal: string;
};

export type WearablePalette = {
  primary: string;
  secondary: string;
  metal: string;
};

export type AvatarCharacter = {
  id: string;
  slug: string;
  name: string;
  status_label: string;
  status_rank: number;
  rarity: AvatarRarity;
  price_acoin: number;
  palette: Partial<CharacterPalette>;
  sort_order: number;
};

export type AvatarWearable = {
  id: string;
  slug: string;
  name: string;
  slot: AvatarSlot;
  style: string;
  rarity: AvatarRarity;
  price_acoin: number;
  palette: Partial<WearablePalette>;
  sort_order: number;
};

export type AvatarLoadout = {
  character_id: string | null;
  head_id: string | null;
  outfit_id: string | null;
  accessory_id: string | null;
};

export type AvatarState = {
  characterIds: string[];
  wearableIds: string[];
  loadout: AvatarLoadout;
  balance: number;
};

export type AvatarActionResult = { success: boolean; message?: string };

export const AVATAR_SLOTS: AvatarSlot[] = ["head", "outfit", "accessory"];

export const RARITY_COLORS: Record<AvatarRarity, string> = {
  rare: "#3B82F6",
  epic: "#8B5CF6",
  legendary: "#C9A227",
  mythic: "#E056A0",
};

export const EMPTY_LOADOUT: AvatarLoadout = {
  character_id: null,
  head_id: null,
  outfit_id: null,
  accessory_id: null,
};

const DEFAULT_CHARACTER: CharacterPalette = {
  skin: "#8C5A3C",
  hair: "#17171E",
  suit: "#2A2A35",
  accent: "#3934A3",
  metal: "#B9BDC7",
};

const DEFAULT_WEARABLE: WearablePalette = {
  primary: "#3934A3",
  secondary: "#EDEBFF",
  metal: "#C9A227",
};

export function characterPalette(character: AvatarCharacter | null | undefined): CharacterPalette {
  return { ...DEFAULT_CHARACTER, ...(character?.palette ?? {}) };
}

export function wearablePalette(wearable: AvatarWearable | null | undefined): WearablePalette {
  return { ...DEFAULT_WEARABLE, ...(wearable?.palette ?? {}) };
}

export async function fetchAvatarCatalog(): Promise<{
  characters: AvatarCharacter[];
  wearables: AvatarWearable[];
}> {
  const [charactersRes, wearablesRes] = await Promise.all([
    supabase
      .from("avatar_characters")
      .select("id, slug, name, status_label, status_rank, rarity, price_acoin, palette, sort_order")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("avatar_wearables")
      .select("id, slug, name, slot, style, rarity, price_acoin, palette, sort_order")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
  ]);

  return {
    characters: (charactersRes.data as AvatarCharacter[] | null) ?? [],
    wearables: (wearablesRes.data as AvatarWearable[] | null) ?? [],
  };
}

export async function fetchAvatarState(userId: string): Promise<AvatarState> {
  const [charactersRes, wearablesRes, loadoutRes, profileRes] = await Promise.all([
    supabase.from("user_avatar_characters").select("character_id").eq("user_id", userId),
    supabase.from("user_avatar_wearables").select("wearable_id").eq("user_id", userId),
    supabase
      .from("user_avatar_loadout")
      .select("character_id, head_id, outfit_id, accessory_id")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("profiles").select("acoin").eq("id", userId).maybeSingle(),
  ]);

  return {
    characterIds: ((charactersRes.data as { character_id: string }[] | null) ?? []).map(
      (row) => row.character_id,
    ),
    wearableIds: ((wearablesRes.data as { wearable_id: string }[] | null) ?? []).map(
      (row) => row.wearable_id,
    ),
    loadout: (loadoutRes.data as AvatarLoadout | null) ?? EMPTY_LOADOUT,
    balance: Number((profileRes.data as { acoin?: number } | null)?.acoin ?? 0),
  };
}

/** The character another profile is wearing — the public status symbol. */
export async function fetchEquippedCharacter(
  userId: string,
): Promise<AvatarCharacter | null> {
  const { data: loadout } = await supabase
    .from("user_avatar_loadout")
    .select("character_id")
    .eq("user_id", userId)
    .maybeSingle();

  const characterId = (loadout as { character_id: string | null } | null)?.character_id;
  if (!characterId) return null;

  const { data } = await supabase
    .from("avatar_characters")
    .select("id, slug, name, status_label, status_rank, rarity, price_acoin, palette, sort_order")
    .eq("id", characterId)
    .maybeSingle();

  return (data as AvatarCharacter | null) ?? null;
}

export async function purchaseAvatarCharacter(
  characterId: string,
): Promise<AvatarActionResult> {
  const { data, error } = await supabase.rpc("purchase_avatar_character", {
    p_character_id: characterId,
  });
  if (error) return { success: false, message: error.message };
  return (data as AvatarActionResult | null) ?? { success: false };
}

export async function purchaseAvatarWearable(
  wearableId: string,
): Promise<AvatarActionResult> {
  const { data, error } = await supabase.rpc("purchase_avatar_wearable", {
    p_wearable_id: wearableId,
  });
  if (error) return { success: false, message: error.message };
  return (data as AvatarActionResult | null) ?? { success: false };
}

export async function equipAvatarCharacter(
  characterId: string,
): Promise<AvatarActionResult> {
  const { data, error } = await supabase.rpc("equip_avatar_character", {
    p_character_id: characterId,
  });
  if (error) return { success: false, message: error.message };
  return (data as AvatarActionResult | null) ?? { success: false };
}

export async function equipAvatarWearable(
  wearableId: string,
): Promise<AvatarActionResult & { equipped?: boolean }> {
  const { data, error } = await supabase.rpc("equip_avatar_wearable", {
    p_wearable_id: wearableId,
  });
  if (error) return { success: false, message: error.message };
  return (data as (AvatarActionResult & { equipped?: boolean }) | null) ?? { success: false };
}

/** Is this wearable currently worn in the given loadout? */
export function isWearing(loadout: AvatarLoadout, wearable: AvatarWearable): boolean {
  if (wearable.slot === "head") return loadout.head_id === wearable.id;
  if (wearable.slot === "outfit") return loadout.outfit_id === wearable.id;
  return loadout.accessory_id === wearable.id;
}

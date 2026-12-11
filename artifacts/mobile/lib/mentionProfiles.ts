/**
 * mentionProfiles — resolves a tagged @handle to the account that owns it.
 *
 * A handle can be owned either as the account's primary handle (profiles.handle)
 * or as a purchased/acquired username (owned_usernames). Both must resolve to
 * the same owner so mentions always show that owner's avatar and display name,
 * and taps open that owner's profile.
 */
import { supabase } from "@/lib/supabase";

export type MentionOwner = {
  id: string;
  /** Owner's primary handle — the account identity, not the tagged alias. */
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
};

const cache = new Map<string, MentionOwner | null>();

function cleanHandle(handle: string): string {
  return handle.replace(/^@/, "").trim().toLowerCase();
}

/** Cached lookup: undefined = not resolved yet, null = no owner. */
export function getCachedMentionOwner(handle: string): MentionOwner | null | undefined {
  return cache.get(cleanHandle(handle));
}

export async function resolveMentionOwner(handle: string): Promise<MentionOwner | null> {
  const clean = cleanHandle(handle);
  if (!clean) return null;

  const cached = cache.get(clean);
  if (cached !== undefined) return cached;

  const toOwner = (row: any): MentionOwner => ({
    id: row.id,
    handle: row.handle ?? null,
    displayName: row.display_name ?? null,
    avatarUrl: row.avatar_url ?? null,
  });

  let owner: MentionOwner | null = null;
  try {
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, handle, display_name, avatar_url")
      .ilike("handle", clean)
      .maybeSingle();
    if (profile?.id) owner = toOwner(profile);

    if (!owner) {
      const { data: owned } = await supabase
        .from("owned_usernames")
        .select("owner_id")
        .ilike("handle", clean)
        .maybeSingle();
      if (owned?.owner_id) {
        const { data: aliasOwner } = await supabase
          .from("profiles")
          .select("id, handle, display_name, avatar_url")
          .eq("id", owned.owner_id)
          .maybeSingle();
        if (aliasOwner?.id) owner = toOwner(aliasOwner);
      }
    }
  } catch {
    owner = null;
  }

  cache.set(clean, owner);
  return owner;
}

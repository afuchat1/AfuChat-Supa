/**
 * mentionProfiles — resolves a tagged @handle to whatever owns it.
 *
 * A handle can belong to a profile (primary handle or purchased username), a
 * public channel, or a group chat. Mentions must show that owner's avatar and
 * open exactly that destination; a handle that resolves to nothing renders as
 * inactive text.
 */
import { supabase } from "@/lib/supabase";

export type MentionTarget = {
  kind: "profile" | "channel" | "group";
  id: string;
  displayName: string | null;
  avatarUrl: string | null;
};

const cache = new Map<string, MentionTarget | null>();

function cleanHandle(handle: string): string {
  return handle.replace(/^@/, "").trim().toLowerCase();
}

/** Cached lookup: undefined = not resolved yet, null = no owner. */
export function getCachedMentionTarget(handle: string): MentionTarget | null | undefined {
  return cache.get(cleanHandle(handle));
}

export async function resolveMentionTarget(handle: string): Promise<MentionTarget | null> {
  const clean = cleanHandle(handle);
  if (!/^[a-z0-9_]{1,30}$/.test(clean)) return null;

  const cached = cache.get(clean);
  if (cached !== undefined) return cached;

  let target: MentionTarget | null = null;
  try {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, display_name, avatar_url")
      .ilike("handle", clean)
      .limit(1);
    const profile = (profiles as any[] | null)?.[0];
    if (profile?.id) {
      target = {
        kind: "profile",
        id: profile.id,
        displayName: profile.display_name ?? null,
        avatarUrl: profile.avatar_url ?? null,
      };
    }

    // Channels and chats are readable only by signed-in users.
    if (!target) {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        const { data: channels } = await supabase
          .from("channels")
          .select("id, name, avatar_url")
          .ilike("handle", clean)
          .eq("is_public", true)
          .limit(1);
        const channel = (channels as any[] | null)?.[0];
        if (channel?.id) {
          target = {
            kind: "channel",
            id: channel.id,
            displayName: channel.name ?? null,
            avatarUrl: channel.avatar_url ?? null,
          };
        }

        if (!target) {
          const { data: groups } = await supabase
            .from("chats")
            .select("id, name, avatar_url")
            .ilike("handle", clean)
            .eq("is_group", true)
            .eq("is_channel", false)
            .limit(1);
          const group = (groups as any[] | null)?.[0];
          if (group?.id) {
            target = {
              kind: "group",
              id: group.id,
              displayName: group.name ?? null,
              avatarUrl: group.avatar_url ?? null,
            };
          }
        }
      }
    }

    // A purchased username points at the profile that owns it.
    if (!target) {
      const { data: owned } = await supabase
        .from("owned_usernames")
        .select("owner_id")
        .ilike("handle", clean)
        .limit(1);
      const alias = (owned as any[] | null)?.[0];
      if (alias?.owner_id) {
        const { data: aliasOwner } = await supabase
          .from("profiles")
          .select("id, display_name, avatar_url")
          .eq("id", alias.owner_id)
          .maybeSingle();
        if (aliasOwner?.id) {
          target = {
            kind: "profile",
            id: aliasOwner.id,
            displayName: aliasOwner.display_name ?? null,
            avatarUrl: aliasOwner.avatar_url ?? null,
          };
        }
      }
    }
  } catch {
    target = null;
  }

  cache.set(clean, target);
  return target;
}

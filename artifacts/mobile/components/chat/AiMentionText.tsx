import React, { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { supabase } from "@/lib/supabase";
import { Avatar } from "@/components/ui/Avatar";

/**
 * AfuAI replies often name people as `@handle`. This renders those handles as
 * tappable chips carrying the person's avatar, while every other run of the
 * text keeps the AI bubble's normal formatting (bold / italic / code).
 *
 * The handle → avatar lookup is cached per process so a conversation full of
 * repeats only queries each handle once.
 */

type MentionUser = { handle: string; display_name: string | null; avatar_url: string | null };

const mentionCache = new Map<string, MentionUser | null>();
const inflight = new Map<string, Promise<MentionUser | null>>();

/** `@handle` at a word boundary — never an e-mail address or an escaped tag. */
const MENTION_RE = /(^|[\s([{"'])(@[A-Za-z0-9_]{2,30})\b/g;

function stripMd(text: string): string {
  return text
    .replace(/\*\*\*(.+?)\*\*\*/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/`([^`]+?)`/g, "$1");
}

function handlesIn(text: string): string[] {
  const found: string[] = [];
  const re = new RegExp(MENTION_RE);
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const handle = match[2].slice(1).toLowerCase();
    if (!found.includes(handle)) found.push(handle);
  }
  return found;
}

async function loadMentionUser(handle: string): Promise<MentionUser | null> {
  if (mentionCache.has(handle)) return mentionCache.get(handle) ?? null;
  const existing = inflight.get(handle);
  if (existing) return existing;
  const request = (async () => {
    try {
      const { data } = await supabase
        .from("profiles")
        .select("handle, display_name, avatar_url")
        .ilike("handle", handle)
        .maybeSingle();
      const user = data ? { handle: data.handle ?? handle, display_name: data.display_name, avatar_url: data.avatar_url } : null;
      mentionCache.set(handle, user);
      return user;
    } catch {
      return null;
    } finally {
      inflight.delete(handle);
    }
  })();
  inflight.set(handle, request);
  return request;
}

/** Bold / italic / code runs, mirroring the AI bubble's inline formatting. */
function InlineRuns({ text, color, fontSize, lineHeight }: { text: string; color: string; fontSize: number; lineHeight: number }) {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|\*(.+?)\*|`([^`]+?)`)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(
        <Text key={key++} style={{ color, fontSize, lineHeight, fontFamily: "Inter_400Regular" }}>
          {stripMd(text.slice(last, match.index))}
        </Text>,
      );
    }
    if (match[2]) {
      parts.push(<Text key={key++} style={{ color, fontSize, lineHeight, fontFamily: "Inter_700Bold", fontStyle: "italic" }}>{match[2]}</Text>);
    } else if (match[3]) {
      parts.push(<Text key={key++} style={{ color, fontSize, lineHeight, fontFamily: "Inter_700Bold" }}>{match[3]}</Text>);
    } else if (match[4]) {
      parts.push(<Text key={key++} style={{ color, fontSize, lineHeight, fontFamily: "Inter_400Regular", fontStyle: "italic" }}>{match[4]}</Text>);
    } else if (match[5]) {
      parts.push(
        <Text key={key++} style={{ color, fontSize: fontSize - 1, lineHeight, fontFamily: "monospace" }}>
          {` ${match[5]} `}
        </Text>,
      );
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    parts.push(
      <Text key={key++} style={{ color, fontSize, lineHeight, fontFamily: "Inter_400Regular" }}>
        {stripMd(text.slice(last))}
      </Text>,
    );
  }
  return <>{parts}</>;
}

/** Black or white, whichever reads on the given fill. */
function inkOn(fill: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(fill.trim());
  if (!match) return "#FFFFFF";
  const value = parseInt(match[1], 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const luminance =
    0.2126 * channel((value >> 16) & 255) + 0.7152 * channel((value >> 8) & 255) + 0.0722 * channel(value & 255);
  return luminance > 0.55 ? "#111111" : "#FFFFFF";
}

function MentionChip({ handle, user, accent, fontSize }: { handle: string; user: MentionUser | null; accent: string; fontSize: number }) {
  const label = `@${user?.handle || handle}`;
  const ink = inkOn(accent);
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(`/@${user?.handle || handle}` as any)}
      style={({ pressed }) => [styles.chip, { backgroundColor: accent, borderColor: accent }, pressed && { opacity: 0.7 }]}
    >
      <Avatar uri={user?.avatar_url ?? null} name={user?.display_name || label} size={16} />
      <Text style={[styles.chipText, { color: ink, fontSize: Math.max(fontSize - 2, 10) }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function AiMentionText({
  text,
  color,
  fontSize,
  lineHeight,
  accent,
}: {
  text: string;
  color: string;
  fontSize: number;
  lineHeight: number;
  accent: string;
}) {
  const handles = useMemo(() => handlesIn(text), [text]);
  const [users, setUsers] = useState<Record<string, MentionUser | null>>({});

  useEffect(() => {
    if (!handles.length) return;
    let cancelled = false;
    Promise.all(handles.map(async (handle) => [handle, await loadMentionUser(handle)] as const)).then((entries) => {
      if (cancelled) return;
      setUsers((prev) => {
        const next = { ...prev };
        for (const [handle, user] of entries) next[handle] = user;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [handles.join(",")]);

  if (!handles.length) {
    return (
      <Text style={{ color, fontSize, lineHeight }}>
        <InlineRuns text={text} color={color} fontSize={fontSize} lineHeight={lineHeight} />
      </Text>
    );
  }

  // Split the line into text runs and mentions, then lay them out as one
  // wrapping row so a chip never breaks in half.
  const nodes: React.ReactNode[] = [];
  const re = new RegExp(MENTION_RE);
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = re.exec(text)) !== null) {
    const boundary = match[1] ?? "";
    const token = match[2];
    const start = match.index + boundary.length;
    const before = text.slice(last, start);
    if (before) {
      nodes.push(
        <Text key={key++} style={{ color, fontSize, lineHeight }}>
          <InlineRuns text={before} color={color} fontSize={fontSize} lineHeight={lineHeight} />
        </Text>,
      );
    }
    const handle = token.slice(1).toLowerCase();
    nodes.push(<MentionChip key={key++} handle={handle} user={users[handle] ?? null} accent={accent} fontSize={fontSize} />);
    last = start + token.length;
  }
  const tail = text.slice(last);
  if (tail) {
    nodes.push(
      <Text key={key++} style={{ color, fontSize, lineHeight }}>
        <InlineRuns text={tail} color={color} fontSize={fontSize} lineHeight={lineHeight} />
      </Text>,
    );
  }

  return <View style={styles.row}>{nodes}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", rowGap: 2 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginHorizontal: 1,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: { fontFamily: "Inter_600SemiBold" },
});

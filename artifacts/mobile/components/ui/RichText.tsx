/**
 * RichText — inline-formatted text renderer.
 *
 * Supported markdown-style markers:
 *   **text**   → Bold
 *   _text_     → Italic   (only at word boundaries — won't match snake_case)
 *   `text`     → Mono / code
 *   ~~text~~   → Strikethrough
 *   __text__   → Underline (only at word boundaries)
 *   ||text||   → Spoiler (hidden; tap to reveal)
 *
 * Also renders URLs, @mentions, and #hashtags as tappable links.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Linking, StyleSheet, Text } from "react-native";
import Image from "@/components/ui/OptimizedImage";
import { router } from "expo-router";
import { useOpenLink, useOpenLinkActions } from "@/lib/useOpenLink";
import { useAuth } from "@/context/AuthContext";
import { navigateToProfile } from "@/lib/navigateToProfile";
import {
  getCachedMentionTarget,
  resolveMentionTarget,
  type MentionTarget,
} from "@/lib/mentionProfiles";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "@/context/LanguageContext";
import { inkOn } from "@/lib/contrastInk";
import { hostOfUrl } from "@/lib/openExternalLink";
import { findPublicRoute } from "@/lib/publicRoutes";

// ─── Types ────────────────────────────────────────────────────────────────────

type SpanType =
  | "text"
  | "bold"
  | "italic"
  | "mono"
  | "strike"
  | "underline"
  | "spoiler"
  | "quote"
  | "url"
  | "mention"
  | "hashtag"
  | "route"
  | "email";

type Span = {
  text: string;
  type: SpanType;
};

// ─── Parser ───────────────────────────────────────────────────────────────────

/**
 * Regex order (longest / highest-priority first):
 *   **bold**         — double-star, no word-boundary needed (** is never in normal text)
 *   __underline__    — only at word boundaries (prevents __init__ false matches)
 *   ~~strike~~       — double-tilde
 *   ||spoiler||      — double-pipe
 *   `mono`           — backtick
 *   _italic_         — only at word boundaries (prevents snake_case false matches)
 *   URL / www / email / @mention / #hashtag
 */
export const INLINE_RE =
  /((?:^|\n)>[ \t]?[^\n]*|\*\*[^*\n]+?\*\*|(?<![A-Za-z0-9_])__[^_\n]+?__(?![A-Za-z0-9_])|~~[^~\n]+?~~|\|\|[^|\n]+?\|\||`[^`\n]+?`|(?<![A-Za-z0-9_])_[^_\n]+?_(?![A-Za-z0-9_])|https?:\/\/[^\s<)"'\]]+|www\.[^\s<)"'\]]+\.[^\s<)"'\]]{2,}|[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}|@[A-Za-z0-9_]{1,30}|#[A-Za-z0-9_]{2,30}|(?<![A-Za-z0-9_@/.])\/[a-z0-9][a-z0-9\-\/]{0,48})/g;

function parseRichText(text: string): Span[] {
  if (!text) return [];
  const spans: Span[] = [];
  let last = 0;

  try {
    INLINE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = INLINE_RE.exec(text)) !== null) {
      if (match.index > last) {
        spans.push({ text: text.slice(last, match.index), type: "text" });
      }
      const m = match[0];

      if (m.startsWith(">") || m.startsWith("\n>")) {
        spans.push({ text: m, type: "quote" });
      } else if (m.startsWith("**") && m.endsWith("**")) {
        spans.push({ text: m.slice(2, -2), type: "bold" });
      } else if (m.startsWith("__") && m.endsWith("__")) {
        spans.push({ text: m.slice(2, -2), type: "underline" });
      } else if (m.startsWith("~~") && m.endsWith("~~")) {
        spans.push({ text: m.slice(2, -2), type: "strike" });
      } else if (m.startsWith("||") && m.endsWith("||")) {
        spans.push({ text: m.slice(2, -2), type: "spoiler" });
      } else if (m.startsWith("`") && m.endsWith("`")) {
        spans.push({ text: m.slice(1, -1), type: "mono" });
      } else if (m.startsWith("_") && m.endsWith("_")) {
        spans.push({ text: m.slice(1, -1), type: "italic" });
      } else if (m.startsWith("@")) {
        spans.push({ text: m, type: "mention" });
      } else if (m.startsWith("#")) {
        spans.push({ text: m, type: "hashtag" });
      } else if (m.startsWith("/")) {
        // Only pages of ours are linkable; anything else stays plain text.
        const route = findPublicRoute(m);
        spans.push(route ? { text: route.path, type: "route" } : { text: m, type: "text" });
      } else if (m.includes("@") && !m.startsWith("http")) {
        spans.push({ text: m, type: "email" });
      } else {
        spans.push({ text: m, type: "url" });
      }

      last = match.index + m.length;
    }
  } catch {
    return [{ text, type: "text" }];
  }

  if (last < text.length) {
    spans.push({ text: text.slice(last), type: "text" });
  }
  if (spans.length === 0) {
    spans.push({ text, type: "text" });
  }
  return spans;
}

// ─── Colour helper ────────────────────────────────────────────────────────────

/**
 * Safely extract a colour string from a RN style value.
 * `style` may be:
 *   - a plain object  { color: "#fff", ... }
 *   - an array        [StyleSheet-id, { color: "#fff" }]
 *   - undefined
 */
function extractColor(style: any, fallback: string): string {
  if (!style) return fallback;
  if (typeof style === "object" && !Array.isArray(style)) {
    if (typeof style.color === "string") return style.color;
    return fallback;
  }
  if (Array.isArray(style)) {
    for (let i = style.length - 1; i >= 0; i--) {
      const s = style[i];
      if (s && typeof s === "object" && typeof s.color === "string") {
        return s.color;
      }
    }
  }
  return fallback;
}

// ─── Mention avatar ───────────────────────────────────────────────────────────

/**
 * Renders a tagged @handle with the avatar of whatever owns it — a profile,
 * a public channel, or a group chat. In posts the label is the owner's name;
 * in chats it stays the real @username that was typed. Both remain tappable to
 * that exact destination. A handle that resolves to nothing keeps the same
 * filled pill, but is not tappable.
 */
function MentionAvatar({
  handle,
  onPress,
  mentionColor,
  display,
}: {
  handle: string;       // includes the leading @
  onPress?: () => void;
  mentionColor: string;
  display: "handle" | "name";
}) {
  const raw = handle.replace("@", "").toLowerCase();
  const [target, setTarget] = useState<MentionTarget | null | undefined>(getCachedMentionTarget(raw));

  useEffect(() => {
    if (getCachedMentionTarget(raw) !== undefined) return;   // already resolved
    let cancelled = false;
    resolveMentionTarget(raw).then((resolved) => {
      if (!cancelled) setTarget(resolved);
    });
    return () => { cancelled = true; };
  }, [raw]);

  // Solid pill with contrast-aware ink — the same treatment AfuAI tags use.
  const ink = inkOn(mentionColor);

  // Unresolved (still loading or unknown) keeps the same filled pill so every
  // tag stays just as visible; it simply leads nowhere when tapped.
  if (!target) {
    return (
      <Text style={[styles.tagPill, { color: ink, backgroundColor: mentionColor }]}>@{raw}</Text>
    );
  }

  const ownerName = target.displayName?.trim() || "";
  const label = display === "name" && ownerName ? ownerName : `@${raw}`;
  const initial = (display === "name" && ownerName ? ownerName : raw).charAt(0).toUpperCase() || "?";

  return (
    <Text
      onPress={onPress}
      suppressHighlighting
      style={[styles.tagPill, { backgroundColor: mentionColor }]}
    >
      {target.avatarUrl ? (
        <Image source={{ uri: target.avatarUrl }} style={styles.mentionAvatar} />
      ) : (
        <Text style={[styles.mentionAvatarPlaceholder, { color: ink, backgroundColor: `${ink}33` }]}>
          {initial}
        </Text>
      )}
      <Text style={[styles.mention, { color: ink }]}> {label}</Text>
    </Text>
  );
}

// ─── Spoiler span ─────────────────────────────────────────────────────────────

/**
 * Cross-platform spoiler:
 *   • Hidden  — characters replaced with ■■■, shown at 50% opacity
 *   • Revealed — real text at full opacity
 *
 * We avoid `backgroundColor` on a nested <Text> (unreliable on older iOS/Android)
 * and `color: "transparent"` (which still takes space but shows nothing on some
 * engines). The ■■■ mask approach is reliable everywhere.
 */
function SpoilerSpan({
  text,
  textColor,
}: {
  text: string;
  textColor: string;
}) {
  const [revealed, setRevealed] = useState(false);
  const mask = text.replace(/[^\n]/g, "■");

  return (
    <Text
      onPress={() => setRevealed((v) => !v)}
      style={{
        color: textColor,
        opacity: revealed ? 1 : 0.45,
      }}
    >
      {revealed ? text : mask}
    </Text>
  );
}

// ─── RichText ─────────────────────────────────────────────────────────────────

type RichTextProps = {
  children: string;
  style?: any;
  linkColor?: string;
  numberOfLines?: number;
  selectable?: boolean;
  /** When true, @mentions show the same avatar and @handle without
   *  navigating when tapped. */
  plainMentions?: boolean;
  /** "name" labels a mention with the owner's display name (posts);
   *  "handle" keeps the real @username that was typed (chats). */
  mentionDisplay?: "handle" | "name";
  /** Transparent inline spacer appended after all spans — used for the
   *  WhatsApp-style timestamp ghost: reserves horizontal space on the last
   *  line so the real (absolute-positioned) timestamp never overlaps text. */
  tail?: React.ReactNode;
};

export function RichText({
  children,
  style,
  linkColor,
  numberOfLines,
  selectable,
  plainMentions,
  mentionDisplay = "handle",
  tail,
}: RichTextProps) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const openLink = useOpenLink();
  const { showLinkSheet } = useOpenLinkActions();
  const { session } = useAuth();
  // Theme-resolved accent, so tags and links stay visible on dark surfaces too.
  const effectiveLinkColor = linkColor ?? colors.accent;
  // Hashtags are filled pills: the tag colour is the fill, this is the ink.
  const tagInk = inkOn(effectiveLinkColor);

  function handlePress(span: Span) {
    switch (span.type) {
      case "url": {
        let url = span.text;
        if (!url.startsWith("http")) url = "https://" + url;
        openLink(url);
        break;
      }
      case "email":
        Linking.openURL(`mailto:${span.text}`).catch(() => {});
        break;
      case "mention": {
        navigateToProfile(span.text, !!session).catch(() => {});
        break;
      }
      case "hashtag": {
        const tag = span.text.replace("#", "");
        router.push({ pathname: "/app/afusearch", params: { tag } } as any);
        break;
      }
      case "route": {
        router.push(span.text as any);
        break;
      }
    }
  }

  if (!children) {
    return (
      <Text style={style} selectable={selectable}>
        {""}
      </Text>
    );
  }

  const spans = useMemo(() => parseRichText(children), [children]);

  const inheritedColor = extractColor(style, "#000000");

  return (
    <Text style={style} numberOfLines={numberOfLines} selectable={selectable}>
      {spans.map((span, i) => {
        switch (span.type) {
          case "bold":
            return (
              <Text
                key={i}
                style={[styles.bold, { color: inheritedColor }]}
                selectable={selectable}
              >
                {span.text}
              </Text>
            );
          case "italic":
            return (
              <Text
                key={i}
                style={[styles.italic, { color: inheritedColor }]}
                selectable={selectable}
              >
                {span.text}
              </Text>
            );
          case "mono":
            return (
              <Text
                key={i}
                style={[styles.mono, { color: effectiveLinkColor }]}
                selectable={selectable}
              >
                {span.text}
              </Text>
            );
          case "strike":
            return (
              <Text
                key={i}
                style={[styles.strike, { color: inheritedColor }]}
                selectable={selectable}
              >
                {span.text}
              </Text>
            );
          case "underline":
            return (
              <Text
                key={i}
                style={[styles.underline, { color: inheritedColor }]}
                selectable={selectable}
              >
                {span.text}
              </Text>
            );
          case "spoiler":
            return (
              <SpoilerSpan
                key={i}
                text={span.text}
                textColor={inheritedColor}
              />
            );
          case "quote":
            return (
              <Text key={i}>
                {span.text.startsWith("\n") ? "\n" : ""}
                <Text style={[styles.quoteBar, { color: effectiveLinkColor }]}>▍</Text>
                <Text style={[styles.quoteText, { color: inheritedColor }]}>
                  {" " + span.text.replace(/^\n?>[ \t]?/, "")}
                </Text>
              </Text>
            );
          case "url": {
            // A link leaves the app, so it shows as one compact chip instead of
            // a long address, and tapping it warns before opening.
            const host = hostOfUrl(span.text);
            return (
              <Text
                key={i}
                style={[styles.tagPill, { color: tagInk, backgroundColor: effectiveLinkColor }]}
                onPress={() => handlePress(span)}
                onLongPress={selectable ? undefined : () => {
                  let url = span.text;
                  if (!url.startsWith("http")) url = "https://" + url;
                  showLinkSheet(url);
                }}
                selectable={selectable}
                suppressHighlighting
              >
                {host ? (
                  <Image
                    source={{ uri: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64` }}
                    style={styles.linkFavicon}
                  />
                ) : null}
                <Text style={[styles.mention, { color: tagInk }]}>{` ${t("Link")} ›`}</Text>
              </Text>
            );
          }
          case "route":
            // A page of ours: the route name without its slash, opening it here.
            return (
              <Text
                key={i}
                style={[styles.tagPill, styles.routePill, { color: tagInk, backgroundColor: effectiveLinkColor }]}
                onPress={() => handlePress(span)}
                selectable={selectable}
                suppressHighlighting
              >
                {span.text.slice(1)}
              </Text>
            );
          case "hashtag":
            return (
              <Text
                key={i}
                style={[styles.tagPill, { color: tagInk, backgroundColor: effectiveLinkColor }]}
                onPress={() => handlePress(span)}
                selectable={selectable}
                suppressHighlighting
              >
                {span.text}
              </Text>
            );
          case "mention":
            return (
              <MentionAvatar
                key={i}
                handle={span.text}
                onPress={plainMentions ? undefined : () => handlePress(span)}
                mentionColor={effectiveLinkColor}
                display={mentionDisplay}
              />
            );
          case "email":
            return (
              <Text
                key={i}
                style={[styles.link, { color: effectiveLinkColor }]}
                onPress={() => handlePress(span)}
                selectable={selectable}
              >
                {span.text}
              </Text>
            );
          default:
            return (
              <Text
                key={i}
                style={{ color: inheritedColor }}
                selectable={selectable}
              >
                {span.text}
              </Text>
            );
        }
      })}
      {tail}
    </Text>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  bold: {
    fontFamily: "Inter_700Bold",
  },
  italic: {
    fontStyle: "italic",
  },
  mono: {
    fontFamily: "monospace" as any,
    fontSize: 13,
  },
  strike: {
    textDecorationLine: "line-through",
  },
  underline: {
    textDecorationLine: "underline",
  },
  quoteBar: {
    fontFamily: "Inter_700Bold",
  },
  quoteText: {
    fontStyle: "italic",
    opacity: 0.85,
  },
  link: {
    fontFamily: "Inter_500Medium",
  },
  mention: {
    fontFamily: "Inter_600SemiBold",
  },
  /** A page name is always bold, wherever it is shown. */
  routePill: {
    fontFamily: "Inter_700Bold",
  },
  /** Solid pill behind every tag — mentions and hashtags alike. */
  tagPill: {
    fontFamily: "Inter_600SemiBold",
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  linkFavicon: {
    width: 12,
    height: 12,
    borderRadius: 2,
    overflow: "hidden" as const,
    verticalAlign: "middle" as any,
  },
  mentionAvatar: {
    width: 16,
    height: 16,
    borderRadius: 8,
    overflow: "hidden" as const,
    verticalAlign: "middle" as any,
  },
  mentionAvatarPlaceholder: {
    width: 16,
    height: 16,
    borderRadius: 8,
    overflow: "hidden" as const,
    textAlign: "center",
    textAlignVertical: "center" as any,
    verticalAlign: "middle" as any,
    lineHeight: 16,
    fontSize: 9,
    fontFamily: "Inter_700Bold",
  },
});

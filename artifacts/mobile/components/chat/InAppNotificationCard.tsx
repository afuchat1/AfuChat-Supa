import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "@/components/ui/Avatar";
import UserName from "@/components/ui/UserName";
import { useTheme } from "@/hooks/useTheme";

export type NotificationActorProfile = {
  id: string;
  handle: string | null;
  display_name: string | null;
  avatar_url: string | null;
};

export type NotificationMessageData = {
  id: string;
  message_id?: string | null;
  actor_id: string | null;
  actor: NotificationActorProfile | null;
  is_following: boolean;
  kind: string;
  title: string | null;
  body: string | null;
  cta_label: string | null;
  cta_route: string | null;
  entity_id: string | null;
  metadata: Record<string, unknown> | null;
  read_at: string | null;
};

type Props = {
  notification: NotificationMessageData;
  sentAt: string;
  canOpenContent: boolean;
  followBusy: boolean;
  onPressActor: (actorId: string, notification: NotificationMessageData) => void;
  onFollowBack: (notification: NotificationMessageData) => void;
  onContentAction: (notification: NotificationMessageData) => void;
};

const VERB_MARKERS = [
  " liked ",
  " followed ",
  " started following ",
  " reacted ",
  " commented ",
  " replied ",
  " mentioned ",
  " shared ",
  " sent you ",
  " tagged you ",
];

/**
 * The notifications conversation only ever shows notification cards. When the
 * notification metadata cannot be hydrated (offline cache, deleted event, or a
 * realtime race) this rebuilds the card from the message that was delivered,
 * keeping the name and action text exactly as they were written.
 */
export function notificationFromMessage(message: {
  id: string;
  encrypted_content?: string | null;
  read_at?: string | null;
}): NotificationMessageData {
  const lines = (message.encrypted_content ?? "").split("\n");
  const title = lines[0]?.trim() || null;
  const body = lines.slice(1).join("\n").trim() || null;

  let actorName = "";
  let verb: string | null = null;
  if (title) {
    let markerIndex = -1;
    for (const marker of VERB_MARKERS) {
      const index = title.indexOf(marker);
      if (index >= 0 && (markerIndex < 0 || index < markerIndex)) markerIndex = index;
    }
    if (markerIndex > 0) {
      actorName = title.slice(0, markerIndex).trim();
      verb = title.slice(markerIndex).trim();
    } else {
      verb = title;
    }
  }

  return {
    id: message.id,
    message_id: message.id,
    actor_id: null,
    actor: actorName
      ? { id: "", handle: null, display_name: actorName, avatar_url: null }
      : null,
    // A rebuilt notification never offers actions it cannot verify.
    is_following: true,
    kind: "generic",
    title,
    body,
    cta_label: null,
    cta_route: null,
    entity_id: null,
    metadata: verb ? { verb } : null,
    read_at: message.read_at ?? null,
  };
}

function getNotificationVerb(notification: NotificationMessageData): string {
  const metadata = notification.metadata ?? {};
  switch (notification.kind.toLowerCase()) {
    case "story_mention":
      return "mentioned you in a story";
    case "follow":
      if (notification.title?.toLowerCase().includes("followed you back")) {
        return "followed you back";
      }
      return "started following you";
    case "like":
      if (metadata.story_id) return "liked your story";
      if (metadata.short_id) return "liked your music short";
      if (metadata.reply_id) return "liked your reply";
      return "liked your post";
    case "reply":
      return notification.title?.toLowerCase().includes("comment")
        ? "replied to your comment"
        : "replied to your post";
    case "reaction":
      return metadata.reply_id ? "liked your reply" : "reacted to your message";
    case "comment":
      return "commented on your music short";
    default:
      return "interacted with you";
  }
}

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * A notification reads as an ordinary incoming message: the same bubble shape
 * as every other chat, with its actions ("Follow back", "View post") inline in
 * the bubble so they run in place instead of sending you somewhere first.
 */
export default function InAppNotificationCard({
  notification,
  sentAt,
  canOpenContent,
  followBusy,
  onPressActor,
  onFollowBack,
  onContentAction,
}: Props) {
  const { colors, accent } = useTheme();
  const actorId = notification.actor_id ?? notification.actor?.id ?? null;
  const actorHandle = notification.actor?.handle?.trim();
  const actorName = actorHandle
    ? `@${actorHandle}`
    : notification.actor?.display_name?.trim() || "AfuChat user";
  const verb = (notification.metadata?.verb as string | undefined) ?? getNotificationVerb(notification);
  const isFollow = notification.kind.toLowerCase() === "follow";
  const canFollowBack = isFollow && !!actorId && !notification.is_following;
  const showFollowState = isFollow && !!actorId && notification.is_following;
  const showContentAction = !isFollow && !!notification.cta_label && canOpenContent;
  const hasActions = canFollowBack || showFollowState || showContentAction;

  return (
    <View style={styles.bubbleRow}>
      <View style={[styles.bubble, { backgroundColor: colors.bubbleIncoming }]}>
        {!notification.read_at && <View style={[styles.unreadDot, { backgroundColor: accent }]} />}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${actorName}'s profile`}
          disabled={!actorId}
          onPress={() => actorId && onPressActor(actorId, notification)}
          style={styles.headRow}
        >
          <Avatar
            uri={notification.actor?.avatar_url}
            name={notification.actor?.display_name || actorHandle || "AfuChat user"}
            size={22}
            userId={actorId}
          />
          <View style={styles.headText}>
            <UserName userId={actorId} name={actorName} style={[styles.actorName, { color: colors.text }]} />
            <Text style={[styles.verb, { color: colors.text }]}> {verb}</Text>
          </View>
        </Pressable>

        {!!notification.body?.trim() && (
          <Text style={[styles.body, { color: colors.textSecondary }]} numberOfLines={3}>
            {notification.body.trim()}
          </Text>
        )}

        {hasActions && (
          <View style={styles.actionsRow}>
            {canFollowBack && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Follow back ${actorName}`}
                disabled={followBusy}
                onPress={() => actorId && onFollowBack(notification)}
                style={[styles.actionButton, { backgroundColor: accent, opacity: followBusy ? 0.75 : 1 }]}
              >
                {followBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryActionText}>Follow back</Text>
                )}
              </Pressable>
            )}

            {showFollowState && (
              <View style={[styles.actionButton, styles.secondaryAction, { borderColor: colors.border }]}>
                <Ionicons name="checkmark" size={13} color={colors.textSecondary} />
                <Text style={[styles.secondaryActionText, { color: colors.textSecondary }]}>Following</Text>
              </View>
            )}

            {showContentAction && (
              <Pressable
                accessibilityRole="button"
                onPress={() => onContentAction(notification)}
                style={[styles.actionButton, styles.secondaryAction, { borderColor: colors.border }]}
              >
                <Text style={[styles.secondaryActionText, { color: accent }]} numberOfLines={1}>
                  {notification.cta_label}
                </Text>
                <Ionicons name="arrow-forward" size={12} color={accent} />
              </Pressable>
            )}
          </View>
        )}

        <Text style={[styles.time, { color: colors.textMuted }]}>{formatTime(sentAt)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bubbleRow: {
    flexDirection: "row",
    justifyContent: "flex-start",
    paddingLeft: 10,
    paddingRight: 52,
    marginBottom: 2,
  },
  bubble: {
    position: "relative",
    maxWidth: "100%",
    borderRadius: 18,
    paddingHorizontal: 10,
    paddingTop: 7,
    paddingBottom: 4,
    gap: 3,
  },
  unreadDot: {
    position: "absolute",
    top: 7,
    right: 7,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  headRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  headText: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    flexShrink: 1,
    minWidth: 0,
  },
  actorName: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Inter_700Bold",
  },
  verb: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
  },
  body: {
    fontSize: 13,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  time: {
    alignSelf: "flex-end",
    fontSize: 10,
    lineHeight: 14,
    fontFamily: "Inter_400Regular",
  },
  actionButton: {
    minHeight: 30,
    paddingHorizontal: 10,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  primaryActionText: {
    color: "#FFFFFF",
    fontSize: 11,
    lineHeight: 14,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  secondaryAction: {
    borderWidth: 1,
  },
  secondaryActionText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
    flexShrink: 1,
  },
});

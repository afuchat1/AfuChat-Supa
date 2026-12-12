import { AppState, Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import { supabase } from "@/lib/supabase";
import { getActiveChatId } from "@/lib/chatVisited";
import { isExpoGo } from "@/lib/expoEnvironment";
import { acknowledgeMessagesDelivered } from "@/lib/messageReceipts";
import { enqueue } from "@/lib/storage/syncQueue";
import { isOnline } from "@/lib/offlineStore";
import { saveMessages } from "@/lib/storage/localMessages";

type NotificationsModule = typeof import("expo-notifications");
type PushResponse = {
  actionIdentifier: string;
  userText?: string;
  notification?: { request?: { identifier?: string; content?: { data?: Record<string, unknown> } } };
  request?: { identifier?: string; content?: { data?: Record<string, unknown> } };
  data?: Record<string, unknown>;
};

export const PUSH_ACTION_REPLY = "reply";
export const PUSH_ACTION_MUTE = "mute";
export const PUSH_ACTION_MUTE_CATEGORY = "mute_category";
export const PUSH_ACTION_MARK_READ = "mark_read";
export const PUSH_ACTION_OPEN = "open";
export const PUSH_ACTION_ACCEPT_CALL = "accept_call";
export const PUSH_ACTION_DECLINE_CALL = "decline_call";
export const PUSH_ACTION_DEFAULT = "expo.modules.notifications.actions.DEFAULT";
export const PUSH_ACTION_FOLLOW_BACK = "follow_back";
export const PUSH_CATEGORY_MESSAGE = "message";
export const PUSH_CATEGORY_CALL = "call";
export const PUSH_CATEGORY_SOCIAL = "social";
export const PUSH_CATEGORY_SOCIAL_FOLLOW = "social_follow";
export const PUSH_CATEGORY_COMMERCE = "commerce";
export const PUSH_BACKGROUND_TASK = "AFUCHAT_NOTIFICATION_ACTION_TASK";

export const PUSH_ANDROID_CHANNEL_GROUPS = {
  conversations: {
    id: "afuchat-conversations",
    name: "Conversations",
    description: "Messages and calls",
  },
  social: {
    id: "afuchat-social",
    name: "Social activity",
    description: "Follows and post activity",
  },
  commerce: {
    id: "afuchat-commerce",
    name: "Payments and orders",
    description: "Wallet, shop, and creator payments",
  },
} as const;

// Android channel sound settings are immutable after a channel is created.
// Versioned IDs let us correct an old channel without inheriting its stored
// ringtone-style sound setting.
export const PUSH_ANDROID_CHANNELS = {
  messages: {
    id: "messages_notifications_v1",
    name: "Message notifications",
    importance: "MAX",
    groupId: PUSH_ANDROID_CHANNEL_GROUPS.conversations.id,
  },
  calls: {
    id: "calls_notifications_v1",
    name: "Call notifications",
    importance: "MAX",
    groupId: PUSH_ANDROID_CHANNEL_GROUPS.conversations.id,
  },
  social: {
    id: "social_notifications_v1",
    name: "Social activity",
    importance: "DEFAULT",
    groupId: PUSH_ANDROID_CHANNEL_GROUPS.social.id,
  },
  commerce: {
    id: "commerce_notifications_v1",
    name: "Payments and orders",
    importance: "DEFAULT",
    groupId: PUSH_ANDROID_CHANNEL_GROUPS.commerce.id,
  },
} as const;

export const PUSH_ANDROID_CHANNEL_ID = PUSH_ANDROID_CHANNELS.messages.id;

let moduleCache: NotificationsModule | null | undefined;
let backgroundTaskRegistration: Promise<void> | null = null;
let notificationConfiguration: Promise<void> | null = null;
function getNotifications(): NotificationsModule | null {
  if (moduleCache !== undefined) return moduleCache;
  if (Platform.OS === "web" || isExpoGo()) return (moduleCache = null);
  try {
    moduleCache = require("expo-notifications") as NotificationsModule;
  } catch {
    moduleCache = null;
  }
  return moduleCache;
}

function getNotificationData(response: PushResponse): Record<string, unknown> {
  const contentData =
    response.notification?.request?.content?.data ??
    response.request?.content?.data ??
    {};
  const taskData = response.data ?? {};
  let serializedTaskData: Record<string, unknown> = {};
  const dataString = typeof taskData.dataString === "string" ? taskData.dataString : "";
  if (dataString) {
    try {
      const parsed = JSON.parse(dataString);
      if (parsed && typeof parsed === "object") serializedTaskData = parsed;
    } catch {}
  }
  return { ...serializedTaskData, ...taskData, ...contentData };
}

function getTarget(response: PushResponse) {
  const data = getNotificationData(response);
  const stringValue = (value: unknown) =>
    typeof value === "string" && value.length > 0 ? value : null;
  return {
    categoryId: stringValue(data.categoryId ?? data.category_id),
    chatId: stringValue(data.chatId ?? data.chat_id),
    messageId: stringValue(data.messageId ?? data.message_id),
    notificationId: stringValue(data.notificationId ?? data.notification_id),
    route: stringValue(data.route),
    entityId: stringValue(data.entityId ?? data.entity_id),
    storyId: stringValue(data.storyId ?? data.story_id),
    storyOwnerId: stringValue(data.storyOwnerId ?? data.story_owner_id),
    callId: stringValue(data.callId ?? data.call_id),
    callEvent: stringValue(data.callEvent ?? data.call_event),
    callerId: stringValue(data.callerId ?? data.caller_id),
    callerName: stringValue(data.callerName ?? data.caller_name),
    callerAvatar: stringValue(data.callerAvatar ?? data.caller_avatar),
    actorId: stringValue(data.actorId ?? data.actor_id),
    followerId: stringValue(data.followerId ?? data.follower_id),
  };
}

/**
 * Persist the exact message associated with a push. Background notification
 * delivery can happen while no chat screen is mounted (or while the app is
 * suspended), so the message must not depend on the chat route's listener.
 */
export async function cacheIncomingMessageFromPush(response: PushResponse, userId: string): Promise<void> {
  if (!userId) return;
  const { chatId, messageId } = getTarget(response);
  if (!chatId || !messageId) return;

  try {
    const { data: message, error } = await supabase
      .from("messages")
      .select("id, chat_id, sender_id, encrypted_content, sent_at, reply_to_message_id, attachment_url, attachment_type, edited_at, profiles!messages_sender_id_fkey(display_name, avatar_url, handle)")
      .eq("id", messageId)
      .eq("chat_id", chatId)
      .maybeSingle();
    if (error || !message || message.sender_id === userId) return;
    await saveMessages(chatId, [message]);
  } catch {}
}

async function markRead(response: PushResponse, userId: string) {
  const { chatId, messageId } = getTarget(response);
  if (!chatId && !messageId) return;
  let messageIds = messageId ? [messageId] : [];
  if (!messageIds.length && chatId) {
    const { data } = await supabase
      .from("messages")
      .select("id")
      .eq("chat_id", chatId)
      .neq("sender_id", userId)
      .limit(200);
    messageIds = (data ?? []).map((message) => message.id);
  }
  if (!messageIds.length) return;

  if (!isOnline()) {
    await enqueue("mark_read", {
      chat_id: chatId,
      user_id: userId,
      message_ids: messageIds,
      read_receipts: true,
    }).catch(() => {});
    return;
  }

  await acknowledgeMessagesDelivered(messageIds, userId);
  const now = new Date().toISOString();
  const { error } = await supabase.from("message_status").upsert(
    messageIds.map((id) => ({ message_id: id, user_id: userId, read_at: now })),
    { onConflict: "message_id,user_id" },
  );
  if (error) {
    await enqueue("mark_read", {
      chat_id: chatId,
      user_id: userId,
      message_ids: messageIds,
      read_receipts: true,
    }).catch(() => {});
  }
}

export async function acknowledgeNotificationDelivery(
  notification: PushResponse,
  userId: string,
) {
  const { categoryId, messageId } = getTarget(notification);
  if (
    !messageId ||
    (categoryId !== null && categoryId !== PUSH_CATEGORY_MESSAGE)
  ) return;
  await acknowledgeMessagesDelivered([messageId], userId);
}

async function markNotificationRead(response: PushResponse, userId: string) {
  const { notificationId } = getTarget(response);
  if (!notificationId) return;
  await supabase
    .from("notification_events")
    .update({ read_at: new Date().toISOString() })
    .eq("id", notificationId)
    .eq("recipient_id", userId);
}

async function sendSuggestedReply(
  response: PushResponse,
  userId: string,
  text: string,
  userName: string,
  userAvatar: string | null,
) {
  const { chatId, messageId } = getTarget(response);
  if (!chatId) return;
  const { data: sentMessage, error: sendError } = await supabase
    .from("messages")
    .insert({
      chat_id: chatId,
      sender_id: userId,
      encrypted_content: text,
      ...(messageId ? { reply_to_message_id: messageId } : {}),
    })
    .select("id")
    .single();
  if (sendError) throw sendError;
  await markRead(response, userId);

  if (sentMessage?.id) {
    const { data: members, error: membersError } = await supabase
      .from("chat_members")
      .select("user_id")
      .eq("chat_id", chatId);
    if (membersError) {
      if (__DEV__) console.warn("[push] could not load quick-reply recipients", membersError.message);
    } else {
      await notifyChatRecipients({
        recipientIds: (members ?? []).map((member) => member.user_id),
        senderId: userId,
        senderName: userName,
        senderAvatarUrl: userAvatar,
        body: text,
        chatId,
        messageId: sentMessage.id,
      });
    }
  }
}

async function muteChat(response: PushResponse, userId: string) {
  const { chatId } = getTarget(response);
  if (!chatId) return;
  const mutedUntil = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  await supabase.from("chat_mutes").upsert(
    {
      user_id: userId,
      chat_id: chatId,
      muted_until: mutedUntil,
      created_at: new Date().toISOString(),
    },
    { onConflict: "user_id,chat_id" },
  );
}

async function muteNotificationCategory(response: PushResponse, userId: string) {
  const { categoryId } = getTarget(response);
  const preferenceField = categoryId === PUSH_CATEGORY_MESSAGE
    ? "message_notifications"
    : categoryId === PUSH_CATEGORY_CALL
      ? "call_notifications"
      : categoryId === PUSH_CATEGORY_SOCIAL || categoryId === PUSH_CATEGORY_SOCIAL_FOLLOW
        ? "social_notifications"
        : categoryId === PUSH_CATEGORY_COMMERCE
          ? "commerce_notifications"
          : null;
  if (!preferenceField) return;

  const { error } = await (supabase as any)
    .from("user_notification_preferences")
    .upsert({
      user_id: userId,
      [preferenceField]: false,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
  if (error) throw error;
}

async function followBackFromNotification(response: PushResponse, userId: string) {
  const { followerId, notificationId } = getTarget(response);
  if (!followerId || followerId === userId) return;
  const { error } = await supabase.from("follows").upsert(
    { follower_id: userId, following_id: followerId },
    { onConflict: "follower_id,following_id", ignoreDuplicates: true },
  );
  if (error) throw error;
  if (notificationId) {
    await supabase.from("notification_events")
      .update({ read_at: new Date().toISOString() })
      .eq("id", notificationId)
      .eq("recipient_id", userId);
  }
}

async function handleCallAction(
  response: PushResponse,
  userId: string,
  userName: string,
  userAvatar: string | null,
) {
  const { callId, callerId, callerName, callerAvatar, chatId } = getTarget(response);
  if (!callId || !callerId) return;
  const { handleCallNotificationAction } = await import("@/lib/callEngine");
  await handleCallNotificationAction(
    response.actionIdentifier as "accept_call" | "decline_call",
    {
      callId,
      callerId,
      callerName: callerName ?? "AfuChat user",
      callerAvatar: callerAvatar ?? null,
      chatId,
    },
    { myId: userId, myName: userName || "AfuChat user", myAvatar: userAvatar },
  );
}

export async function handleNotificationResponse(
  response: PushResponse,
  userId: string,
  userName = "AfuChat user",
  userAvatar: string | null = null,
) {
  if (response.actionIdentifier === PUSH_ACTION_MARK_READ) {
    const { categoryId } = getTarget(response);
    if (categoryId === PUSH_CATEGORY_MESSAGE) await markRead(response, userId);
    else await markNotificationRead(response, userId);
    return;
  }
  if (response.actionIdentifier === PUSH_ACTION_REPLY) {
    const text = response.userText?.trim();
    if (text) await sendSuggestedReply(response, userId, text, userName, userAvatar);
    return;
  }
  if (response.actionIdentifier === PUSH_ACTION_MUTE) {
    await muteChat(response, userId);
    return;
  }
  if (response.actionIdentifier === PUSH_ACTION_MUTE_CATEGORY) {
    await muteNotificationCategory(response, userId);
    return;
  }
  if (response.actionIdentifier === PUSH_ACTION_FOLLOW_BACK) {
    await followBackFromNotification(response, userId);
    return;
  }
  if (
    response.actionIdentifier === PUSH_ACTION_ACCEPT_CALL ||
    response.actionIdentifier === PUSH_ACTION_DECLINE_CALL
  ) {
    await handleCallAction(response, userId, userName, userAvatar);
  }
}

function defineBackgroundTask() {
  if (Platform.OS === "web" || isExpoGo()) return;
  try {
    const TaskManager = require("expo-task-manager") as typeof import("expo-task-manager");
    TaskManager.defineTask(PUSH_BACKGROUND_TASK, async ({ data, error }: any) => {
      if (error || !data) return;
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id;
      if (!userId) return;
      await cacheIncomingMessageFromPush(data as PushResponse, userId);
      if (typeof data.actionIdentifier === "string") {
        if (
          data.actionIdentifier === PUSH_ACTION_REPLY ||
          data.actionIdentifier === PUSH_ACTION_MUTE ||
          data.actionIdentifier === PUSH_ACTION_MUTE_CATEGORY ||
          data.actionIdentifier === PUSH_ACTION_MARK_READ ||
          data.actionIdentifier === PUSH_ACTION_FOLLOW_BACK ||
          data.actionIdentifier === PUSH_ACTION_DECLINE_CALL
        ) {
          await handleNotificationResponse(data as PushResponse, userId);
        }
        await acknowledgeNotificationDelivery(data as PushResponse, userId);
        return;
      }
      await acknowledgeNotificationDelivery(data as PushResponse, userId);
    });

    // Register once for both incoming background notifications and their
    // action responses. This module can be imported by the root layout and
    // notification manager, so registration must remain idempotent.
    const notifications = getNotifications();
    if (notifications?.registerTaskAsync) {
      backgroundTaskRegistration = notifications.registerTaskAsync(PUSH_BACKGROUND_TASK)
        .then(() => undefined)
        .catch((error) => {
          if (__DEV__) console.warn("[push] background action task registration failed", error);
        });
    }
  } catch (error) {
    if (__DEV__) console.warn("[push] background action task unavailable", error);
  }
}
defineBackgroundTask();

export function configurePushNotifications(): Promise<void> {
  const notifications = getNotifications();
  if (!notifications) return Promise.resolve();
  if (notificationConfiguration) return notificationConfiguration;

  notificationConfiguration = (async () => {
    if (!backgroundTaskRegistration && notifications.registerTaskAsync) {
      backgroundTaskRegistration = notifications.registerTaskAsync(PUSH_BACKGROUND_TASK)
        .then(() => undefined)
        .catch((error) => {
          if (__DEV__) console.warn("[push] background action task registration failed", error);
        });
    }
    await backgroundTaskRegistration;
    notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notification.request.content.data ?? {};
        const categoryId = data.categoryId ?? data.category_id;
        const chatId = data.chatId ?? data.chat_id;
        const isOpenMessageChat = AppState.currentState === "active" &&
          typeof chatId === "string" &&
          chatId === getActiveChatId() &&
          (categoryId == null || categoryId === PUSH_CATEGORY_MESSAGE);
        return {
          shouldShowBanner: !isOpenMessageChat,
          shouldShowList: !isOpenMessageChat,
          shouldPlaySound: !isOpenMessageChat,
          shouldSetBadge: !isOpenMessageChat,
        };
      },
    });

    await Promise.all([
      notifications.setNotificationCategoryAsync(PUSH_CATEGORY_MESSAGE, [
        { identifier: PUSH_ACTION_REPLY, buttonTitle: "Reply", textInput: { submitButtonTitle: "Send", placeholder: "Reply..." }, options: { opensAppToForeground: false } },
        { identifier: PUSH_ACTION_MUTE, buttonTitle: "Mute chat", options: { opensAppToForeground: false } },
        { identifier: PUSH_ACTION_MARK_READ, buttonTitle: "Mark as read", options: { opensAppToForeground: false } },
      ]),
      notifications.setNotificationCategoryAsync(PUSH_CATEGORY_CALL, [
        { identifier: PUSH_ACTION_ACCEPT_CALL, buttonTitle: "Answer", options: { opensAppToForeground: true } },
        { identifier: PUSH_ACTION_DECLINE_CALL, buttonTitle: "Decline", options: { opensAppToForeground: false, isDestructive: true } },
        { identifier: PUSH_ACTION_MUTE_CATEGORY, buttonTitle: "Mute calls", options: { opensAppToForeground: false } },
      ]),
      notifications.setNotificationCategoryAsync(PUSH_CATEGORY_SOCIAL, [
        { identifier: PUSH_ACTION_MUTE_CATEGORY, buttonTitle: "Mute social", options: { opensAppToForeground: false } },
        { identifier: PUSH_ACTION_OPEN, buttonTitle: "View", options: { opensAppToForeground: true } },
      ]),
      notifications.setNotificationCategoryAsync(PUSH_CATEGORY_SOCIAL_FOLLOW, [
        { identifier: PUSH_ACTION_FOLLOW_BACK, buttonTitle: "Follow back", options: { opensAppToForeground: false } },
        { identifier: PUSH_ACTION_MUTE_CATEGORY, buttonTitle: "Mute social", options: { opensAppToForeground: false } },
      ]),
      notifications.setNotificationCategoryAsync(PUSH_CATEGORY_COMMERCE, [
        { identifier: PUSH_ACTION_MUTE_CATEGORY, buttonTitle: "Mute payments", options: { opensAppToForeground: false } },
        { identifier: PUSH_ACTION_OPEN, buttonTitle: "View", options: { opensAppToForeground: true } },
      ]),
    ]);

    if (Platform.OS === "android") {
      const importance = {
        MAX: notifications.AndroidImportance.MAX,
        DEFAULT: notifications.AndroidImportance.DEFAULT,
      } as const;
      if (notifications.setNotificationChannelGroupAsync) {
        await Promise.all(Object.values(PUSH_ANDROID_CHANNEL_GROUPS).map((group) =>
          notifications.setNotificationChannelGroupAsync?.(group.id, {
            name: group.name,
            description: group.description,
          })
        ));
      }
      await Promise.all(Object.values(PUSH_ANDROID_CHANNELS).map((channel) =>
        notifications.setNotificationChannelAsync(channel.id, {
          name: channel.name,
          importance: importance[channel.importance],
          groupId: channel.groupId,
          vibrationPattern: [0, 250, 250, 250],
          sound: "default",
        })
      ));
    }
  })().catch((error) => {
    notificationConfiguration = null;
    throw error;
  });
  return notificationConfiguration;
}

export async function registerPushToken(): Promise<string | null> {
  // Expo Go on Android no longer exposes remote push token registration.
  if (isExpoGo()) return null;
  const notifications = getNotifications();
  if (!notifications || Platform.OS === "web" || !Device.isDevice) return null;
  await configurePushNotifications();
  const current = await notifications.getPermissionsAsync();
  const permission = (current as any).status === "granted" ? current : await notifications.requestPermissionsAsync();
  if ((permission as any).status !== "granted") return null;
  const token = await notifications.getDevicePushTokenAsync();
  if (token.type !== Platform.OS || typeof token.data !== "string" || token.data.length < 20 || /^(Expo|Exponent)PushToken\[/.test(token.data)) {
    throw new Error("The native build did not return a direct FCM token.");
  }
  const { error } = await supabase.functions.invoke("register-push-token", {
    body: { token: token.data, platform: Platform.OS, provider: "fcm", appVersion: Constants.expoConfig?.version ?? "" },
  });
  if (error) throw error;
  return token.data;
}

export function addNotificationResponseListener(listener: (response: PushResponse) => void) {
  return getNotifications()?.addNotificationResponseReceivedListener(listener as any) ?? null;
}

export function addNotificationReceivedListener(listener: (notification: any) => void) {
  return getNotifications()?.addNotificationReceivedListener(listener) ?? null;
}

export async function getLastNotificationResponse() {
  const response = await getNotifications()?.getLastNotificationResponseAsync();
  if (!response) return response as null | undefined;
  return response as PushResponse;
}

export function clearLastNotificationResponse() {
  try {
    getNotifications()?.clearLastNotificationResponse?.();
  } catch (error) {
    if (__DEV__) console.warn("[push] could not clear last response", error);
  }
}

export function getNotificationTarget(response: PushResponse) {
  return getTarget(response);
}

export async function dismissChatNotifications(chatId: string) {
  const notifications = getNotifications();
  if (!notifications || !chatId) return;
  try {
    const presented = await notifications.getPresentedNotificationsAsync();
    const identifiers = presented
      .filter((notification) => {
        const data = notification.request.content.data ?? {};
        const notificationChatId = data.chatId ?? data.chat_id;
        const categoryId = data.categoryId ?? data.category_id;
        return notificationChatId === chatId &&
          (categoryId == null || categoryId === PUSH_CATEGORY_MESSAGE);
      })
      .map((notification) => notification.request.identifier)
      .filter((identifier): identifier is string => Boolean(identifier));
    await Promise.all(identifiers.map((identifier) => notifications.dismissNotificationAsync(identifier)));
  } catch (error) {
    if (__DEV__) console.warn("[push] could not clear chat notifications", error);
  }
}

export async function syncActiveChatNotificationPresence(
  userId: string,
  chatId: string,
  isActive: boolean,
) {
  // Presence only suppresses remote pushes, which are unavailable in Expo Go.
  if (!userId || !chatId || isExpoGo()) return;
  try {
    // A cached user can outlive its session (expired or signed out). The table
    // is granted to `authenticated` only, so calling it as `anon` is denied.
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    if (isActive) {
      const now = new Date();
      const { error } = await supabase.from("active_chat_notification_presence").upsert({
        user_id: userId,
        chat_id: chatId,
        updated_at: now.toISOString(),
        expires_at: new Date(now.getTime() + 60_000).toISOString(),
      }, { onConflict: "user_id" });
      if (error && __DEV__) console.warn("[push] active-chat presence update failed", error.message);
      return;
    }
    const { error } = await supabase
      .from("active_chat_notification_presence")
      .delete()
      .eq("user_id", userId)
      .eq("chat_id", chatId);
    if (error && __DEV__) console.warn("[push] active-chat presence clear failed", error.message);
  } catch (error) {
    if (__DEV__) console.warn("[push] active-chat presence sync failed", error);
  }
}

export type NotifyChatRecipientsParams = {
  recipientIds: string[];
  senderName: string;
  senderAvatarUrl?: string | null;
  body: string;
  chatId: string;
  messageId: string;
  senderId?: string;
  attachmentUrl?: string | null;
  attachmentType?: string | null;
};

export async function notifyChatRecipients(params: NotifyChatRecipientsParams) {
  const recipientUserIds = [...new Set(params.recipientIds)].filter((id) => id && id !== params.senderId);
  if (!recipientUserIds.length) return;
  const { error } = await supabase.functions.invoke("send-push-notification", {
    body: {
      recipientUserIds,
      senderId: params.senderId,
      senderName: params.senderName,
      senderAvatarUrl: params.senderAvatarUrl ?? null,
      body: params.body,
      chatId: params.chatId,
      messageId: params.messageId,
      attachmentUrl: params.attachmentUrl ?? null,
      attachmentType: params.attachmentType ?? null,
      categoryId: PUSH_CATEGORY_MESSAGE,
      data: { chatId: params.chatId, messageId: params.messageId, categoryId: PUSH_CATEGORY_MESSAGE },
    },
  });
  if (error && __DEV__) console.warn("[push] delivery request failed", error.message);
}

export type NotifyCallRecipientParams = {
  recipientId: string;
  senderId: string;
  callerName: string;
  callerAvatar?: string | null;
  callId: string;
  chatId?: string | null;
};

export async function notifyCallRecipient(params: NotifyCallRecipientParams) {
  if (!params.recipientId || !params.senderId || params.recipientId === params.senderId) return;
  // A ringing call is a silent data push: it wakes the app so the phone rings
  // and never posts a notification banner.
  const { error } = await supabase.functions.invoke("send-push-notification", {
    body: {
      recipientUserIds: [params.recipientId],
      senderId: params.senderId,
      senderName: params.callerName,
      senderAvatarUrl: params.callerAvatar ?? null,
      callId: params.callId,
      chatId: params.chatId ?? null,
      categoryId: PUSH_CATEGORY_CALL,
      callEvent: "ringing",
      channelId: PUSH_ANDROID_CHANNELS.calls.id,
      data: {
        callId: params.callId,
        callEvent: "ringing",
        callerId: params.senderId,
        callerName: params.callerName,
        callerAvatar: params.callerAvatar ?? "",
        chatId: params.chatId ?? "",
        categoryId: PUSH_CATEGORY_CALL,
      },
    },
  });
  if (error && __DEV__) console.warn("[push] call delivery request failed", error.message);
}

export type NotifyMissedCallParams = {
  recipientId: string;
  callerId: string;
  callerName: string;
  callerAvatar?: string | null;
  callId: string;
  chatId?: string | null;
};

/** Only a call the recipient never answered raises a notification. */
export async function notifyMissedCall(params: NotifyMissedCallParams) {
  if (!params.recipientId || !params.callerId || params.recipientId === params.callerId) return;
  const { error } = await supabase.functions.invoke("send-push-notification", {
    body: {
      recipientUserIds: [params.recipientId],
      senderId: params.callerId,
      senderName: params.callerName,
      senderAvatarUrl: params.callerAvatar ?? null,
      title: "Missed call",
      body: params.callerName ? `${params.callerName} · Voice call` : "Voice call",
      callId: params.callId,
      chatId: params.chatId ?? null,
      categoryId: PUSH_CATEGORY_CALL,
      callEvent: "missed",
      channelId: PUSH_ANDROID_CHANNELS.calls.id,
      data: {
        callId: params.callId,
        callEvent: "missed",
        callerId: params.callerId,
        callerName: params.callerName,
        callerAvatar: params.callerAvatar ?? "",
        chatId: params.chatId ?? "",
        categoryId: PUSH_CATEGORY_CALL,
      },
    },
  });
  if (error && __DEV__) console.warn("[push] missed call delivery request failed", error.message);
}
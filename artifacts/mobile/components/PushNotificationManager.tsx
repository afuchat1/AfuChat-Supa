import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import { useAuth } from "@/context/AuthContext";
import { safeRouter } from "@/lib/navUtils";
import { RecentEventGate } from "@/lib/navigationDedupe";
import {
  addNotificationResponseListener,
  addNotificationReceivedListener,
  acknowledgeNotificationDelivery,
  cacheIncomingMessageFromPush,
  clearLastNotificationResponse,
  configurePushNotifications,
  dismissChatNotifications,
  getLastNotificationResponse,
  getNotificationTarget,
  handleNotificationResponse,
  registerPushToken,
  PUSH_ACTION_ACCEPT_CALL,
  PUSH_ACTION_DEFAULT,
  PUSH_ACTION_OPEN,
} from "@/lib/pushNotifications";

const handledNotificationResponses = new RecentEventGate(15_000, 256);

function notificationResponseKey(response: any): string {
  const request = response?.notification?.request ?? response?.request;
  const content = request?.content ?? {};
  const data = content.data ?? response?.data ?? {};
  const stableData = data && typeof data === "object"
    ? Object.keys(data).sort().map((key) => [key, data[key]])
    : String(data);
  return JSON.stringify([
    request?.identifier ?? "",
    response?.actionIdentifier ?? "",
    response?.userText ?? "",
    content.title ?? "",
    content.body ?? "",
    stableData,
  ]);
}

export default function PushNotificationManager() {
  const { user, session, profile, isAuthenticated } = useAuth();

  useEffect(() => {
    if (
      Platform.OS === "web" ||
      !isAuthenticated ||
      !user?.id ||
      session?.user?.id !== user.id
    ) {
      return;
    }
    void configurePushNotifications().catch((error) => {
      if (__DEV__) console.warn("[push] notification setup failed", error);
    });
    let active = true;
    const handleResponse = async (response: any) => {
      if (!active) return;
      if (!handledNotificationResponses.claim(notificationResponseKey(response))) {
        clearLastNotificationResponse();
        return;
      }
      try {
        await handleNotificationResponse(
          response,
          user.id,
          profile?.display_name ?? "AfuChat user",
          profile?.avatar_url ?? null,
        );
        const target = getNotificationTarget(response);
        const shouldOpen =
          response.actionIdentifier === PUSH_ACTION_OPEN ||
          response.actionIdentifier === PUSH_ACTION_DEFAULT ||
          response.actionIdentifier === PUSH_ACTION_ACCEPT_CALL;
        if (shouldOpen) {
          if (target.callEvent === "missed") {
            // A missed call opens the conversation it came from; the call
            // itself is already over.
            if (target.chatId) {
              void dismissChatNotifications(target.chatId);
              safeRouter.navigate({ pathname: "/chat/[id]", params: { id: target.chatId } } as any);
            }
          } else if (response.actionIdentifier === PUSH_ACTION_ACCEPT_CALL && target.callId) {
            safeRouter.navigate({ pathname: "/call/[id]", params: { id: target.callId } } as any);
          } else if (target.callId) {
            safeRouter.navigate({ pathname: "/call/[id]", params: { id: target.callId } } as any);
          } else if (target.chatId) {
            void dismissChatNotifications(target.chatId);
            safeRouter.navigate({
              pathname: "/chat/[id]",
              params: {
                id: target.chatId,
                ...(target.messageId ? { messageId: target.messageId } : {}),
              },
            } as any);
          } else if (target.route) {
            safeRouter.navigate({
              pathname: target.route as any,
              params: target.route === "/stories/view"
                ? {
                    userId: target.storyOwnerId ?? target.entityId ?? "",
                    ...(target.storyId ? { storyId: target.storyId } : {}),
                  }
                : target.entityId
                  ? { id: target.entityId }
                  : undefined,
            } as any);
          }
        }
      } catch (error) {
        if (__DEV__) console.warn("[push] response handling failed", error);
      } finally {
        clearLastNotificationResponse();
      }
    };
    const responseSubscription = addNotificationResponseListener((response) => {
      void handleResponse(response);
    });
    const deliverySubscription = addNotificationReceivedListener((notification) => {
      void cacheIncomingMessageFromPush({ notification } as any, user.id);
      void acknowledgeNotificationDelivery({ notification } as any, user.id);
    });
    getLastNotificationResponse().then((response) => {
      if (response) void handleResponse(response);
    }).catch(() => {});
    const register = () => {
      if (active) registerPushToken().catch((error) => {
        if (__DEV__) console.warn("[push] registration failed", error);
      });
    };
    const timer = setTimeout(register, 1500);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") register();
    });
    return () => {
      active = false;
      clearTimeout(timer);
      subscription.remove();
      responseSubscription?.remove();
      deliverySubscription?.remove();
    };
  }, [
    isAuthenticated,
    user?.id,
    session?.user?.id,
    profile?.display_name,
    profile?.avatar_url,
  ]);

  return null;
}
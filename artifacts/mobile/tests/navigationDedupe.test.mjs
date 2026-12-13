import test from "node:test";
import assert from "node:assert/strict";
import {
  incomingLinkEventKey,
  NavigationRouteGate,
  RecentEventGate,
  routeIdentityFromHref,
  routeIdentityFromLocation,
  routeScreenIdentityFromHref,
  routeScreenIdentityFromLocation,
  shouldReplaceChainHistory,
} from "../lib/navigationDedupe.ts";
import { performBackNavigation } from "../lib/backNavigation.ts";

test("shared back logic prefers history and only replaces when history is absent", () => {
  const calls = [];
  const adapter = {
    canGoBack: () => true,
    back: () => calls.push("back"),
    replace: (href) => calls.push(`replace:${href}`),
  };

  performBackNavigation(adapter, "/apps");
  assert.deepEqual(calls, ["back"]);

  calls.length = 0;
  performBackNavigation({ ...adapter, canGoBack: () => false }, "/apps");
  assert.deepEqual(calls, ["replace:/apps"]);

  calls.length = 0;
  performBackNavigation({ ...adapter, canGoBack: () => false });
  assert.deepEqual(calls, ["back"]);
});

test("route identity removes Expo route groups and resolves dynamic params", () => {
  assert.equal(
    routeIdentityFromHref({ pathname: "/(tabs)/chats" }),
    routeIdentityFromLocation("/chats"),
  );
  assert.equal(
    routeIdentityFromHref({
      pathname: "/chat/[id]",
      params: { id: "conversation-123", messageId: "message-456" },
    }),
    routeIdentityFromLocation("/chat/conversation-123", {
      id: "conversation-123",
      messageId: "message-456",
    }),
  );
});

test("different entities and query destinations remain distinct", () => {
  const first = routeIdentityFromHref({
    pathname: "/contact/[id]",
    params: { id: "person-one" },
  });
  const second = routeIdentityFromHref({
    pathname: "/contact/[id]",
    params: { id: "person-two" },
  });
  const searchA = routeIdentityFromHref({ pathname: "/app/afusearch", params: { q: "cats" } });
  const searchB = routeIdentityFromHref({ pathname: "/app/afusearch", params: { q: "dogs" } });

  assert.notEqual(first, second);
  assert.notEqual(searchA, searchB);
});

test("equivalent Android and web app links share one event key", () => {
  const key = incomingLinkEventKey("afuchat://chat/conversation-123?source=push");
  assert.equal(
    key,
    incomingLinkEventKey("afuchat:///chat/conversation-123?source=push"),
  );
  assert.equal(
    key,
    incomingLinkEventKey("https://afuchat.com/chat/conversation-123?source=push"),
  );
});

test("recent event gate rejects repeats but allows later intentional opens", () => {
  const gate = new RecentEventGate(5_000, 4);

  assert.equal(gate.claim("notification-1", 1_000), true);
  assert.equal(gate.claim("notification-1", 4_000), false);
  assert.equal(gate.claim("notification-1", 7_000), true);
});

test("route gate skips an active page and reuses a visited stack destination", () => {
  const gate = new NavigationRouteGate(5_000, 10);
  const chat = routeIdentityFromHref({
    pathname: "/chat/[id]",
    params: { id: "conversation-123" },
  });
  const chatScreen = routeScreenIdentityFromHref({
    pathname: "/chat/[id]",
    params: { id: "conversation-123" },
  });
  const discover = routeIdentityFromLocation("/discover");
  const discoverScreen = routeScreenIdentityFromLocation("/discover");

  assert.deepEqual(gate.decide("push", chat, chatScreen, 1_000), {
    skip: false,
    reuseVisitedRoute: false,
  });
  assert.deepEqual(gate.decide("push", chat, chatScreen, 2_000), {
    skip: true,
    reuseVisitedRoute: false,
  });
  gate.updateCurrentRoute(chat, chatScreen);
  assert.deepEqual(gate.decide("push", chat, chatScreen, 20_000), {
    skip: true,
    reuseVisitedRoute: false,
  });
  gate.updateCurrentRoute(discover, discoverScreen);
  assert.deepEqual(gate.decide("push", chat, chatScreen, 21_000), {
    skip: false,
    reuseVisitedRoute: true,
  });
});

test("forwarding through several pages and returning does not suppress a valid route", () => {
  const gate = new NavigationRouteGate(5_000, 20);
  const routes = ["/(tabs)/chats", "/settings/security", "/profile/edit", "/post/post-7"];
  const identities = routes.map((route) => routeIdentityFromHref(route));
  const screens = routes.map((route) => routeScreenIdentityFromHref(route));

  gate.updateCurrentRoute(identities[0], screens[0]);
  for (let index = 1; index < routes.length; index += 1) {
    assert.deepEqual(gate.decide("push", identities[index], screens[index], 1_000 + index), {
      skip: false,
      reuseVisitedRoute: false,
    });
    gate.updateCurrentRoute(identities[index], screens[index]);
  }

  // Simulate back navigation to an earlier screen, then reopen an already
  // visited destination without adding another copy to the stack.
  gate.updateCurrentRoute(identities[2], screens[2]);
  assert.deepEqual(gate.decide("push", identities[3], screens[3], 2_000), {
    skip: false,
    reuseVisitedRoute: true,
  });
  assert.deepEqual(gate.decide("push", identities[1], screens[1], 2_001), {
    skip: false,
    reuseVisitedRoute: true,
  });
});

test("query changes reuse the current screen instead of stacking a copy", () => {
  const gate = new NavigationRouteGate();
  const current = routeIdentityFromHref({
    pathname: "/app/afusearch",
    params: { q: "cats" },
  });
  const target = routeIdentityFromHref({
    pathname: "/app/afusearch",
    params: { q: "dogs" },
  });
  const screen = routeScreenIdentityFromHref("/app/afusearch");

  gate.updateCurrentRoute(current, screen);
  assert.deepEqual(gate.decide("push", target, screen), {
    skip: false,
    reuseVisitedRoute: true,
  });
});

test("notification and deep-link variants reuse the same exact chat page", () => {
  const gate = new NavigationRouteGate(5_000, 10);
  const deepLinkChat = routeIdentityFromHref({
    pathname: "/chat/[id]",
    params: { id: "conversation-123" },
  });
  const notificationChat = routeIdentityFromHref({
    pathname: "/chat/[id]",
    params: { id: "conversation-123", messageId: "message-456" },
  });
  const anotherChat = routeIdentityFromHref({
    pathname: "/chat/[id]",
    params: { id: "conversation-789", messageId: "message-456" },
  });
  const chatPage = routeScreenIdentityFromHref({
    pathname: "/chat/[id]",
    params: { id: "conversation-123" },
  });
  const anotherChatPage = routeScreenIdentityFromHref({
    pathname: "/chat/[id]",
    params: { id: "conversation-789" },
  });

  gate.updateCurrentRoute(deepLinkChat, chatPage);
  assert.deepEqual(gate.decide("push", notificationChat, chatPage, 10_000), {
    skip: false,
    reuseVisitedRoute: true,
  });
  assert.deepEqual(gate.decide("push", anotherChat, anotherChatPage, 10_001), {
    skip: false,
    reuseVisitedRoute: false,
  });

  const pendingGate = new NavigationRouteGate(5_000, 10);
  assert.deepEqual(pendingGate.decide("push", notificationChat, chatPage, 20_000), {
    skip: false,
    reuseVisitedRoute: false,
  });
  assert.deepEqual(
    pendingGate.decide(
      "push",
      routeIdentityFromHref({
        pathname: "/chat/[id]",
        params: { id: "conversation-123", messageId: "message-789" },
      }),
      chatPage,
      20_001,
    ),
    {
      skip: true,
      reuseVisitedRoute: false,
    },
  );
});

test("a sub-page stacks on the chain root so Back returns to it", () => {
  // profile → followers → Back → profile
  assert.equal(shouldReplaceChainHistory("/followers", "/@john"), false);
  assert.equal(shouldReplaceChainHistory("/@john", "/followers"), false);
  // profile → chat → Back → profile (a profile page is a chain root)
  assert.equal(shouldReplaceChainHistory("/chat/conversation-123", "/@john"), false);
  assert.equal(shouldReplaceChainHistory("/chat/conversation-123", "/contact/user-1"), false);
  assert.equal(shouldReplaceChainHistory("/followers", "/contact/user-1"), false);
  // settings → privacy → Back → settings
  assert.equal(shouldReplaceChainHistory("/settings/privacy", "/settings"), false);
  // chat → its own info page → Back → chat
  assert.equal(
    shouldReplaceChainHistory("/chat-info/conversation-123", "/chat/conversation-123"),
    false,
  );
  assert.equal(
    shouldReplaceChainHistory(
      "/chat-info/appearance/conversation-123",
      "/chat-info/conversation-123",
    ),
    false,
  );
  // The chats list is the chat's home and stays in history.
  assert.equal(shouldReplaceChainHistory("/chat/conversation-123", "/chats"), false);
  assert.equal(shouldReplaceChainHistory("/chat/conversation-123", "/"), false);
  assert.equal(shouldReplaceChainHistory("/chats", "/chat/conversation-123"), false);
});

test("leaving a sub-page for another chain erases the page left behind", () => {
  // profile → followers → chat → Back → profile (the followers page is gone)
  assert.equal(shouldReplaceChainHistory("/chat/conversation-123", "/followers"), true);
  // The chain root underneath is kept.
  assert.equal(shouldReplaceChainHistory("/chat/conversation-123", "/@john"), false);
  assert.equal(shouldReplaceChainHistory("/@john", "/post/post-7"), true);
  assert.equal(shouldReplaceChainHistory("/settings/privacy", "/chat/conversation-123"), true);
  // A root page always stays underneath the page opened from it.
  assert.equal(shouldReplaceChainHistory("/settings/privacy", "/discover"), false);
  assert.equal(shouldReplaceChainHistory("/post/post-7", "/chats"), false);
});

test("sibling pages replace each other app-wide instead of stacking", () => {
  // chat A → chat B → Back → wherever chat A came from.
  assert.equal(
    shouldReplaceChainHistory("/chat/conversation-456", "/chat/conversation-123"),
    true,
  );
  // Two settings sub-pages, two posts, two profiles.
  assert.equal(
    shouldReplaceChainHistory("/settings/security", "/settings/privacy"),
    true,
  );
  assert.equal(shouldReplaceChainHistory("/post/post-8", "/post/post-7"), true);
  assert.equal(shouldReplaceChainHistory("/@jane", "/@john"), true);
  assert.equal(shouldReplaceChainHistory("/contact/user-2", "/contact/user-1"), true);
  assert.equal(shouldReplaceChainHistory("/app/app-two", "/app/app-one"), true);
  // A conversation's info page for another conversation is a sibling too.
  assert.equal(
    shouldReplaceChainHistory("/chat-info/conversation-456", "/chat/conversation-123"),
    true,
  );
});

test("the picker and search screens belong to the chats chain", () => {
  assert.equal(shouldReplaceChainHistory("/chat/conversation-123", "/chat/search"), true);
  assert.equal(shouldReplaceChainHistory("/chat/conversation-123", "/chat/new"), true);
  assert.equal(shouldReplaceChainHistory("/chat/search", "/chat/conversation-123"), true);
  assert.equal(shouldReplaceChainHistory("/chat/search", "/chats"), false);
  assert.equal(shouldReplaceChainHistory("/chat/new", "/chats"), false);
});

test("the same screen never replaces itself", () => {
  assert.equal(shouldReplaceChainHistory("/chats", "/chats"), false);
  assert.equal(
    shouldReplaceChainHistory("/chat/conversation-123", "/chat/conversation-123"),
    false,
  );
});

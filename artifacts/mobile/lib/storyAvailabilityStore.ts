/**
 * Module-level index of who currently has an active story, and how many of
 * their stories this viewer has already seen.
 *
 * Avatars read it synchronously: the ring is drawn from the same numbers, and a
 * tap on an avatar opens the story before the profile only while something is
 * still unviewed.
 */
import { useEffect, useState } from "react";

export type StoryAvailability = { storyCount: number; seenCount: number };

const _byUser = new Map<string, StoryAvailability>();
const _listeners = new Set<() => void>();
// The signed-in viewer. Their own avatar never shows a story ring — rings are
// for other people's avatars on public surfaces.
let _viewerId: string | null = null;

function notify() {
  _listeners.forEach((fn) => fn());
}

/** Replaces the whole index (called after every server refresh). */
export function setStoryAvailability(next: Map<string, StoryAvailability>): void {
  _byUser.clear();
  next.forEach((value, key) => _byUser.set(key, value));
  notify();
}

/** Registers the signed-in viewer so their own avatar can skip the ring. */
export function setStoryViewerId(viewerId: string | null): void {
  if (_viewerId === viewerId) return;
  _viewerId = viewerId;
  notify();
}

export function getStoryAvailability(userId?: string | null): StoryAvailability | null {
  if (!userId || userId === _viewerId) return null;
  return _byUser.get(userId) ?? null;
}

/** True when the user has at least one live story, viewed or not. */
export function hasActiveStory(userId?: string | null): boolean {
  return getStoryAvailability(userId) !== null;
}

/** True when the user has a live story this viewer has not opened yet. */
export function hasUnviewedStory(userId?: string | null): boolean {
  const entry = getStoryAvailability(userId);
  return !!entry && entry.seenCount < entry.storyCount;
}

/** Marks every live story of these users as seen without a server round trip. */
export function markUserStoriesSeen(userIds: Iterable<string>): void {
  let changed = false;
  for (const id of userIds) {
    const entry = _byUser.get(id);
    if (entry && entry.seenCount < entry.storyCount) {
      _byUser.set(id, { ...entry, seenCount: entry.storyCount });
      changed = true;
    }
  }
  if (changed) notify();
}

export function subscribeStoryAvailability(fn: () => void): () => void {
  _listeners.add(fn);
  return () => {
    _listeners.delete(fn);
  };
}

/** Re-renders the calling component whenever the story index changes. */
export function useStoryAvailability(userId?: string | null): StoryAvailability | null {
  const [, bump] = useState(0);
  useEffect(() => subscribeStoryAvailability(() => bump((n) => n + 1)), []);
  return getStoryAvailability(userId);
}

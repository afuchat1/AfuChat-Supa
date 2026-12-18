import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from "react-native";

/**
 * Remembers the scroll position of each section of a page that swaps its
 * content inside a single ScrollView.
 *
 * AfuMusic and AfuFootball both render every section into one ScrollView.
 * Changing section replaces the children, the browser clamps the offset to the
 * shorter page, and returning to a long list lands at the top. This keeps the
 * offset per section and puts it back when that section is shown again.
 *
 * The offsets live outside the component, so a section also returns to where
 * the person left it when the screen was unmounted in between (AfuFootball's
 * Search tab is a separate screen).
 */
const offsets = new Map<string, number>();

/** How long a restored offset is re-applied while the section fills with data. */
const RESTORE_WINDOW_MS = 2_000;
/** A scroll this far from the restored offset is the person scrolling, not a clamp. */
const USER_SCROLL_DISTANCE = 40;

// Static export evaluates screens in Node, where a layout effect would warn.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function useSectionScrollMemory(memoryKey: string, activeKey: string) {
  const slot = `${memoryKey}:${activeKey}`;
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const keyRef = useRef(activeKey);
  const yRef = useRef(offsets.get(slot) ?? 0);
  const restoreRef = useRef<number | null>(yRef.current > 0 ? yRef.current : null);

  // Freeze the outgoing section's offset while rendering, before the content is
  // replaced and the browser clamps the offset of the new, shorter page.
  if (keyRef.current !== activeKey) {
    offsets.set(`${memoryKey}:${keyRef.current}`, yRef.current);
    keyRef.current = activeKey;
    const target = offsets.get(slot) ?? 0;
    yRef.current = target;
    restoreRef.current = target > 0 ? target : null;
  }

  const applyOffset = useCallback(() => {
    const target = restoreRef.current;
    if (target === null) return;
    scrollRef.current?.scrollTo({ y: target, animated: false });
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (restoreRef.current === null) return;
    applyOffset();
    // A section can shrink (its list goes back to loading) and grow again, and
    // each shrink clamps the offset. Keep re-applying while it settles.
    const deadline = Date.now() + RESTORE_WINDOW_MS;
    const timer = setInterval(() => {
      if (restoreRef.current === null || Date.now() > deadline) {
        restoreRef.current = null;
        clearInterval(timer);
        return;
      }
      applyOffset();
    }, 100);
    return () => clearInterval(timer);
  }, [activeKey, applyOffset]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      yRef.current = y;
      const target = restoreRef.current;
      if (target === null) {
        offsets.set(`${memoryKey}:${keyRef.current}`, y);
        return;
      }
      // Scrolling away from the restored offset means the person took over.
      // Landing back at the top is the content clamp, so keep the target.
      if (y > 0 && Math.abs(y - target) > USER_SCROLL_DISTANCE) {
        restoreRef.current = null;
        offsets.set(`${memoryKey}:${keyRef.current}`, y);
      }
    },
    [memoryKey],
  );

  return { scrollRef, onScroll };
}

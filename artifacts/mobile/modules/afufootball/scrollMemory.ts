/**
 * Remembers where each football list was scrolled to.
 *
 * The sections are separate screens now, so switching tabs unmounts the list.
 * This keeps the offset per section (outside React) and puts it back once the
 * cached data has rendered, instead of dropping people at the top of a long
 * fixture list every time they come back.
 */
import { useCallback, useRef } from "react";
import type { FlatList, NativeScrollEvent, NativeSyntheticEvent } from "react-native";

const offsets = new Map<string, number>();

export function useListScrollMemory(key: string) {
  const ref = useRef<FlatList<any>>(null);
  const restored = useRef(false);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offsets.set(key, event.nativeEvent.contentOffset.y);
    },
    [key],
  );

  const onScrollBeginDrag = useCallback(() => {
    // A real scroll wins over the remembered offset.
    restored.current = true;
  }, []);

  const onContentSizeChange = useCallback(
    (_width: number, height: number) => {
      if (restored.current) return;
      const target = offsets.get(key) ?? 0;
      if (target > 0 && height > target) {
        ref.current?.scrollToOffset({ offset: target, animated: false });
        restored.current = true;
      }
    },
    [key],
  );

  return { listRef: ref, onScroll, onScrollBeginDrag, onContentSizeChange };
}

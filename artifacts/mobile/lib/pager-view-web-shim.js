/**
 * Web stub for react-native-pager-view.
 * On web, pager-view imports RN internals (codegenNativeCommands → ReactFabric)
 * which Metro cannot bundle for the web platform. This shim replaces the entire
 * package with a simple View-based container so the app shell can render.
 *
 * Exposes setPage() via useImperativeHandle so callers like discover.tsx can
 * programmatically switch pages without crashing on web.
 *
 * Pass scrollEnabled={false} to keep only the selected page on screen. The
 * pager then never becomes a full-width horizontal strip, so the page itself
 * cannot be dragged sideways — only content inside the active page scrolls.
 */
import React from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";

const PagerView = React.forwardRef(function PagerView(
  {
    children,
    style,
    initialPage = 0,
    onPageSelected,
    onPageScroll,
    scrollEnabled = true,
    overdrag,
    ...rest
  },
  ref
) {
  const pages = React.Children.toArray(children);
  const { width } = useWindowDimensions();
  const maxPage = Math.max(0, pages.length - 1);
  const clampPage = (index) => Math.max(0, Math.min(index, maxPage));
  const [page, setPageState] = React.useState(() => clampPage(initialPage));
  const onPageSelectedRef = React.useRef(onPageSelected);
  onPageSelectedRef.current = onPageSelected;
  const onPageScrollRef = React.useRef(onPageScroll);
  onPageScrollRef.current = onPageScroll;
  const scrollRef = React.useRef(null);

  React.useImperativeHandle(ref, () => ({
    setPage(index) {
      const next = clampPage(index);
      setPageState(next);
      scrollRef.current?.scrollTo({ x: width * next, animated: true });
    },
  }));

  React.useEffect(() => {
    onPageSelectedRef.current?.({ nativeEvent: { position: page } });
    // Without the horizontal strip there is no scroll event to move a caller's
    // tab indicator, so report the settled page directly.
    if (!scrollEnabled) {
      onPageScrollRef.current?.({ nativeEvent: { position: page, offset: 0 } });
    }
  }, [page, scrollEnabled]);

  if (!scrollEnabled) {
    return (
      <View style={[{ flex: 1, overflow: "hidden" }, style]} {...rest}>
        {pages.map((child, index) => (
          <View
            key={index}
            style={[StyleSheet.absoluteFill, index === page ? null : styles.hidden]}
          >
            {child}
          </View>
        ))}
      </View>
    );
  }

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      pagingEnabled
      scrollEnabled={scrollEnabled}
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={16}
      style={[{ flex: 1, overflow: "hidden" }, style]}
      contentContainerStyle={{ width: width * pages.length, flexGrow: 1 }}
      onScroll={(event) => {
        const x = event.nativeEvent.contentOffset.x;
        const rawPage = width > 0 ? x / width : 0;
        const position = Math.max(0, Math.min(pages.length - 1, Math.floor(rawPage)));
        onPageScrollRef.current?.({
          nativeEvent: { position, offset: Math.max(0, Math.min(1, rawPage - position)) },
        });
      }}
      onMomentumScrollEnd={(event) => {
        const next = width > 0
          ? Math.max(0, Math.min(pages.length - 1, Math.round(event.nativeEvent.contentOffset.x / width)))
          : 0;
        setPageState(next);
      }}
      {...rest}
    >
      {pages.map((child, index) => (
        <View key={index} style={{ width, flex: 1 }}>
          {child}
        </View>
      ))}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  hidden: { display: "none" },
});

PagerView.displayName = "PagerView";
export default PagerView;
export { PagerView };

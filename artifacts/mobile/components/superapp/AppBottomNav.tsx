import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { router, useLocalSearchParams, usePathname } from "expo-router";
import { safeRouter } from "@/lib/navUtils";
import { appRouteHrefMatchesLocation, resolveAppRouteAction } from "@/lib/superapp/appNavigation";
import {
  FloatingNavIndicator,
  FloatingNavSurface,
  floatingNavigationStyles,
} from "@/components/ui/FloatingNavSurface";
import { MUSIC_BAR_ROW_HEIGHT, MusicBarRow, useGlobalMusicPlayer } from "@/components/GlobalMusicPlayer";
import type { FullAppId } from "@/lib/superapp/appRouteIds";

/** Height of the floating navigation pill itself, without the music row. */
export const APP_NAV_PILL_HEIGHT = 56;
/** Breathing room kept between the pill and the content above it. */
export const APP_NAV_PILL_GAP = 8;

/**
 * Screen space the floating pill occupies from the bottom edge of the shell.
 * Mirrors FloatingNavSurface's own bottom offset so the app shell can reserve
 * exactly that much and no list row ever scrolls underneath the bar.
 */
export function appNavReservedSpace(insetsBottom: number, hasMusicRow: boolean): number {
  return (
    APP_NAV_PILL_HEIGHT +
    (hasMusicRow ? MUSIC_BAR_ROW_HEIGHT : 0) +
    Math.max(insetsBottom, 8) +
    6 +
    APP_NAV_PILL_GAP
  );
}

export type AppNavItem = {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  activeIcon?: React.ComponentProps<typeof Ionicons>["name"];
  href?: string;
  onPress?: () => void;
  testID?: string;
};

type Props = {
  appId?: FullAppId;
  items: AppNavItem[];
  activeKey?: string;
};

export default function AppBottomNav({ appId, items, activeKey }: Props) {
  const { colors } = useTheme();
  const pathname = usePathname();
  const routeParams = useLocalSearchParams<Record<string, string | string[]>>();
  const activeIndex = items.findIndex((item) =>
    item.key === activeKey ||
    (!activeKey && !!item.href && appRouteHrefMatchesLocation(item.href, pathname, routeParams))
  );
  const selectedIndex = Math.max(0, activeIndex);
  const [barWidth, setBarWidth] = useState(0);
  // The music player is a row of this same card, not a second floating pill.
  const { activeMusic } = useGlobalMusicPlayer();
  const musicRowH = activeMusic ? MUSIC_BAR_ROW_HEIGHT : 0;

  return (
    <FloatingNavSurface
      height={APP_NAV_PILL_HEIGHT + musicRowH}
      cornerRadius={musicRowH > 0 ? 26 : undefined}
      contentStyle={floatingNavigationStyles.navStack}
      onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
    >
      <MusicBarRow />
      <View style={floatingNavigationStyles.navRow}>
      <FloatingNavIndicator
        itemCount={items.length}
        selectedIndex={selectedIndex}
        barWidth={barWidth}
      />
      {items.map((item, index) => {
        const active = selectedIndex === index && activeIndex >= 0;
        return (
          <Pressable
            key={item.key}
            testID={item.testID ?? `app-nav-${item.key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={item.label}
            onPress={() => {
              if (item.onPress) item.onPress();
              else if (item.href) {
                const currentRoutePathname = appId ? `/app/${appId}` : pathname;
                const action = resolveAppRouteAction(currentRoutePathname, item.href, routeParams);
                if (action.kind === "params") router.setParams(action.params);
                else safeRouter.replace(action.href as any);
              }
            }}
            style={({ pressed }) => [
              floatingNavigationStyles.item,
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <View style={floatingNavigationStyles.iconWrap}>
              <Ionicons
                name={active ? (item.activeIcon ?? item.icon) : item.icon}
                size={22}
                color={active ? colors.navigationActive : colors.navigationInactive}
              />
            </View>
            <Text
              style={[
                floatingNavigationStyles.label,
                { color: active ? colors.navigationActive : colors.navigationInactive },
              ]}
              numberOfLines={1}
              allowFontScaling={false}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
      </View>
    </FloatingNavSurface>
  );
}
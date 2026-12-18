/**
 * Native building blocks for AfuFootball: iOS-style large titles, compact nav
 * bars, inset grouped lists with inset hairlines, segmented controls, search
 * fields and empty/error states. Kept presentational so screens stay small.
 */
import React from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { selectionAsync } from "@/lib/haptics";
import { safeRouter } from "@/lib/navUtils";
import { radius, typography as ty, useFootballTheme } from "../theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

function useTopInset() {
  const insets = useSafeAreaInsets();
  return Platform.OS === "web" ? Math.max(insets.top, 14) : insets.top;
}

export function Screen({ children }: { children: React.ReactNode }) {
  const t = useFootballTheme();
  return <View style={{ flex: 1, backgroundColor: t.page }}>{children}</View>;
}

export function IconButton({
  icon,
  onPress,
  label,
  tone = "chip",
}: {
  icon: IconName;
  onPress?: () => void;
  label: string;
  tone?: "chip" | "plain";
}) {
  const t = useFootballTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: tone === "chip" ? t.field : "transparent",
        opacity: pressed ? 0.55 : 1,
      })}
    >
      <Ionicons name={icon} size={19} color={t.label} />
    </Pressable>
  );
}

/** Root-screen header: one row with the large title and its actions. */
export function LargeTitle({
  title,
  subtitle,
  right,
  onBack,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onBack?: () => void;
}) {
  const t = useFootballTheme();
  const top = useTopInset();
  return (
    <View style={{ paddingTop: top + 6, paddingHorizontal: 20, paddingBottom: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {onBack ? <IconButton icon="chevron-back" label="Back" onPress={onBack} /> : null}
        <Text numberOfLines={1} style={[ty.largeTitle, { flex: 1, minWidth: 0, color: t.label }]}>
          {title}
        </Text>
        {right}
      </View>
      {subtitle ? (
        <Text numberOfLines={1} style={[ty.subhead, { color: t.tertiary, marginTop: 2 }]}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

/** Pushed-screen header: back control, centred title, trailing actions. */
export function CompactBar({
  title,
  subtitle,
  right,
  onBack,
  fallback = "/app/afufootball",
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onBack?: () => void;
  fallback?: string;
}) {
  const t = useFootballTheme();
  const top = useTopInset();
  return (
    <View style={{ paddingTop: top + 4, paddingHorizontal: 16, paddingBottom: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40 }}>
        <IconButton
          icon="chevron-back"
          label="Back"
          onPress={onBack ?? (() => safeRouter.back(fallback))}
        />
        <View style={{ flex: 1, minWidth: 0, alignItems: "center" }}>
          <Text numberOfLines={1} style={[ty.navTitle, { color: t.label }]}>
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={1} style={[ty.caption, { color: t.tertiary }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View style={{ minWidth: 36, flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          {right}
        </View>
      </View>
    </View>
  );
}

export function Group({
  title,
  footer,
  children,
  inset = 20,
  style,
}: {
  title?: string;
  footer?: string;
  children: React.ReactNode;
  inset?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useFootballTheme();
  return (
    <View style={[{ paddingHorizontal: inset, marginBottom: 18 }, style]}>
      {title ? (
        <Text style={[ty.overline, { color: t.tertiary, marginLeft: 4, marginBottom: 7 }]}>
          {title}
        </Text>
      ) : null}
      <View style={{ borderRadius: radius.card, backgroundColor: t.card, overflow: "hidden" }}>
        {children}
      </View>
      {footer ? (
        <Text style={[ty.caption, { color: t.tertiary, marginTop: 6, marginLeft: 4 }]}>{footer}</Text>
      ) : null}
    </View>
  );
}

export function Row({
  children,
  onPress,
  last,
  chevron,
  accessibilityLabel,
  testID,
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  last?: boolean;
  chevron?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useFootballTheme();
  const body = (
    <View
      style={[
        { flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 14, paddingRight: 12, minHeight: 56 },
        style,
      ]}
    >
      {children}
      {chevron ? (
        <Ionicons name="chevron-forward" size={15} color={t.tertiary} style={{ marginLeft: "auto" }} />
      ) : null}
    </View>
  );
  return (
    <View>
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          testID={testID}
          style={({ pressed }) => ({ backgroundColor: pressed ? t.pressed : "transparent" })}
        >
          {body}
        </Pressable>
      ) : (
        body
      )}
      {!last ? (
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.separator, marginLeft: 14 }} />
      ) : null}
    </View>
  );
}

export function Crest({ uri, label, size = 32 }: { uri?: string | null; label?: string; size?: number }) {
  const t = useFootballTheme();
  const [failed, setFailed] = React.useState(false);
  const showImage = !!uri && !failed;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: t.chip,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {showImage ? (
        <Image
          source={{ uri: uri as string }}
          onError={() => setFailed(true)}
          style={{ width: size * 0.68, height: size * 0.68 }}
          resizeMode="contain"
        />
      ) : (
        <Text
          style={{
            fontFamily: "Inter_700Bold",
            fontSize: Math.max(10, size * 0.36),
            color: t.secondary,
          }}
        >
          {(label || "?").slice(0, 1).toUpperCase()}
        </Text>
      )}
    </View>
  );
}

export function LivePill({ label = "LIVE" }: { label?: string }) {
  const t = useFootballTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: radius.pill,
        backgroundColor: t.liveSoft,
      }}
    >
      <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: t.live }} />
      <Text style={[ty.overline, { color: t.live, fontSize: 10, letterSpacing: 0.4 }]}>{label}</Text>
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useFootballTheme();
  return (
    <View
      style={[
        { flexDirection: "row", backgroundColor: t.field, borderRadius: 9, padding: 2 },
        style,
      ]}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => {
              void selectionAsync();
              onChange(option.value);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={[
              {
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                paddingVertical: 6,
                borderRadius: 7,
              },
              active && {
                backgroundColor: t.card,
                shadowColor: "#000",
                shadowOpacity: 0.12,
                shadowRadius: 2,
                shadowOffset: { width: 0, height: 1 },
                elevation: 1,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                ty.caption,
                {
                  color: active ? t.label : t.secondary,
                  fontFamily: active ? "Inter_600SemiBold" : "Inter_500Medium",
                },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SearchField({
  value,
  onChangeText,
  placeholder,
  onSubmitEditing,
  autoFocus,
  onCancel,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  onSubmitEditing?: () => void;
  autoFocus?: boolean;
  onCancel?: () => void;
}) {
  const t = useFootballTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 20,
        paddingBottom: 12,
      }}
    >
      <View
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          backgroundColor: t.field,
          borderRadius: radius.control,
          paddingHorizontal: 9,
          minHeight: 38,
        }}
      >
        <Ionicons name="search" size={16} color={t.tertiary} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={t.tertiary}
          onSubmitEditing={onSubmitEditing}
          returnKeyType="search"
          autoFocus={autoFocus}
          autoCorrect={false}
          autoCapitalize="none"
          accessibilityLabel={placeholder}
          style={{
            flex: 1,
            minWidth: 0,
            paddingVertical: Platform.OS === "ios" ? 8 : 5,
            color: t.label,
            fontFamily: "Inter_400Regular",
            fontSize: 15,
          }}
        />
        {value ? (
          <Pressable
            onPress={() => onChangeText("")}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Ionicons name="close-circle" size={16} color={t.tertiary} />
          </Pressable>
        ) : null}
      </View>
      {onCancel ? (
        <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancel search">
          <Text style={[ty.body, { color: t.accent }]}>Cancel</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Skeleton({ width, height = 12 }: { width: number | `${number}%`; height?: number }) {
  const t = useFootballTheme();
  return (
    <View style={{ width, height, borderRadius: 6, backgroundColor: t.field }} />
  );
}

export function StateCard({
  icon = "information-circle-outline",
  title,
  message,
  actionLabel,
  onAction,
  tone = "neutral",
}: {
  icon?: IconName;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: "neutral" | "error" | "live";
}) {
  const t = useFootballTheme();
  const tint = tone === "error" ? t.live : tone === "live" ? t.accent : t.secondary;
  const soft = tone === "error" ? t.liveSoft : t.field;
  return (
    <View style={{ paddingHorizontal: 20, paddingVertical: 24, alignItems: "center" }}>
      <View
        style={{
          width: 52,
          height: 52,
          borderRadius: 26,
          backgroundColor: soft,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 12,
        }}
      >
        <Ionicons name={icon} size={24} color={tint} />
      </View>
      <Text style={[ty.headline, { color: t.label, textAlign: "center" }]}>{title}</Text>
      {message ? (
        <Text
          style={[ty.subhead, { color: t.tertiary, textAlign: "center", marginTop: 5, maxWidth: 280 }]}
        >
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          style={({ pressed }) => ({
            marginTop: 14,
            paddingHorizontal: 16,
            paddingVertical: 8,
            borderRadius: radius.pill,
            backgroundColor: t.field,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text style={[ty.subheadStrong, { color: t.accent }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function PrimaryButton({
  label,
  onPress,
  loading,
  disabled,
  style,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useFootballTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        {
          minHeight: 46,
          borderRadius: radius.control,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t.accent,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={t.onAccent} />
      ) : (
        <Text style={[ty.bodyStrong, { color: t.onAccent }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function PillButton({
  label,
  icon,
  onPress,
  active,
  busy,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  active?: boolean;
  busy?: boolean;
}) {
  const t = useFootballTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 13,
        paddingVertical: 7,
        borderRadius: radius.pill,
        backgroundColor: active ? t.field : t.accent,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator size="small" color={active ? t.label : t.onAccent} />
      ) : icon ? (
        <Ionicons name={icon} size={15} color={active ? t.label : t.onAccent} />
      ) : null}
      <Text style={[ty.subheadStrong, { color: active ? t.label : t.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * FormatToolbar
 * Appears above the chat input whenever the user has text selected.
 *
 * A single compact pill that hugs its content:
 *   clipboard actions — cut · copy · paste · quote
 *   formatting        — bold · italic · strike · underline · mono · spoiler
 *
 * Web shows icons and reveals the action name on hover; touch platforms show
 * the action names themselves so nothing depends on a hover.
 */
import React, { useState } from "react";
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextStyle,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";

type TextRange = { start: number; end: number };

// Browsers can refuse a clipboard read (permission prompt, sandboxed frame), so
// remember what this toolbar last cut or copied and paste that instead of
// silently doing nothing.
let lastCopiedText = "";

type Props = {
  visible: boolean;
  showClipboardActions?: boolean;
  selection: TextRange;
  value: string;
  onFormat: (newText: string, nextSelection: TextRange) => void;
  onKeepSelection: () => void;
};

type Item = {
  key: string;
  label: string;
  testID: string;
  onPress: () => void;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  glyph?: string;
  glyphStyle?: TextStyle;
};

export default function FormatToolbar({
  visible,
  showClipboardActions = true,
  selection,
  value,
  onFormat,
  onKeepSelection,
}: Props) {
  const { colors } = useTheme();
  const [hovered, setHovered] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const isWeb = Platform.OS === "web";
  // Wide web screens get icons with a hover name; touch and narrow screens get
  // the action names themselves so nothing depends on hovering.
  const showIcons = isWeb && width >= 600;

  if (!visible || selection.start >= selection.end) return null;

  const { start, end } = selection;
  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);

  function wrap(open: string, close: string) {
    // Markers must never span a line break — a wrapped multi-line selection
    // would keep its ** visible instead of rendering as bold. Wrap each line
    // on its own and keep surrounding whitespace outside the markers.
    const wrapped = selected
      .split("\n")
      .map((line) => {
        if (!line.trim()) return line;
        const lead = line.match(/^\s*/)?.[0] ?? "";
        const trail = line.match(/\s*$/)?.[0] ?? "";
        const core = line.slice(lead.length, line.length - trail.length);
        return `${lead}${open}${core}${close}${trail}`;
      })
      .join("\n");
    onFormat(before + wrapped + after, {
      start,
      end: start + wrapped.length,
    });
  }

  const items: Item[] = [];

  if (showClipboardActions) {
    items.push(
      {
        key: "cut",
        label: "Cut",
        testID: "chat-format-cut",
        icon: "cut",
        onPress: async () => {
          lastCopiedText = selected;
          try {
            await Clipboard.setStringAsync(selected);
          } catch {
            // Clipboard permission denied — still remove the selection.
          }
          onFormat(before + after, { start, end: start });
        },
      },
      {
        key: "copy",
        label: "Copy",
        testID: "chat-format-copy",
        icon: "copy",
        onPress: async () => {
          lastCopiedText = selected;
          try {
            await Clipboard.setStringAsync(selected);
          } catch {
            // Clipboard permission denied — nothing to do.
          }
        },
      },
      {
        key: "paste",
        label: "Paste",
        testID: "chat-format-paste",
        icon: "clipboard",
        onPress: async () => {
          let pasted = "";
          try {
            pasted = await Clipboard.getStringAsync();
          } catch {
            // Clipboard read permission denied — fall back to what this toolbar
            // last cut or copied, so the button still does something.
            pasted = lastCopiedText;
          }
          if (!pasted) return;
          onFormat(before + pasted + after, {
            start,
            end: start + pasted.length,
          });
        },
      },
      {
        key: "quote",
        label: "Quote",
        testID: "chat-format-quote",
        icon: "chatbox-ellipses",
        onPress: () => {
          // Quote the whole line(s) the selection touches — a marker dropped
          // mid-sentence would not read as a quote.
          const lineStart = value.lastIndexOf("\n", start - 1) + 1;
          const nextBreak = value.indexOf("\n", end);
          const lineEnd = nextBreak === -1 ? value.length : nextBreak;
          const quoted = value
            .slice(lineStart, lineEnd)
            .split("\n")
            .map((line) => (line.startsWith("> ") ? line : `> ${line}`))
            .join("\n");
          onFormat(value.slice(0, lineStart) + quoted + value.slice(lineEnd), {
            start: lineStart,
            end: lineStart + quoted.length,
          });
        },
      },
    );
  }

  items.push(
    {
      key: "bold",
      label: "Bold",
      testID: "chat-format-bold",
      glyph: "B",
      glyphStyle: { fontFamily: "Inter_700Bold" },
      onPress: () => wrap("**", "**"),
    },
    {
      key: "italic",
      label: "Italic",
      testID: "chat-format-italic",
      glyph: "I",
      glyphStyle: { fontFamily: "Inter_700Bold", fontStyle: "italic" },
      onPress: () => wrap("_", "_"),
    },
    {
      key: "strike",
      label: "Strike",
      testID: "chat-format-strike",
      glyph: "S",
      glyphStyle: { fontFamily: "Inter_700Bold", textDecorationLine: "line-through" },
      onPress: () => wrap("~~", "~~"),
    },
    {
      key: "underline",
      label: "Underline",
      testID: "chat-format-underline",
      glyph: "U",
      glyphStyle: { fontFamily: "Inter_700Bold", textDecorationLine: "underline" },
      onPress: () => wrap("__", "__"),
    },
    {
      key: "mono",
      label: "Mono",
      testID: "chat-format-monospace",
      icon: "code-slash",
      onPress: () => wrap("`", "`"),
    },
    {
      key: "spoiler",
      label: "Spoiler",
      testID: "chat-format-spoiler",
      icon: "eye-off",
      onPress: () => wrap("||", "||"),
    },
  );

  return (
    <View
      onTouchStart={onKeepSelection}
      style={[
        s.container,
        {
          backgroundColor: colors.backgroundTertiary as string,
          borderColor: `${colors.textMuted}33`,
        },
      ]}
    >
      {showIcons && hovered && (
        <View pointerEvents="none" style={s.tooltipWrap}>
          <View style={[s.tooltip, { backgroundColor: colors.text as string }]}>
            <Text style={[s.tooltipText, { color: colors.background as string }]}>{hovered}</Text>
          </View>
        </View>
      )}

      <View style={s.clip}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.row}
          keyboardShouldPersistTaps="always"
          directionalLockEnabled
          nestedScrollEnabled
        >
          {items.map((item, index) => (
            <React.Fragment key={item.key}>
              {showClipboardActions && index === 4 && (
                <View
                  accessibilityElementsHidden
                  style={[s.divider, { backgroundColor: `${colors.textMuted}33` }]}
                />
              )}
              <View
                onMouseEnter={showIcons ? () => setHovered(item.label) : undefined}
                onMouseLeave={showIcons ? () => setHovered(null) : undefined}
              >
                <TouchableOpacity
                  style={s.btn}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  testID={item.testID}
                  onPressIn={onKeepSelection}
                  onPress={item.onPress}
                  activeOpacity={0.6}
                >
                  {showIcons && item.icon ? (
                    <Ionicons name={item.icon} size={19} color={colors.text as string} />
                  ) : showIcons && item.glyph ? (
                    <Text style={[s.glyph, { color: colors.text as string }, item.glyphStyle]}>
                      {item.glyph}
                    </Text>
                  ) : (
                    <Text style={[s.label, { color: colors.text as string }]}>{item.label}</Text>
                  )}
                </TouchableOpacity>
              </View>
            </React.Fragment>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    borderWidth: 1,
    borderRadius: 999,
    padding: 4,
    marginHorizontal: 8,
    marginBottom: 8,
    ...Platform.select({
      web: { boxShadow: "0 8px 24px rgba(0,0,0,0.22)" } as any,
      default: {
        shadowColor: "#000000",
        shadowOpacity: 0.24,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 8 },
        elevation: 10,
      },
    }),
  },
  clip: {
    borderRadius: 999,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 1,
  },
  btn: {
    minWidth: 38,
    height: 38,
    paddingHorizontal: 8,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: {
    width: 1,
    height: 20,
    marginHorizontal: 4,
    borderRadius: 1,
  },
  glyph: {
    fontSize: 18,
    lineHeight: 22,
  },
  label: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  tooltipWrap: {
    position: "absolute",
    top: -30,
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 20,
  },
  tooltip: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  tooltipText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
});

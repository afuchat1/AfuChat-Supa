/**
 * FormatToolbar
 * Appears above the chat input whenever the user has text selected.
 *
 * A single compact pill that hugs its content:
 *   clipboard actions — cut · copy · paste · quote
 *   formatting        — bold · italic · strike · underline · mono · spoiler
 *
 * The parent must pass:
 *   visible   — whether to show (true when selection.start < selection.end)
 *   selection — current {start, end} from onSelectionChange
 *   value     — full text input value
 *   onFormat  — called with the new string after applying a format
 *   onClose   — called when the toolbar should hide (selection cleared)
 */
import React from "react";
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { useAppAccent } from "@/context/AppAccentContext";

type TextRange = { start: number; end: number };

type Props = {
  visible: boolean;
  showClipboardActions?: boolean;
  selection: TextRange;
  value: string;
  onFormat: (newText: string, nextSelection: TextRange) => void;
  onKeepSelection: () => void;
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
  const { accent } = useAppAccent();

  if (!visible || selection.start >= selection.end) return null;

  const { start, end } = selection;
  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);

  function wrap(open: string, close: string) {
    const selectedStart = start + open.length;
    onFormat(before + open + selected + close + after, {
      start: selectedStart,
      end: selectedStart + selected.length,
    });
  }

  return (
    <View
      onTouchStart={onKeepSelection}
      style={[
        s.container,
        {
          backgroundColor: colors.backgroundTertiary as string,
          borderColor: `${accent}55`,
        },
      ]}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.row}
        keyboardShouldPersistTaps="always"
        directionalLockEnabled
        nestedScrollEnabled
      >
        {showClipboardActions && (
          <>
            <TouchableOpacity
              style={s.btn}
              accessibilityRole="button"
              accessibilityLabel="Cut selected text"
              testID="chat-format-cut"
              onPressIn={onKeepSelection}
              onPress={async () => {
                await Clipboard.setStringAsync(selected);
                onFormat(before + after, { start, end: start });
              }}
              activeOpacity={0.6}
            >
              <Ionicons name="cut" size={17} color={accent} />
            </TouchableOpacity>

            <TouchableOpacity
              style={s.btn}
              accessibilityRole="button"
              accessibilityLabel="Copy selected text"
              testID="chat-format-copy"
              onPressIn={onKeepSelection}
              onPress={async () => {
                await Clipboard.setStringAsync(selected);
              }}
              activeOpacity={0.6}
            >
              <Ionicons name="copy" size={17} color={accent} />
            </TouchableOpacity>

            <TouchableOpacity
              style={s.btn}
              accessibilityRole="button"
              accessibilityLabel="Paste text"
              testID="chat-format-paste"
              onPressIn={onKeepSelection}
              onPress={async () => {
                const pasted = await Clipboard.getStringAsync();
                if (!pasted) return;
                onFormat(before + pasted + after, {
                  start,
                  end: start + pasted.length,
                });
              }}
              activeOpacity={0.6}
            >
              <Ionicons name="clipboard" size={17} color={accent} />
            </TouchableOpacity>

            <TouchableOpacity
              style={s.btn}
              accessibilityRole="button"
              accessibilityLabel="Quote selected text"
              testID="chat-format-quote"
              onPressIn={onKeepSelection}
              onPress={() => {
                const lines = selected
                  .split("\n")
                  .map((line) => `> ${line}`)
                  .join("\n");
                onFormat(before + lines + after, {
                  start,
                  end: start + lines.length,
                });
              }}
              activeOpacity={0.6}
            >
              <Ionicons name="chatbox-ellipses" size={17} color={accent} />
            </TouchableOpacity>

            <View
              accessibilityElementsHidden
              style={[s.divider, { backgroundColor: `${accent}40` }]}
            />
          </>
        )}

        <TouchableOpacity
          style={s.btn}
          accessibilityRole="button"
          accessibilityLabel="Bold"
          testID="chat-format-bold"
          onPressIn={onKeepSelection}
          onPress={() => wrap("**", "**")}
          activeOpacity={0.6}
        >
          <Text style={[s.glyph, { color: accent, fontFamily: "Inter_700Bold" }]}>B</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={s.btn}
          accessibilityRole="button"
          accessibilityLabel="Italic"
          testID="chat-format-italic"
          onPressIn={onKeepSelection}
          onPress={() => wrap("_", "_")}
          activeOpacity={0.6}
        >
          <Text style={[s.glyph, { color: accent, fontStyle: "italic", fontFamily: "Inter_700Bold" }]}>
            I
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={s.btn}
          accessibilityRole="button"
          accessibilityLabel="Strikethrough"
          testID="chat-format-strike"
          onPressIn={onKeepSelection}
          onPress={() => wrap("~~", "~~")}
          activeOpacity={0.6}
        >
          <Text
            style={[
              s.glyph,
              { color: accent, fontFamily: "Inter_700Bold", textDecorationLine: "line-through" },
            ]}
          >
            S
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={s.btn}
          accessibilityRole="button"
          accessibilityLabel="Underline"
          testID="chat-format-underline"
          onPressIn={onKeepSelection}
          onPress={() => wrap("__", "__")}
          activeOpacity={0.6}
        >
          <Text
            style={[
              s.glyph,
              { color: accent, fontFamily: "Inter_700Bold", textDecorationLine: "underline" },
            ]}
          >
            U
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={s.btn}
          accessibilityRole="button"
          accessibilityLabel="Monospace"
          testID="chat-format-monospace"
          onPressIn={onKeepSelection}
          onPress={() => wrap("`", "`")}
          activeOpacity={0.6}
        >
          <Ionicons name="code-slash" size={17} color={accent} />
        </TouchableOpacity>

        <TouchableOpacity
          style={s.btn}
          accessibilityRole="button"
          accessibilityLabel="Spoiler"
          testID="chat-format-spoiler"
          onPressIn={onKeepSelection}
          onPress={() => wrap("||", "||")}
          activeOpacity={0.6}
        >
          <Ionicons name="eye-off" size={17} color={accent} />
        </TouchableOpacity>
      </ScrollView>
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
    overflow: "hidden",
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
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 1,
  },
  btn: {
    width: 32,
    height: 32,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: {
    width: 1,
    height: 18,
    marginHorizontal: 4,
    borderRadius: 1,
  },
  glyph: {
    fontSize: 16,
    lineHeight: 20,
  },
});

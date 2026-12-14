/**
 * ComposerFormattedText
 *
 * The formatted mirror painted inside the chat composer on web. The field
 * itself keeps the raw draft — markers and all — so selection, mentions,
 * drafts and sending behave exactly as before; on web its own glyphs are made
 * transparent and this mirror draws the same characters already formatted.
 *
 * Marker characters are drawn at zero opacity instead of being removed, so
 * every character keeps the width the field gave it and the caret (which the
 * browser still lays out from the raw text) stays under the character the
 * user sees. A marker whose pair is not complete yet stays visible, so typing
 * "**bold" still shows what is being typed.
 */
import React, { useMemo } from "react";
import { StyleSheet, Text } from "react-native";
import { INLINE_RE } from "@/components/ui/RichText";

type Kind =
  | "text"
  | "marker"
  | "bold"
  | "italic"
  | "strike"
  | "underline"
  | "mono"
  | "spoiler"
  | "quote";

type Token = { text: string; kind: Kind };

const PAIRS: Array<{ open: string; close: string; kind: Kind }> = [
  { open: "**", close: "**", kind: "bold" },
  { open: "__", close: "__", kind: "underline" },
  { open: "~~", close: "~~", kind: "strike" },
  { open: "||", close: "||", kind: "spoiler" },
  { open: "`", close: "`", kind: "mono" },
  { open: "_", close: "_", kind: "italic" },
];

function tokenize(raw: string): Token[] {
  const tokens: Token[] = [];
  const re = new RegExp(INLINE_RE.source, "g");
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(raw)) !== null) {
    if (match.index > last) {
      tokens.push({ text: raw.slice(last, match.index), kind: "text" });
    }

    const value = match[0];

    if (value.startsWith("\n>") || value.startsWith(">")) {
      // A quote line: the "> " prefix is hidden and the line reads italic,
      // matching the bar + italic the bubble uses.
      const newline = value.startsWith("\n>") ? "\n" : "";
      const line = value.slice(newline.length);
      const bar = /^>[ \t]?/.exec(line)?.[0] ?? ">";
      if (newline) tokens.push({ text: newline, kind: "text" });
      tokens.push({ text: bar, kind: "marker" });
      tokens.push({ text: line.slice(bar.length), kind: "quote" });
    } else {
      const pair = PAIRS.find(
        (candidate) =>
          value.length >= candidate.open.length + candidate.close.length + 1 &&
          value.startsWith(candidate.open) &&
          value.endsWith(candidate.close),
      );
      if (!pair) {
        // URLs, @mentions, #hashtags — plain, exactly as typed.
        tokens.push({ text: value, kind: "text" });
      } else {
        tokens.push({ text: pair.open, kind: "marker" });
        tokens.push({
          text: value.slice(pair.open.length, value.length - pair.close.length),
          kind: pair.kind,
        });
        tokens.push({ text: pair.close, kind: "marker" });
      }
    }

    last = match.index + value.length;
  }

  if (last < raw.length) tokens.push({ text: raw.slice(last), kind: "text" });
  return tokens;
}

type Props = {
  text: string;
  style?: any;
};

export default function ComposerFormattedText({ text, style }: Props) {
  const tokens = useMemo(() => tokenize(text), [text]);

  return (
    <Text style={style}>
      {tokens.map((token, index) => {
        switch (token.kind) {
          case "marker":
            return (
              <Text key={index} style={s.marker}>
                {token.text}
              </Text>
            );
          case "bold":
            return (
              <Text key={index} style={s.bold}>
                {token.text}
              </Text>
            );
          case "italic":
            return (
              <Text key={index} style={s.italic}>
                {token.text}
              </Text>
            );
          case "underline":
            return (
              <Text key={index} style={s.underline}>
                {token.text}
              </Text>
            );
          case "strike":
            return (
              <Text key={index} style={s.strike}>
                {token.text}
              </Text>
            );
          case "mono":
            return (
              <Text key={index} style={s.mono}>
                {token.text}
              </Text>
            );
          case "spoiler":
            return (
              <Text key={index} style={s.spoiler}>
                {token.text}
              </Text>
            );
          case "quote":
            return (
              <Text key={index} style={s.quote}>
                {token.text}
              </Text>
            );
          default:
            return <Text key={index}>{token.text}</Text>;
        }
      })}
    </Text>
  );
}

const s = StyleSheet.create({
  marker: { opacity: 0 },
  bold: { fontFamily: "Inter_700Bold" },
  italic: { fontStyle: "italic" },
  underline: { textDecorationLine: "underline" },
  strike: { textDecorationLine: "line-through" },
  mono: { fontFamily: "monospace" },
  spoiler: { opacity: 0.45 },
  quote: { fontStyle: "italic", opacity: 0.85 },
});

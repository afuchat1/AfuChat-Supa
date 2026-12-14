/**
 * ComposerFormattedText
 *
 * The formatted mirror painted inside the chat composer on web. The draft,
 * selection, mentions and sending all keep working on the raw text; the field
 * only lays out a zero-width stand-in for each marker, its own glyphs are made
 * transparent, and this mirror draws the same characters already formatted.
 *
 * The field itself is fed the draft with its markers swapped for zero-width
 * joiners (see `toComposerDisplay`), so the field's own layout is already
 * tight: no gap opens around a bold word, and the browser's caret and
 * selection stay exactly on the text the mirror paints. Length is preserved,
 * so every selection index still indexes the raw draft one-to-one. A marker
 * whose pair is not complete yet stays visible, so typing "**bold" still
 * shows what is being typed.
 */
import React, { useEffect, useMemo } from "react";
import { Platform, StyleSheet, Text } from "react-native";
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

const ZERO = "\u2060"; // word joiner — zero width, never a line-break point

/**
 * The quote bar. RN Web drops borders on Text, so it is drawn by this
 * web-only rule: the border is cancelled by an equal negative margin, which
 * leaves the bar with no advance of its own — the quoted text stays exactly
 * where the field underneath put it. The colour comes from the element's own
 * `color`, so it follows the theme.
 */
const QUOTE_BAR_STYLE_ID = "afu-composer-quote-bar";
const QUOTE_BAR_CSS = `
  [data-afu-quote-bar] {
    display: inline-block;
    width: 0;
    height: 1.15em;
    margin-left: -6px;
    border-left: 4px solid currentColor;
    border-radius: 2px;
    padding-left: 2px;
    vertical-align: -0.22em;
  }
`;

/**
 * The field's value: every marker character replaced by a zero-width joiner.
 * The draft keeps its real markers; the field only needs their positions so
 * selection indices stay one-to-one with the raw draft.
 */
export function toComposerDisplay(raw: string): string {
  if (!raw) return raw;
  return tokenize(raw)
    .map((token) => (token.kind === "marker" ? ZERO.repeat(token.text.length) : token.text))
    .join("");
}

/**
 * Recover the raw draft from the field's edited value. The display is
 * length-preserving, so the typed characters sit at their raw positions: a
 * prefix/suffix diff splices them back in and leaves every other marker alone.
 */
export function fromComposerDisplay(display: string, previousRaw: string): string {
  const previousDisplay = toComposerDisplay(previousRaw);
  if (display === previousDisplay) return previousRaw;

  const max = Math.min(display.length, previousDisplay.length);
  let prefix = 0;
  while (prefix < max && display[prefix] === previousDisplay[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < max - prefix &&
    display[display.length - 1 - suffix] === previousDisplay[previousDisplay.length - 1 - suffix]
  ) {
    suffix++;
  }

  // A paste that carries our own stand-ins must not land in the draft.
  const typed = display.slice(prefix, display.length - suffix).replace(/\u2060/g, "");
  return previousRaw.slice(0, prefix) + typed + previousRaw.slice(previousRaw.length - suffix);
}

type Props = {
  text: string;
  style?: any;
  /** Colour of the quote bar. The bar takes no advance width (see QUOTE_BAR_CSS). */
  barColor?: string;
};

export default function ComposerFormattedText({ text, style, barColor }: Props) {
  const tokens = useMemo(() => tokenize(text), [text]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    if (document.getElementById(QUOTE_BAR_STYLE_ID)) return;
    const tag = document.createElement("style");
    tag.id = QUOTE_BAR_STYLE_ID;
    tag.textContent = QUOTE_BAR_CSS;
    document.head.appendChild(tag);
  }, []);

  return (
    <Text style={style}>
      {tokens.map((token, index) => {
        switch (token.kind) {
          case "marker":
            // The field already carries a zero-width stand-in for it.
            return null;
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
              <Text key={index}>
                <Text
                  {...(Platform.OS === "web" ? ({ dataSet: { "afuQuoteBar": "1" } } as any) : {})}
                  style={{ color: barColor }}
                >
                  {ZERO}
                </Text>
                <Text style={s.quote}>{token.text}</Text>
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
  bold: { fontFamily: "Inter_700Bold" },
  italic: { fontStyle: "italic" },
  underline: { textDecorationLine: "underline" },
  strike: { textDecorationLine: "line-through" },
  mono: { fontFamily: "monospace" },
  spoiler: { opacity: 0.45 },
  quote: { fontStyle: "italic", opacity: 0.85 },
});

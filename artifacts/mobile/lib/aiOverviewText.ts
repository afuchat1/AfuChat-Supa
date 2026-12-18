/**
 * AI Overview text normalisation.
 *
 * The overview assistant is asked for plain prose, but models still answer with
 * markdown: `**bold**`, `***bold italic***`, `*italic*`, headings, blockquotes
 * and the odd unmatched asterisk. The card renders its text through `RichText`,
 * which understands `**bold**`, `_italic_`, `~~strike~~`, `||spoiler||` and
 * backticks only — so every other marker would reach the screen raw.
 *
 * This rewrites the markers `RichText` understands and drops the ones it does
 * not, so an overview never shows a stray asterisk or a `###`.
 */

/** Placeholders that keep real bold pairs out of the asterisk sweep. */
const BOLD_START = "\u0000";
const BOLD_END = "\u0001";

/**
 * A ranked line repeats the person twice — "1. @handle — Display Name — 149
 * followers" — because the assistant writes both the handle and the name. The
 * tagged mention already renders that owner's name next to their avatar, so the
 * middle segment would read twice. It is dropped unless it is the measurement
 * itself ("149 followers", "3 engagement"), which must stay.
 */
const RANKED_MENTION_RE = /(\*{0,3}@[A-Za-z0-9_]{2,30}\*{0,3})\s+—\s+([^—\n]{1,40}?)\s+—\s+/g;

export function normalizeAiOverviewText(text: string): string {
  if (!text) return "";

  let out = text
    // Heading hashes are markdown noise inside the card, not content.
    .replace(/^[ \t]*#{1,6}[ \t]*/gm, "")
    // A blockquote marker would show as a bare ">".
    .replace(/^[ \t]*>[ \t]?/gm, "")
    // Emphasis around a tagged person would swallow the mention — the bold run
    // wins in RichText's parser, so the handle would never become a chip with
    // the owner's avatar and name. The emphasis is dropped, the person stays.
    .replace(/\*\*([^*\n]*@[A-Za-z0-9_]{2,30}[^*\n]*)\*\*/g, "$1")
    .replace(/\*{1,3}(@[A-Za-z0-9_]{2,30})\*{1,3}/g, "$1")
    // "@handle (Display Name)" repeats the person: the chip already shows that
    // name. A capitalised, digit-free parenthetical is that name; anything else
    // ("(18 subscribers)", "(verified)") is content and stays.
    .replace(/(@[A-Za-z0-9_]{2,30})\s*\(([^()\n]{1,30})\)/g, (match, handle: string, inner: string) =>
      /^[A-Z]/.test(inner.trim()) && !/\d/.test(inner) ? handle : match,
    )
    .replace(RANKED_MENTION_RE, (match, handle: string, middle: string) =>
      /^[\d\s]/.test(middle) ? match : `${handle} — `,
    )
    // Models emit ***bold italic***; RichText's bold run stops at the third star.
    .replace(/\*{3,}/g, "**");

  // Keep the real bold pairs, so the sweep below only removes strays.
  out = out.replace(/\*\*([^*\n]+?)\*\*/g, (_match, inner) => `${BOLD_START}${inner}${BOLD_END}`);
  // Single-star italics are the one star form RichText does not know.
  out = out.replace(/\*([^*\n]+?)\*/g, "_$1_");
  // Whatever star is left is unpaired — drop it instead of showing it.
  out = out.replace(/\*/g, "");

  return out.split(BOLD_START).join("**").split(BOLD_END).join("**");
}

/**
 * A key-detail line: the bold lead-in followed by its detail, ready for
 * `RichText`. The lead-in loses any marker of its own so it always renders as
 * the bold label it is meant to be.
 */
export function normalizeAiOverviewDetail(lead: string, detail: string): string {
  const cleanLead = String(lead ?? "").replace(/\*/g, "").trim();
  const cleanDetail = String(detail ?? "");
  const combined = cleanLead ? `**${cleanLead}:** ${cleanDetail}` : cleanDetail;
  return normalizeAiOverviewText(combined);
}

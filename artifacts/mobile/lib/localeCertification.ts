/**
 * Languages certified as fully translated.
 *
 * RULE: a language belongs in this list only when every UI string the app
 * routes through the i18n system (`t` / `tp`) has a translation for it — no
 * English fallback, no word-by-word mixing. `pnpm audit:i18n` enforces the
 * list: it fails when a certified language is missing a single string, so add
 * the translation (in `lib/locales/<code>.ts`, or the inline tables in
 * `lib/uiTranslations.ts` for the original languages) before adding a language
 * here.
 *
 * The in-app pickers only offer certified languages, so an incomplete
 * translation is never exposed and never mixes languages in the UI.
 */
/** True when a language is certified as fully translated. */
export function isCertifiedUiLanguage(code: string | null | undefined): boolean {
  return Boolean(code) && CERTIFIED_UI_LANGUAGES.includes(code as string);
}

export const CERTIFIED_UI_LANGUAGES: readonly string[] = [
  "en",
  "sw",
  "fr",
  "es",
  "ar",
  "zh",
  "am",
  "rw",
  "lg",
  "hi",
  "bn",
  "pt",
  "ru",
  "ja",
  "de",
  "id",
  "ur",
];

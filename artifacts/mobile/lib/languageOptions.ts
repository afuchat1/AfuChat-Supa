/**
 * Languages offered by the in-app pickers. Derived from the bundled UI
 * catalog so every selector shows exactly the languages the app can render.
 */

import { BUNDLED_UI_LANGUAGES, LANG_LABELS } from "@/lib/i18n";
import { CERTIFIED_UI_LANGUAGES } from "@/lib/localeCertification";

export type LanguageOption = {
  code: string;
  name: string;
  flag: string;
};

export const LANGUAGE_FLAGS: Record<string, string> = {
  en: "🇬🇧", zh: "🇨🇳", es: "🇪🇸", fr: "🇫🇷", ar: "🇸🇦", sw: "🇰🇪",
  am: "🇪🇹", rw: "🇷🇼", lg: "🇺🇬", hi: "🇮🇳", bn: "🇧🇩", pt: "🇵🇹",
  ru: "🇷🇺", ja: "🇯🇵", de: "🇩🇪", id: "🇮🇩", ur: "🇵🇰",
};

export const DEFAULT_UI_LANGUAGE = "en";

/**
 * Languages the pickers may offer: bundled and certified as fully translated,
 * ranked alphabetically by their English name. A language missing even one
 * translation stays out until `pnpm audit:i18n` passes for it, so a screen
 * never mixes English into translated copy.
 */
export const ALPHABETICAL_UI_LANGUAGES: string[] = [...BUNDLED_UI_LANGUAGES]
  .filter((code) => CERTIFIED_UI_LANGUAGES.includes(code))
  .sort((a, b) => (LANG_LABELS[a] ?? a).localeCompare(LANG_LABELS[b] ?? b, "en"));

export const UI_LANGUAGE_OPTIONS: LanguageOption[] = ALPHABETICAL_UI_LANGUAGES
  .filter((code) => Boolean(LANGUAGE_FLAGS[code]))
  .map((code) => ({
    code,
    name: LANG_LABELS[code],
    flag: LANGUAGE_FLAGS[code],
  }));

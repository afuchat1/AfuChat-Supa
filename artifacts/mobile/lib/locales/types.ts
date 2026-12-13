/**
 * Shape of a bundled UI language catalog.
 *
 * Every group maps an English source string (or a semantic key) to the copy
 * rendered for that language. Groups mirror the tables in
 * `lib/uiTranslations.ts` so a language can be added by dropping in one file.
 */
export type LocaleBundle = {
  /** Single-word vocabulary used by the word-by-word fallback. */
  words: Record<string, string>;
  /** Common UI phrases (`TABLES`). */
  phrases: Record<string, string>;
  /** Onboarding and core flow copy (`CORE_TABLES`). */
  core: Record<string, string>;
  /** Short offline phrases (`OFFLINE_PHRASES`). */
  offline: Record<string, string>;
  /** App shell copy (`APP_UI_TABLES`). */
  appUi: Record<string, string>;
  /** Platform-wide phrases (`COMMON_PLATFORM_PHRASES`). */
  common: Record<string, string>;
  /** Chat message limit notices. */
  chatLimit: Record<string, string>;
  /** Auth screen login copy. */
  authLogin: Record<string, string>;
  /** Semantic keys used by migrated screens (`SEMANTIC_UI_TABLES`). */
  semantic: Record<string, string>;
  /** Semantic keys for settings screens (`SETTINGS_SEMANTIC_TABLES`). */
  settings: Record<string, string>;
  /** Sign-in, sign-up and password-reset screens. */
  authScreen: Record<string, string>;
};

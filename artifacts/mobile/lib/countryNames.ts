/**
 * Localized country names.
 *
 * Country lists ship with English names only. Rather than hand-translating
 * ~190 names for every language, ask the runtime for the CLDR region name of
 * the ISO code (`Intl.DisplayNames`). Runtimes without it (older React Native
 * builds) keep the bundled English name, so nothing breaks there.
 */
const cache = new Map<string, { of: (code: string) => string | undefined }>();

function displayNames(language: string) {
  const cached = cache.get(language);
  if (cached) return cached;
  const DisplayNames = (Intl as unknown as {
    DisplayNames?: new (
      locales: string[],
      options: { type: string },
    ) => { of: (code: string) => string | undefined };
  }).DisplayNames;
  if (typeof DisplayNames !== "function") return null;
  const instance = new DisplayNames([language], { type: "region" });
  cache.set(language, instance);
  return instance;
}

export function localizedCountryName(
  code: string,
  fallback: string,
  language: string | null | undefined,
): string {
  if (!code || !language || language === "en") return fallback;
  try {
    const names = displayNames(language);
    if (!names) return fallback;
    const upper = code.toUpperCase();
    const name = names.of(upper);
    return name && name !== upper ? name : fallback;
  } catch {
    return fallback;
  }
}

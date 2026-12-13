/**
 * Country → language suggestions for the onboarding language picker.
 *
 * Detection never changes the app language by itself: English stays active
 * until the person picks a language from the dropdown. The suggestion only
 * marks the language that fits the detected country.
 */

/** Countries where a bundled non-English UI language is official or dominant. */
const COUNTRY_LANGUAGE: Record<string, string> = {
  // East Africa
  UG: "lg",
  KE: "sw",
  TZ: "sw",
  RW: "rw",
  BI: "rw",
  // Horn of Africa
  ET: "am",
  // Francophone countries
  FR: "fr",
  BE: "fr",
  CD: "fr",
  CG: "fr",
  CM: "fr",
  CI: "fr",
  SN: "fr",
  ML: "fr",
  BF: "fr",
  NE: "fr",
  TG: "fr",
  BJ: "fr",
  GA: "fr",
  MG: "fr",
  TD: "fr",
  CF: "fr",
  GN: "fr",
  LU: "fr",
  MC: "fr",
  HT: "fr",
  // Arabic
  SA: "ar",
  AE: "ar",
  EG: "ar",
  QA: "ar",
  KW: "ar",
  BH: "ar",
  OM: "ar",
  JO: "ar",
  LB: "ar",
  IQ: "ar",
  SY: "ar",
  YE: "ar",
  LY: "ar",
  SD: "ar",
  PS: "ar",
  MR: "ar",
  DZ: "ar",
  MA: "ar",
  TN: "ar",
  // Spanish
  ES: "es",
  MX: "es",
  AR: "es",
  CO: "es",
  CL: "es",
  PE: "es",
  VE: "es",
  EC: "es",
  GT: "es",
  CU: "es",
  BO: "es",
  DO: "es",
  HN: "es",
  PY: "es",
  SV: "es",
  NI: "es",
  CR: "es",
  PA: "es",
  UY: "es",
  PR: "es",
  GQ: "es",
  // Chinese
  CN: "zh",
  TW: "zh",
  HK: "zh",
  MO: "zh",
  // South Asia
  IN: "hi",
  BD: "bn",
  PK: "ur",
  // Portuguese-speaking countries
  PT: "pt",
  BR: "pt",
  AO: "pt",
  MZ: "pt",
  CV: "pt",
  GW: "pt",
  ST: "pt",
  TL: "pt",
  // Russian-speaking countries
  RU: "ru",
  BY: "ru",
  KZ: "ru",
  KG: "ru",
  // Japanese
  JP: "ja",
  // German-speaking countries
  DE: "de",
  AT: "de",
  CH: "de",
  LI: "de",
  // Indonesian
  ID: "id",
};

/** Returns the bundled language code that best fits a detected country. */
export function suggestLanguageForCountry(countryCode: string | null | undefined): string | null {
  const code = (countryCode ?? "").trim().toUpperCase();
  if (!code) return null;
  return COUNTRY_LANGUAGE[code] ?? null;
}

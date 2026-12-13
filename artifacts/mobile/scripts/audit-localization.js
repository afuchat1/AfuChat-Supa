#!/usr/bin/env node

/**
 * Small dependency-free localization audit.
 *
 * This intentionally checks the source files rather than importing the
 * TypeScript catalog. It can run before Metro, on a clean checkout, and in
 * CI. Legacy English phrase keys are reported as backlog; semantic keys are
 * the enforced contract for migrated UI.
 */

const fs = require("fs");
const path = require("path");

const mobileRoot = path.resolve(__dirname, "..");
const sourceRoots = ["app", "components", "context", "lib"].map((dir) =>
  path.join(mobileRoot, dir),
);
const catalogPath = path.join(mobileRoot, "lib", "uiTranslations.ts");
const registrySource = fs.readFileSync(catalogPath, "utf8");
const contentTranslationSource = fs.readFileSync(path.join(mobileRoot, "lib", "translate.ts"), "utf8");
const semanticStart = "const SEMANTIC_UI_TABLES";
const semanticEnd = "const REGISTERED_UI_TEXTS";
const supportedLanguages = [
  ...registrySource.matchAll(/\{\s*code:\s*"([a-z-]+)"/g),
].map((match) => match[1]);

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(fullPath);
    return /\.(tsx?|jsx?)$/.test(entry.name) ? [fullPath] : [];
  });
}

function quotedKeys(section) {
  return [...section.matchAll(/"([^"]+)":\s*"/g)].map((match) => match[1]);
}

function catalogSections(catalog) {
  const start = catalog.indexOf(semanticStart);
  const end = catalog.indexOf(semanticEnd);
  const semanticSource = catalog.slice(start, end < 0 ? catalog.length : end);
  const sections = [];
  const sectionPattern = new RegExp(
    `^\\s{2}(${supportedLanguages.join("|")}): \\{([\\s\\S]*?)^\\s{2}\\},`,
    "gm",
  );
  for (const match of semanticSource.matchAll(sectionPattern)) {
    sections.push({ language: match[1], body: match[2] });
  }
  return sections;
}

function collectSourceKeys(files) {
  const keys = new Set();
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/\bt\(\s*["']([^"']+)["']/g)) {
      if (/^[a-z][\w-]*\.[a-z][\w-]*$/.test(match[1])) keys.add(match[1]);
    }
    for (const match of source.matchAll(
      /\b(?:label|badge|title|subtitle|description|message|placeholder|accessibilityLabel|accessibilityHint)=["']([a-z][\w-]*\.[a-z][\w-]*)["']/g,
    )) {
      keys.add(match[1]);
    }
  }
  return keys;
}

function collectLiteralBacklog(files) {
  const findings = [];
  const ignored = new Set(["true", "false", "none"]);
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const lines = source.split(/\r?\n/);
    lines.forEach((line, index) => {
      const textChild = line.match(/<Text\b[^>]*>\s*([A-Za-z][^<{]*?)\s*<\/Text>/);
      const stringProp = line.match(
        /\b(?:placeholder|accessibilityLabel|accessibilityHint|title|label|description|message)=["']([A-Za-z][^"']*)["']/,
      );
      const match = textChild || stringProp;
      if (!match || ignored.has(match[1].trim())) return;
      if (/^\s*(https?:\/\/|[A-Z_]+$)/.test(match[1])) return;
      findings.push(`${path.relative(mobileRoot, file)}:${index + 1}: ${match[1].trim()}`);
    });
  }
  return findings;
}

const catalog = fs.readFileSync(catalogPath, "utf8");
const sections = catalogSections(catalog);
// Languages that ship their catalog in `lib/locales/<code>.ts` keep their
// semantic keys there instead of inline in the main catalog.
const localeDir = path.join(mobileRoot, "lib", "locales");
for (const language of supportedLanguages) {
  if (sections.some((section) => section.language === language)) continue;
  const bundlePath = path.join(localeDir, `${language}.ts`);
  if (!fs.existsSync(bundlePath)) continue;
  const bundleSource = fs.readFileSync(bundlePath, "utf8");
  // Every group that carries semantic keys, matching how the runtime merges
  // them into `SEMANTIC_UI_TABLES`.
  const semanticGroups = ["semantic", "settings", "chatLimit", "authLogin", "authScreen"];
  const body = semanticGroups
    .map((group) => bundleSource.match(new RegExp(`^\\s{2}${group}: \\{([\\s\\S]*?)^\\s{2}\\},`, "m")))
    .filter(Boolean)
    .map((match) => match[1])
    .join("\n");
  if (body) sections.push({ language, body });
}
const languageKeys = Object.fromEntries(
  supportedLanguages.map((language) => [
    language,
    sections
      .filter((section) => section.language === language)
      .flatMap((section) => quotedKeys(section.body)),
  ]),
);
const englishKeys = new Set(languageKeys.en);
const files = sourceRoots.flatMap(walk);
const usedKeys = collectSourceKeys(files);
const missing = [...usedKeys].filter((key) => key.includes(".") && !englishKeys.has(key)).sort();
const missingByLanguage = Object.fromEntries(
  supportedLanguages
    .filter((language) => language !== "en")
    .map((language) => [language, [...englishKeys].filter((key) => !languageKeys[language].includes(key))]),
);
const duplicateKeys = Object.fromEntries(
  supportedLanguages
    .map((language) => {
      const keys = sections
        .filter((section) => section.language === language)
        .flatMap((section) => quotedKeys(section.body));
      return [language, [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))]];
    })
    .filter(([, keys]) => keys.length > 0),
);
const emptyTranslations = Object.fromEntries(
  supportedLanguages
    .map((language) => [
      language,
      sections
        .filter((section) => section.language === language)
        .flatMap((section) => [...section.body.matchAll(/"([^"]+)":\s*""/g)].map((match) => match[1])),
    ])
    .filter(([, keys]) => keys.length > 0),
);
// Only the English-enumerated groups can have "extra" keys: phrase and auth
// tables are identity tables, where every non-English key is legitimately
// absent from the English block.
const enumeratedGroups = ["semantic", "settings", "chatLimit"];
function enumeratedKeys(language, source) {
  const keys = [];
  for (const group of enumeratedGroups) {
    const match = source.match(new RegExp(`^  ${group}: \\{([\\s\\S]*?)^  \\},`, "m"));
    if (match) keys.push(...quotedKeys(match[1]));
  }
  return keys;
}
const extraByLanguage = Object.fromEntries(
  supportedLanguages
    .filter((language) => language !== "en")
    .map((language) => {
      const bundlePath = path.join(mobileRoot, "lib", "locales", `${language}.ts`);
      const bundleSource = fs.existsSync(bundlePath) ? fs.readFileSync(bundlePath, "utf8") : "";
      const keys = enumeratedKeys(language, registrySource).concat(
        enumeratedKeys(language, bundleSource),
      );
      return [language, [...new Set(keys)].filter((key) => !englishKeys.has(key))];
    })
    .filter(([, keys]) => keys.length > 0),
);
const placeholderPattern = /\{\{(\w+)\}\}/g;
function placeholders(value) {
  return [...value.matchAll(placeholderPattern)].map((match) => match[1]).sort();
}
function brandMentions(value) {
  const withoutProductUrls = value
    .replace(/\b(?:https?:\/\/)?(?:www\.)?github\.com\/afuchat\b/gi, "")
    .replace(/\b(?:[a-z0-9-]+\.)*afuchat\.com\b/gi, "");
  return [...withoutProductUrls.matchAll(/\bAfuChat\b/gi)].map((match) => match[0]);
}
const placeholderIssues = [];
const brandIssues = [];
const englishValues = new Map();
const catalogEntryPattern = /"([^"]+)":\s*"((?:\\.|[^"\\])*)"/g;
function unescapeCatalogValue(value) {
  return value.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
}
for (const section of sections.filter((item) => item.language === "en")) {
  for (const match of section.body.matchAll(catalogEntryPattern)) {
    englishValues.set(match[1], unescapeCatalogValue(match[2]));
  }
}
for (const section of sections.filter((item) => item.language !== "en")) {
  for (const match of section.body.matchAll(catalogEntryPattern)) {
    const expected = placeholders(englishValues.get(match[1]) ?? match[1]);
    const actual = placeholders(unescapeCatalogValue(match[2]));
    if (expected.join("|") !== actual.join("|")) {
      placeholderIssues.push(`${section.language}:${match[1]} expected [${expected.join(", ")}] got [${actual.join(", ")}]`);
    }
    const source = englishValues.get(match[1]) ?? "";
    const translated = unescapeCatalogValue(match[2]);
    const sourceBrands = brandMentions(source);
    const translatedBrands = brandMentions(translated);
    const exactBrandCount = translatedBrands.filter((brand) => brand === "AfuChat").length;
    if (
      translatedBrands.length !== exactBrandCount ||
      (sourceBrands.length > 0 && sourceBrands.length !== exactBrandCount)
    ) {
      brandIssues.push(`${section.language}:${match[1]} must preserve AfuChat exactly`);
    }
  }
}
if (!registrySource.includes("normalizeAfuChatBrandName(")) {
  brandIssues.push("all bundled UI translations must normalize the AfuChat brand name");
}
if (
  !contentTranslationSource.includes("protectAfuChatBrand(") ||
  !contentTranslationSource.includes(".restore(translated)")
) {
  brandIssues.push("translated user content must protect and restore the AfuChat brand name");
}
const literalBacklog = collectLiteralBacklog(files);

// ── Certified languages ──────────────────────────────────────────────────────
// A language may only be offered in the app when every string the UI routes
// through `t()` / `tp()` has a translation for it. Anything missing falls back
// to English (or word-by-word), which is exactly the mixed-language screen we
// refuse to ship. `lib/localeCertification.ts` is the published list; this
// check keeps it honest.
const tableGroups = [
  "phrases", "core", "offline", "appUi", "common",
  "chatLimit", "authLogin", "semantic", "settings", "authScreen",
];
// Baseline of hard-coded literal copy still outside the i18n system. The
// number may go down as copy is migrated; it may never go up, so new UI copy
// must go through `t()` and be translated instead of adding to this backlog.
const LITERAL_BACKLOG_BUDGET = 1656;
const certificationPath = path.join(mobileRoot, "lib", "localeCertification.ts");
const certifiedLanguages = fs.existsSync(certificationPath)
  ? [...fs.readFileSync(certificationPath, "utf8").matchAll(/"([a-z-]+)"/g)].map((match) => match[1])
  : ["en"];

function collectEntries(body, into) {
  // Keys may be quoted or bare identifiers (`Cancel: "Ghairi"`).
  for (const match of body.matchAll(
    /(?:"((?:\\.|[^"\\])*)"|([A-Za-z_$][\w$]*))\s*:\s*"((?:\\.|[^"\\])*)"/g,
  )) {
    const key = match[1] ?? match[2];
    if (into.has(key)) continue;
    into.set(key, match[3].replace(/\\"/g, '"').replace(/\\\\/g, "\\"));
  }
}

function inlineTableEntries() {
  const result = {};
  for (const group of tableGroups) {
    const start = registrySource.indexOf(`withLocales("${group}"`);
    if (start < 0) continue;
    const end = registrySource.indexOf("\n});", start);
    const block = registrySource.slice(start, end < 0 ? registrySource.length : end);
    // `\n` after `{` skips single-line identity blocks like `en: {},` which
    // would otherwise swallow the next language's whole table.
    for (const match of block.matchAll(/^  ([a-z-]+): \{\n([\s\S]*?)^  \},/gm)) {
      collectEntries(match[2], (result[match[1]] ??= new Map()));
    }
  }
  return result;
}

function bundleTableEntries() {
  const result = {};
  const bundleDir = path.join(mobileRoot, "lib", "locales");
  if (!fs.existsSync(bundleDir)) return result;
  for (const file of fs.readdirSync(bundleDir)) {
    if (!file.endsWith(".ts") || file === "types.ts") continue;
    const source = fs.readFileSync(path.join(bundleDir, file), "utf8");
    const entries = new Map();
    for (const group of tableGroups) {
      const match = source.match(new RegExp(`^  ${group}: \\{\\n([\\s\\S]*?)^  \\},`, "m"));
      if (match) collectEntries(match[1], entries);
    }
    result[file.replace(/\.ts$/, "")] = entries;
  }
  return result;
}

const tableEntriesByLanguage = { ...inlineTableEntries() };
for (const [code, entries] of Object.entries(bundleTableEntries())) {
  const merged = (tableEntriesByLanguage[code] ??= new Map());
  for (const [key, value] of entries) if (!merged.has(key)) merged.set(key, value);
}

// Copy that is legitimately identical to English (brand and identifiers).
const IDENTICAL_BY_DESIGN = /^(Premium|you@example\.com|https:\/\/…|Audio|Video|Images|Apps|System|All|or|and)$/;

/** English strings the UI passes through the translator, semantic keys aside. */
function collectTranslationContract(sourceFiles) {
  const strings = new Set();
  for (const file of sourceFiles) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/\bt\(\s*"((?:\\.|[^"\\])*)"/g)) strings.add(match[1]);
    for (const match of source.matchAll(/\bt\(\s*'((?:\\.|[^'\\])*)'/g)) strings.add(match[1]);
    for (const match of source.matchAll(/\btp\(\s*"((?:\\.|[^"\\])*)",\s*"((?:\\.|[^"\\])*)"/g)) {
      strings.add(match[1]);
      strings.add(match[2]);
    }
  }
  return [...strings].filter((value) => value && !/^[a-z][\w-]*\.[a-z][\w-]*$/.test(value));
}

const translationContract = collectTranslationContract(files);
const certificationIssues = [];
const certifiedCoverage = {};
for (const language of certifiedLanguages) {
  if (!supportedLanguages.includes(language)) {
    certificationIssues.push(`${language}: certified but not in UI_LANGUAGE_REGISTRY`);
    continue;
  }
  const entries = tableEntriesByLanguage[language] ?? new Map();
  const untranslated = language === "en"
    ? []
    : translationContract.filter((value) => !entries.has(value));
  const copiedFromEnglish = language === "en"
    ? []
    : translationContract.filter(
        (value) =>
          entries.has(value) &&
          entries.get(value) === value &&
          value.split(/\s+/).length >= 2 &&
          !IDENTICAL_BY_DESIGN.test(value),
      );
  certifiedCoverage[language] = {
    total: translationContract.length,
    missing: untranslated.length,
  };
  if (copiedFromEnglish.length) {
    certificationIssues.push(
      `${language}: ${copiedFromEnglish.length} strings copied from English (${copiedFromEnglish
        .slice(0, 3)
        .join(" · ")}${copiedFromEnglish.length > 3 ? " …" : ""})`,
    );
  }
  if (untranslated.length) {
    certificationIssues.push(
      `${language}: ${untranslated.length} UI strings untranslated (${untranslated.slice(0, 5).join(" · ")}${
        untranslated.length > 5 ? " …" : ""
      })`,
    );
  }
}
if (literalBacklog.length > LITERAL_BACKLOG_BUDGET) {
  certificationIssues.push(
    `hard-coded UI copy grew from ${LITERAL_BACKLOG_BUDGET} to ${literalBacklog.length} findings — new copy must use t() and be translated`,
  );
}

console.log(`Localization audit: ${files.length} source files`);
console.log(`Semantic catalog: ${englishKeys.size} keys`);
console.log(`Semantic keys used: ${[...usedKeys].filter((key) => key.includes(".")).length}`);
console.log(`Literal UI backlog: ${literalBacklog.length} findings (budget ${LITERAL_BACKLOG_BUDGET})`);
console.log(
  `Certified languages: ${certifiedLanguages.length} (${translationContract.length} translated UI strings each)`,
);
for (const [language, { total, missing: missingCount }] of Object.entries(certifiedCoverage)) {
  if (missingCount) console.log(`  ${language}: ${total - missingCount}/${total}`);
}

if (missing.length) {
  console.error("\nMissing semantic keys:");
  missing.forEach((key) => console.error(`  - ${key}`));
}

for (const [language, keys] of Object.entries(missingByLanguage)) {
  if (keys.length) {
    console.error(`\nMissing ${language} translations (${keys.length}):`);
    keys.forEach((key) => console.error(`  - ${key}`));
  }
}

if (Object.keys(duplicateKeys).length) {
  console.error("\nDuplicate semantic keys:");
  for (const [language, keys] of Object.entries(duplicateKeys)) {
    console.error(`  ${language}: ${keys.join(", ")}`);
  }
}

if (Object.keys(emptyTranslations).length) {
  console.error("\nEmpty semantic translations:");
  for (const [language, keys] of Object.entries(emptyTranslations)) {
    console.error(`  ${language}: ${keys.join(", ")}`);
  }
}

if (Object.keys(extraByLanguage).length) {
  console.error("\nExtra semantic keys not present in English:");
  for (const [language, keys] of Object.entries(extraByLanguage)) {
    console.error(`  ${language}: ${keys.join(", ")}`);
  }
}

if (placeholderIssues.length) {
  console.error("\nInterpolation placeholder mismatches:");
  placeholderIssues.forEach((issue) => console.error(`  - ${issue}`));
}

if (brandIssues.length) {
  console.error("\nAfuChat brand-name mismatches:");
  brandIssues.forEach((issue) => console.error(`  - ${issue}`));
}

if (literalBacklog.length) {
  console.log("\nRemaining literal UI copy (migration backlog, not a failure):");
  literalBacklog.slice(0, 25).forEach((finding) => console.log(`  - ${finding}`));
  if (literalBacklog.length > 25) console.log(`  … ${literalBacklog.length - 25} more`);
}

if (certificationIssues.length) {
  console.error("\nLanguage certification failures (fix before offering the language):");
  certificationIssues.forEach((issue) => console.error(`  - ${issue}`));
}

const strictLiterals = process.argv.includes("--strict-literals");
if (
  certificationIssues.length ||
  missing.length ||
  Object.keys(duplicateKeys).length ||
  Object.keys(emptyTranslations).length ||
  Object.keys(extraByLanguage).length ||
  placeholderIssues.length ||
  brandIssues.length ||
  Object.values(missingByLanguage).some((keys) => keys.length) ||
  (strictLiterals && literalBacklog.length)
) {
  process.exitCode = 1;
}
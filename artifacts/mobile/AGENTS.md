# AfuChat app — contribution rules

## Localization is a gate, not a nice-to-have

The UI never mixes languages: a screen is either fully translated for the
selected language or the language is not offered at all.

**The rules (enforced by `pnpm audit:i18n`, `scripts/audit-localization.js`):**

1. **Every user-facing string goes through the i18n API.** Use
   `const { t, tp } = useLanguage()` and `t("English source text")` for UI
   copy — buttons, labels, placeholders, alerts, empty states. Never hardcode
   English text in JSX (`<Text>Save</Text>`), `placeholder="…"`,
   `accessibilityLabel="…"` or `Alert.alert("…")`.
2. **Every string you add gets a translation in every certified language.**
   Add the English key and its translation to each language catalog:
   - bundled languages: `lib/locales/<code>.ts` (`phrases` group for plain
     strings, `semantic`/`settings` groups for semantic keys)
   - the original languages (`en`, `sw`, `fr`, `es`, `ar`, `zh`, `am`, `rw`,
     `lg`): the inline tables in `lib/uiTranslations.ts`
3. **Only certified languages are selectable.** `lib/localeCertification.ts`
   lists them and `lib/languageOptions.ts` filters every picker with it. Add a
   language to that list only once its coverage is complete — the audit fails
   if it is not.
4. **The audit must pass before you push.** `pnpm audit:i18n` fails on a
   missing translation, a placeholder (`{{name}}`) or `AfuChat` brand mismatch,
   a string copied from English, a certified language that is not in the
   registry, and any growth of the hard-coded-copy backlog.

Run it from `artifacts/mobile`:

```bash
pnpm audit:i18n             # the gate
pnpm audit:i18n:strict      # also fails on any remaining hard-coded literal
```

## Known backlog

~1650 hard-coded strings outside the i18n system still render English in every
language (contacts, communities, parts of chat). The audit reports them and
refuses to let the count grow: migrate the copy you touch to `t()`, never add
new literals. Lower `LITERAL_BACKLOG_BUDGET` in `scripts/audit-localization.js`
as the backlog shrinks.

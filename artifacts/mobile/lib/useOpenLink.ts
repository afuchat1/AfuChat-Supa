import { useCallback } from "react";
import * as Clipboard from "expo-clipboard";
import { showAlert } from "@/lib/alert";
import { useLanguage } from "@/context/LanguageContext";
import {
  hostOfUrl,
  isOwnSiteUrl,
  isWebUrl,
  openExternalLink,
} from "@/lib/openExternalLink";

export { isWebUrl } from "@/lib/openExternalLink";

// Default tap: our own links route inside AfuChat. Anything else leaves the
// app, so the user is told first that the site is not ours or verified by us.
export function useOpenLink() {
  const { t } = useLanguage();

  return useCallback(
    (url: string) => {
      const trimmed = url.trim();
      if (!trimmed) return;

      if (!isWebUrl(trimmed) || isOwnSiteUrl(trimmed)) {
        void openExternalLink(trimmed).catch(() => {});
        return;
      }

      showAlert(
        hostOfUrl(trimmed) || t("Link"),
        t("This link opens a website outside AfuChat. We do not control what it shows."),
        [
          { text: t("Cancel"), style: "cancel" },
          {
            text: t("Open"),
            onPress: () => {
              void openExternalLink(trimmed).catch(() => {});
            },
          },
        ],
      );
    },
    [t],
  );
}

// Long-press on any link shows native Android link actions.
export function useOpenLinkActions() {
  const openInBrowser = useCallback((url: string) => {
    void openExternalLink(url).catch(() => {});
  }, []);

  const showLinkSheet = useCallback(
    (url: string) => {
      const display = url.length > 52 ? url.slice(0, 52) + "\u2026" : url;
      showAlert("Open Link", display, [
        { text: "Open externally", onPress: () => openInBrowser(url) },
        { text: "Copy Link",             onPress: () => Clipboard.setStringAsync(url).catch(() => {}) },
        { text: "Cancel", style: "cancel" },
      ]);
    },
    [openInBrowser],
  );

  return { showLinkSheet, openInBrowser };
}

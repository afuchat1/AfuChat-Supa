/**
 * Shown when the server refused the stored session.
 *
 * An expired session is not a football data failure, so it is never rendered as
 * one: the only way forward is signing in again, and the card says so.
 */
import React from "react";
import { useLanguage } from "@/context/LanguageContext";
import { safeRouter } from "@/lib/navUtils";
import { StateCard } from "./primitives";

export function SessionExpiredCard() {
  const { t } = useLanguage();
  return (
    <StateCard
      icon="lock-closed-outline"
      title={t("Your session expired. Please sign in again.")}
      actionLabel={t("Sign in")}
      onAction={() => safeRouter.replace("/(auth)/login")}
    />
  );
}

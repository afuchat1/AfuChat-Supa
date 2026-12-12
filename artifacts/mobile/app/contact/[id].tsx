/**
 * Legacy profile link (/contact/<uuid>).
 *
 * Public profile URLs are now the readable handle form (/@username). This
 * route keeps old links and older app builds working, then rewrites the
 * address bar to the canonical handle URL so the user id never stays visible.
 */

import React from "react";
import { router, useLocalSearchParams } from "expo-router";
import { ProfileScreen } from "@/components/profile/ProfileScreen";

export default function ContactRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();

  return (
    <ProfileScreen
      profileId={id}
      onLoaded={({ handle }) => {
        if (!handle) return;
        const target = `/@${handle}`;
        try {
          router.replace(target as any);
        } catch {}
      }}
    />
  );
}

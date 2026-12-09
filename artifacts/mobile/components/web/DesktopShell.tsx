import React from "react";

/**
 * Desktop navigation is intentionally disabled until AfuChat ships its
 * dedicated desktop experience. Keep this compatibility wrapper mobile-only
 * so an old import cannot accidentally restore the retired desktop shell.
 */
export default function DesktopShell({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

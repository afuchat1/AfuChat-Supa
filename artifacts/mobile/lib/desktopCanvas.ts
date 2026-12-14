import { Platform } from "react-native";

// Mirrors DESKTOP_SHELL_BREAKPOINT in components/web/DesktopShell.tsx. Kept
// here so route layouts can ask "is the desktop chats canvas showing?" without
// importing the shell (which would create an import cycle).
const DESKTOP_MIN_WIDTH = 980;

/**
 * True when a conversation is open in the web desktop shell's detail pane, so
 * the chat can share the chat list's card surface instead of the page canvas.
 */
export function isDesktopChatPane(width: number): boolean {
  return Platform.OS === "web" && width >= DESKTOP_MIN_WIDTH;
}

/**
 * True when the web desktop shell is showing the chats surface, which paints
 * its own full-display canvas behind the floating cards. Navigator scenes stay
 * transparent there so the canvas is visible across the whole display instead
 * of only in the gaps around the cards.
 */
export function isDesktopChatsCanvas(pathname: string, width: number): boolean {
  if (Platform.OS !== "web" || width < DESKTOP_MIN_WIDTH) return false;
  const path = pathname || "/";
  return (
    path === "/" ||
    path === "/chats" ||
    path === "/(tabs)" ||
    path === "/(tabs)/chats" ||
    path.startsWith("/chat/") ||
    path.startsWith("/chat-info/")
  );
}

let _mod: typeof import("expo-haptics") | null | undefined;

function getHaptics() {
  if (_mod === undefined) {
    try {
      _mod = require("expo-haptics");
    } catch {
      _mod = null;
    }
  }
  return _mod;
}

export function impactAsync(style?: any): Promise<void> {
  const h = getHaptics();
  if (!h) return Promise.resolve();
  return h.impactAsync(style);
}

export function notificationAsync(type?: any): Promise<void> {
  const h = getHaptics();
  if (!h) return Promise.resolve();
  return h.notificationAsync(type);
}

export function selectionAsync(): Promise<void> {
  const h = getHaptics();
  if (!h) return Promise.resolve();
  return h.selectionAsync();
}

export const ImpactFeedbackStyle = (() => {
  try { return require("expo-haptics").ImpactFeedbackStyle; } catch { return { Light: "light", Medium: "medium", Heavy: "heavy" }; }
})();

export const NotificationFeedbackType = (() => {
  try { return require("expo-haptics").NotificationFeedbackType; } catch { return { Success: "success", Warning: "warning", Error: "error" }; }
})();

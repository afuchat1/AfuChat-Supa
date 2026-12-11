type AudioFocusListener = (source?: string) => void;

const listeners = new Set<AudioFocusListener>();

function notify(source?: string) {
  // Copy first so a listener can safely unsubscribe while stopping.
  [...listeners].forEach((listener) => {
    try {
      listener(source);
    } catch {}
  });
}

export const audioFocus = {
  subscribe(listener: AudioFocusListener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /**
   * Claim audio focus for a sound/microphone surface. `source` lets a player
   * ignore its own claim while every other audio consumer stops.
   */
  claim(source?: string) {
    notify(source);
  },
  claimRecording() {
    notify();
  },
};

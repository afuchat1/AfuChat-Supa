import { Platform } from "react-native";
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import type { AudioPlayer } from "expo-audio";

// Incoming calls ring the phone instead of posting a notification banner.
// The ringtone loops until the call is answered, declined, or cancelled.
const RINGTONE_SOURCE = require("../assets/sounds/ringtone.wav");

let player: AudioPlayer | null = null;
let ringing = false;

function getPlayer(): AudioPlayer | null {
  if (Platform.OS === "web") return null;
  if (player) return player;
  try {
    player = createAudioPlayer(RINGTONE_SOURCE, { updateInterval: 500 });
    player.loop = true;
    player.volume = 0.9;
  } catch {
    return null;
  }
  return player;
}

export function startIncomingCallRingtone() {
  if (ringing) return;
  ringing = true;
  void (async () => {
    const sound = getPlayer();
    if (!sound) return;
    await setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      interruptionMode: "mixWithOthers",
    });
    if (!ringing) return;
    await sound.seekTo(0);
    sound.play();
  })().catch((error) => {
    if (__DEV__) console.warn("[calls] ringtone failed", error);
  });
}

export function stopIncomingCallRingtone() {
  if (!ringing) return;
  ringing = false;
  try {
    player?.pause();
  } catch {}
}

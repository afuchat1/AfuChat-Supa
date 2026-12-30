/**
 * Signed-in devices, backed by the account's real auth sessions.
 *
 * Every Afu product signs in against the same Supabase project, so
 * `auth.sessions` is the account's one true device list. The RPCs in
 * `supabase/migrations/20261229000000_session_device_management.sql` expose it
 * to the app and let it terminate a single session without touching any other.
 */
import { Platform } from "react-native";
import * as Device from "expo-device";
import { supabase } from "@/lib/supabase";

export type DeviceSession = {
  id: string;
  device_name: string;
  device_type: string;
  platform: string;
  ip_address: string | null;
  user_agent: string | null;
  location: string | null;
  last_seen: string;
  created_at: string;
  is_current: boolean;
};

/** Label this session with the device it runs on. Safe to call repeatedly. */
export async function registerCurrentDeviceSession(): Promise<void> {
  const deviceName = Device.deviceName || Device.modelName || "This device";
  const deviceType = Device.deviceType === Device.DeviceType.TABLET ? "Tablet" : "Phone";
  const model = Device.modelName ?? null;

  const { error } = await supabase.rpc("register_device_session", {
    p_device_name: deviceName,
    p_device_type: deviceType,
    p_platform: Platform.OS,
    p_device_model: model,
  });
  if (error) throw error;
}

/** The account's signed-in devices, current device first. */
export async function listDeviceSessions(): Promise<DeviceSession[]> {
  const { data, error } = await supabase.rpc("list_device_sessions");
  if (error) throw error;
  return (data ?? []) as DeviceSession[];
}

/** End one device's session. The caller's own session is never a target. */
export async function revokeDeviceSession(sessionId: string): Promise<void> {
  const { error } = await supabase.rpc("revoke_device_session", { p_session_id: sessionId });
  if (error) throw error;
}

/** End every session except this device; returns how many were ended. */
export async function revokeOtherDeviceSessions(): Promise<number> {
  const { data, error } = await supabase.rpc("revoke_other_device_sessions");
  if (error) throw error;
  return typeof data === "number" ? data : 0;
}

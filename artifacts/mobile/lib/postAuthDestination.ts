import { supabase } from "@/lib/supabase";

/**
 * Where a signed-in user belongs right after authentication: profile setup
 * while it is still pending, the app home once it is done.
 */
export async function getPostAuthDestination(userId: string): Promise<string> {
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("onboarding_completed")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return profile?.onboarding_completed === true ? "/(tabs)/chats" : "/onboarding";
}

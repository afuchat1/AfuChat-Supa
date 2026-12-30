import React, { useState, useRef, useEffect } from "react";
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { KeyboardAvoidingViewCompat as KeyboardAvoidingView } from "@/components/KeyboardAvoidingViewCompat";
import { StatusBar } from "expo-status-bar";
import { DESKTOP_CARD_SHADOW } from "@/constants/desktopCardShadow";
import { TextInput } from "@/components/ui/AfuTextInput";
import type { TextInputInstance } from "react-native";

import { router, useGlobalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { GlassBackButton } from "@/components/ui/GlassBackButton";
import AuthContent from "@/components/ui/AuthContent";
import SessionEndedNotice from "@/components/ui/SessionEndedNotice";
import * as WebBrowser from "expo-web-browser";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { LinearGradient } from "@/components/ui/SafeGradient";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/lib/supabase";
import { SUPABASE_EDGE_URL, SUPABASE_ANON_KEY } from "@/lib/env";
import { messageFromError, messageFromResponse } from "@/lib/apiErrors";
import { useAuth } from "@/context/AuthContext";
import { isExpoGo } from "@/lib/expoEnvironment";
import { getAuthRedirectUrl } from "@/lib/authRedirect";
import { useTheme } from "@/hooks/useTheme";
import { useAppAccent } from "@/context/AppAccentContext";
import { useLanguage } from "@/context/LanguageContext";
import { showAlert } from "@/lib/alert";
import { getPostAuthDestination } from "@/lib/postAuthDestination";
import { normalizeRedirectTarget } from "@/lib/authRedirectTarget";
import AfuBrandLockup from "@/components/ui/AfuBrandLockup";
import AuthDesktopHero from "@/components/web/AuthDesktopHero";
import AuthLanguagePicker from "@/components/web/AuthLanguagePicker";
import { GitHubLogo, GoogleLogo } from "@/components/ui/OAuthLogos";
import Colors from "@/constants/colors";
import {
  isNativeGoogleConfigurationError,
  signInSilentlyWithNativeGoogle,
  signInWithNativeGoogleOneTap,
} from "@/lib/nativeGoogleAuth";
import {
  continueWithGoogleOAuth,
  getGoogleAuthDestination,
} from "@/lib/googleOAuth";

const BIO_REFRESH_KEY = "afu_bio_refresh_token";
const BIO_EMAIL_KEY = "afu_bio_display_email";
const PENDING_INVITE_KEY = "afuchat_pending_invite_code";

// ─── Soft orb ─────────────────────────────────────────────────────────────────
function SoftOrb({ cx, cy, size, color }: { cx: number; cy: number; size: number; color: string }) {
  return (
    <>
      <View style={{ position: "absolute", left: cx - size * 0.75, top: cy - size * 0.75, width: size * 1.5, height: size * 1.5, borderRadius: size * 0.75, backgroundColor: color, opacity: 0.07 }} />
      <View style={{ position: "absolute", left: cx - size * 0.5, top: cy - size * 0.5, width: size, height: size, borderRadius: size * 0.5, backgroundColor: color, opacity: 0.11 }} />
      <View style={{ position: "absolute", left: cx - size * 0.27, top: cy - size * 0.27, width: size * 0.54, height: size * 0.54, borderRadius: size * 0.27, backgroundColor: color, opacity: 0.16 }} />
    </>
  );
}

// ─── Glass input ──────────────────────────────────────────────────────────────
function AuthInput({ icon, placeholder, value, onChangeText, secureTextEntry, keyboardType, inputMode, autoCapitalize, autoComplete, maxLength, testID, rightElement, onSubmitEditing, returnKeyType, inputRef, accent }: any) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[inp.wrap, {
      backgroundColor: colors.inputBg,
      borderColor: focused ? accent : colors.border,
    }]}>
      <Ionicons name={icon} size={17} color={focused ? accent : colors.iconMuted} style={inp.icon} />
      <TextInput
        ref={inputRef}
        appearance="embedded"
        style={inp.text}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        value={value} onChangeText={onChangeText}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType} autoCapitalize={autoCapitalize ?? "none"}
        inputMode={inputMode} autoComplete={autoComplete} maxLength={maxLength} testID={testID} autoCorrect={false}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onSubmitEditing={onSubmitEditing} returnKeyType={returnKeyType ?? "next"}
      />
      {rightElement}
    </View>
  );
}
const inp = StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "center", borderRadius: 999, paddingHorizontal: 18, height: 56, borderWidth: StyleSheet.hairlineWidth },
  icon: { marginRight: 10 },
  text: { flex: 1, fontSize: 15, fontFamily: "Inter_400Regular", height: 56, outlineStyle: "none" } as any,
});

// ─── Glass modal wrapper ───────────────────────────────────────────────────────
function GlassModal({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  const { colors } = useTheme();
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.94)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: visible ? 1 : 0, duration: 240, useNativeDriver: true }),
      Animated.spring(scale, { toValue: visible ? 1 : 0.94, useNativeDriver: true, tension: 220, friction: 22 }),
    ]).start();
  }, [visible]);
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[gm.overlay, { opacity }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <KeyboardAvoidingView style={gm.keyboardLayer} behavior="padding" keyboardVerticalOffset={0}>
          <ScrollView
            style={gm.modalScroll}
            contentContainerStyle={gm.modalScrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <Animated.View style={[gm.card, { transform: [{ scale }], backgroundColor: colors.cardSurface, borderColor: colors.border }]}>
              <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.cardSurface }]} />
              <View style={[gm.topBorder, { backgroundColor: colors.border }]} />
              {children}
            </Animated.View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}
const gm = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)" },
  keyboardLayer: { flex: 1 },
  modalScroll: { flex: 1 },
  modalScrollContent: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 420, borderRadius: 28, overflow: "hidden", borderWidth: 1 },
  topBorder: { height: 1, marginHorizontal: 0 },
});

// ─── Forgot password modal ─────────────────────────────────────────────────────
function ForgotPasswordModal({ visible, onClose, accent }: { visible: boolean; onClose: () => void; isDark: boolean; accent: string }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPwd, setShowPwd] = useState(false);

  useEffect(() => {
    if (!visible) {
      const t = setTimeout(() => { setStep("email"); setEmail(""); setCode(""); setNewPwd(""); setConfirmPwd(""); }, 250);
      return () => clearTimeout(t);
    }
  }, [visible]);

  async function sendCode() {
    if (!email.trim()) return showAlert(t("Enter email"), t("Please enter your email address."));
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: "https://afuchat.com/" });
    setLoading(false);
    if (error) showAlert(t("Error"), error.message);
    else setStep("code");
  }

  async function doReset() {
    if (!code.trim()) return showAlert(t("Enter code"), t("Check your email for the 6-digit code."));
    if (newPwd.length < 6) return showAlert(t("Too short"), t("Password must be at least 6 characters."));
    if (newPwd !== confirmPwd) return showAlert(t("Mismatch"), t("Passwords don't match."));
    setLoading(true);
    const { error: e1 } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "recovery" });
    if (e1) { setLoading(false); return showAlert(t("Invalid code"), t("The code is invalid or expired.")); }
    const { error: e2 } = await supabase.auth.updateUser({ password: newPwd });
    setLoading(false);
    if (e2) showAlert(t("Error"), e2.message);
    else {
      showAlert(t("Password updated"), t("Your password has been changed. Please sign in."));
      // This device only: a password change in AfuChat must not end the
      // account's other sessions, in AfuChat or in another Afu product.
      await supabase.auth.signOut({ scope: "local" });
      onClose();
    }
  }

  return (
    <GlassModal visible={visible} onClose={onClose}>
      <View style={{ paddingHorizontal: 24, paddingTop: 22, paddingBottom: 24 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <Text style={{ fontSize: 20, fontFamily: "Inter_700Bold", color: colors.text }}>
            {step === "email" ? t("Reset password") : t("New password")}
          </Text>
          <TouchableOpacity onPress={onClose} hitSlop={12}>
            <Ionicons name="close" size={20} color={colors.iconMuted} />
          </TouchableOpacity>
        </View>
        <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.textSecondary, marginBottom: 20, lineHeight: 20 }}>
          {step === "email" ? t("Enter your email to receive a reset code") : t("Reset code sent to {{email}}", { email })}
        </Text>
        <View style={{ gap: 12 }}>
          {step === "email" ? (
            <>
              <AuthInput icon="mail" placeholder={t("Email address")} value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" returnKeyType="go" onSubmitEditing={sendCode} accent={accent} />
              <TouchableOpacity style={[sc.primaryBtn, loading && { opacity: 0.6 }]} onPress={sendCode} disabled={loading} activeOpacity={0.85}>
                <LinearGradient colors={[accent, Colors.brandDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={sc.primaryGrad}>
                  {loading ? <ActivityIndicator color="#fff" size="small" /> : (
                    <Text style={sc.primaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
                      {t("Send reset code")}
                    </Text>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <AuthInput icon="keypad" placeholder={t("6-digit code from email")} value={code} onChangeText={setCode} keyboardType="number-pad" accent={accent} />
              <AuthInput icon="lock-closed" placeholder={t("New password")} value={newPwd} onChangeText={setNewPwd} secureTextEntry={!showPwd} accent={accent}
                rightElement={<TouchableOpacity onPress={() => setShowPwd(p => !p)} style={{ padding: 4 }}><Ionicons name={showPwd ? "eye-off" : "eye"} size={17} color={colors.iconMuted} /></TouchableOpacity>}
              />
              <AuthInput icon="lock-closed" placeholder={t("Confirm password")} value={confirmPwd} onChangeText={setConfirmPwd} secureTextEntry={!showPwd} returnKeyType="go" onSubmitEditing={doReset} accent={accent} />
              <TouchableOpacity style={[sc.primaryBtn, loading && { opacity: 0.6 }]} onPress={doReset} disabled={loading} activeOpacity={0.85}>
                <LinearGradient colors={[accent, Colors.brandDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={sc.primaryGrad}>
                  {loading ? <ActivityIndicator color="#fff" size="small" /> : (
                    <Text style={sc.primaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
                      {t("Update password")}
                    </Text>
                  )}
                </LinearGradient>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setStep("email")} style={{ alignSelf: "center", paddingVertical: 4 }}>
                <Text style={{ fontSize: 13, fontFamily: "Inter_500Medium", color: accent }}>{t("← Back / Resend")}</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </GlassModal>
  );
}

// ─── Email verify modal ────────────────────────────────────────────────────────
function EmailVerifyModal({ visible, email, onClose, onVerified, isDark, accent }: { visible: boolean; email: string; onClose: () => void; onVerified: () => void; isDark: boolean; accent: string }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const sentRef = useRef(false);
  const codeInputRef = useRef<TextInputInstance>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    if (visible && email) {
      if (!sentRef.current) { sentRef.current = true; void sendCode(); }
      focusTimerRef.current = setTimeout(
        () => codeInputRef.current?.focus(),
        Platform.OS === "android" ? 400 : 250,
      );
    } else if (!visible) {
      sentRef.current = false;
      setCode("");
      codeInputRef.current?.blur();
    }
    return () => {
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    };
  }, [visible, email]);

  async function sendCode() {
    setSending(true);
    await supabase.auth.resend({ type: "signup", email });
    setSending(false);
  }

  async function verify() {
    if (code.length !== 6) return showAlert(t("Enter code"), t("Please enter the 6-digit code from your email."));
    setLoading(true);
    const { error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: "signup" });
    setLoading(false);
    if (error) showAlert(t("Invalid code"), t("The code is incorrect or expired. Try resending."));
    else {
      Keyboard.dismiss();
      onVerified();
    }
  }

  return (
    <GlassModal visible={visible} onClose={onClose}>
      <View style={{ paddingHorizontal: 24, paddingTop: 22, paddingBottom: 24 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <Text style={{ fontSize: 20, fontFamily: "Inter_700Bold", color: colors.text }}>{t("Verify your email")}</Text>
          <TouchableOpacity onPress={onClose} hitSlop={12}><Ionicons name="close" size={20} color={colors.iconMuted} /></TouchableOpacity>
        </View>
        <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.textSecondary, marginBottom: 20, lineHeight: 20 }}>
          {sending ? t("Sending verification code…") : t("We sent a 6-digit code to {{email}}", { email })}
        </Text>
        <View style={{ gap: 12 }}>
          <AuthInput
            inputRef={codeInputRef}
            testID="login-email-code-input"
            icon="keypad"
            placeholder={t("6-digit code")}
            value={code}
            onChangeText={(value: string) => setCode(value.replace(/\D/g, "").slice(0, 6))}
            keyboardType="number-pad"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            returnKeyType="done"
            onSubmitEditing={verify}
            accent={accent}
          />
          <TouchableOpacity style={[sc.primaryBtn, (loading || sending || code.length !== 6) && { opacity: 0.6 }]} onPress={verify} disabled={loading || sending || code.length !== 6} activeOpacity={0.85}>
            <LinearGradient colors={[accent, Colors.brandDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={sc.primaryGrad}>
              {(loading || sending) ? <ActivityIndicator color="#fff" size="small" /> : (
                <Text style={sc.primaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
                  {t("Verify email")}
                </Text>
              )}
            </LinearGradient>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { setCode(""); sentRef.current = false; sendCode(); }} disabled={sending} style={{ alignSelf: "center", paddingVertical: 4 }}>
            <Text style={{ fontSize: 13, fontFamily: "Inter_500Medium", color: accent }}>{sending ? t("Sending…") : t("Resend code")}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </GlassModal>
  );
}

// ─── Sign in screen ────────────────────────────────────────────────────────────
export default function SignInScreen() {
  const { isDark, colors } = useTheme();
  const { accent } = useAppAccent();
  const { t } = useLanguage();
  const { user, isAuthenticated } = useAuth();
  const params = useGlobalSearchParams<{ next?: string | string[] }>();
  // The page the visitor was sent here from, kept so sign-in returns them to it.
  const returnTarget = normalizeRedirectTarget(params.next);
  const insets = useSafeAreaInsets();
  const { width: SW, height: SH } = useWindowDimensions();
  const panelWidth = SW || 2048;
  const desktopWeb = Platform.OS === "web" && SW >= 1024;
  const webTopInset = desktopWeb ? Math.max(insets.top, 67) : insets.top;
  useEffect(() => {
    // Only a live session may skip sign-in. A cached offline identity is not
    // authentication — bouncing it into the app would bypass the profile-setup
    // gate, which cannot be satisfied without a real session.
    if (!user || !isAuthenticated) return;
    let cancelled = false;
    void AsyncStorage.getItem(PENDING_INVITE_KEY).then(async (pendingCode) => {
      if (cancelled) return;
      if (pendingCode) {
        await AsyncStorage.removeItem(PENDING_INVITE_KEY).catch(() => {});
        if (!cancelled) router.replace({ pathname: "/join/[code]", params: { code: pendingCode } } as any);
      } else {
        router.replace((returnTarget || "/(tabs)/chats") as any);
      }
    }).catch(() => {
      if (!cancelled) router.replace((returnTarget || "/(tabs)/chats") as any);
    });
    return () => { cancelled = true; };
  }, [user, isAuthenticated, returnTarget]);

  const [step, setStep] = useState<"landing" | "email">("landing");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<"google" | "github" | null>(null);
  const [forgotVisible, setForgotVisible] = useState(false);
  const [verifyVisible, setVerifyVisible] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState("");
  const pwdRef = useRef<TextInputInstance>(null);
  const isSubmittingRef = useRef(false);
  const nativeAutoSignInRef = useRef(false);

  async function finishGoogleIdTokenSignIn(idToken: string) {
    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: "google",
      token: idToken,
    });
    if (error) throw error;
    const userId = data.user?.id;
    if (!userId) throw new Error("Google did not return an authenticated user.");
    setOauthLoading(null);
    router.replace(await getGoogleAuthDestination(userId) as any);
  }

  async function handleGoogleOAuthFallback() {
    try {
      const result = await continueWithGoogleOAuth();
      if (result.redirected || !result.user) return;
      router.replace(await getGoogleAuthDestination(result.user.id) as any);
    } catch (error: any) {
      showAlert("Google sign-in failed", error?.message || "Could not complete Google sign-in. Please try again.");
    }
  }

  // A returning Android user should not have to press the Google button again.
  // GoogleSignin restores the previously approved account without showing a
  // browser or account picker. A first-time user still gets the native picker
  // when they press Continue with Google.
  useEffect(() => {
    if (Platform.OS !== "android" || isExpoGo() || user || nativeAutoSignInRef.current) return;
    nativeAutoSignInRef.current = true;
    let cancelled = false;
    setOauthLoading("google");

    void (async () => {
      try {
        const result = await signInSilentlyWithNativeGoogle();
        if (cancelled || result.kind !== "success") return;
        await finishGoogleIdTokenSignIn(result.idToken);
      } catch {
        // Silent sign-in must never interrupt the login screen. A missing
        // native module or unregistered signing certificate is handled by the
        // explicit native button flow.
        // Do not log provider errors here; they may contain credential material.
      } finally {
        if (!cancelled) setOauthLoading(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  // ── Biometric state ──────────────────────────────────────────────────────────
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioStored, setBioStored] = useState(false);
  const [bioLabel, setBioLabel] = useState<"Face ID" | "Touch ID" | "Biometrics">("Biometrics");
  const [bioIcon, setBioIcon] = useState<"scan" | "finger-print">("scan");
  const [bioLoading, setBioLoading] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [hw, enrolled] = await Promise.all([
          LocalAuthentication.hasHardwareAsync(),
          LocalAuthentication.isEnrolledAsync(),
        ]);
        if (!hw || !enrolled) return;
        setBioAvailable(true);
        const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
        if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
          setBioLabel("Face ID"); setBioIcon("scan");
        } else if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
          setBioLabel("Touch ID"); setBioIcon("finger-print");
        }
        const stored = await SecureStore.getItemAsync(BIO_REFRESH_KEY);
        setBioStored(!!stored);
      } catch {}
    })();
  }, []);

  async function storeSessionForBio(refreshToken: string, email: string) {
    if (!bioAvailable) return;
    try {
      await SecureStore.setItemAsync(BIO_REFRESH_KEY, refreshToken);
      await SecureStore.setItemAsync(BIO_EMAIL_KEY, email);
      setBioStored(true);
    } catch {}
  }

  async function handleBioSignIn() {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBioLoading(true);
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: `Sign in to AfuChat`,
        cancelLabel: "Use password",
        disableDeviceFallback: false,
      });
      if (!result.success) { setBioLoading(false); return; }
      const storedToken = await SecureStore.getItemAsync(BIO_REFRESH_KEY);
      if (!storedToken) {
        setBioStored(false); setBioLoading(false);
        return showAlert("Session expired", "Please sign in again.");
      }
      const { data, error } = await supabase.auth.refreshSession({ refresh_token: storedToken });
      if (error || !data.session) {
        await SecureStore.deleteItemAsync(BIO_REFRESH_KEY);
        setBioStored(false); setBioLoading(false);
        return showAlert("Session expired", "Please sign in again to re-enable biometrics.");
      }
      await SecureStore.setItemAsync(BIO_REFRESH_KEY, data.session.refresh_token);
      setBioLoading(false);
      router.replace("/(tabs)/chats");
    } catch {
      setBioLoading(false);
      showAlert("Error", "Biometric authentication failed.");
    } finally {
      isSubmittingRef.current = false;
    }
  }

  // Slide animation
  const landingX = useRef(new Animated.Value(0)).current;
  const formX = useRef(new Animated.Value(panelWidth)).current;
  const stepRef = useRef(step);
  stepRef.current = step;

  // Static web rendering can start with a zero-width viewport. Keep the
  // inactive panel off-screen in the exported HTML, then use the real width.
  useEffect(() => {
    const onLanding = stepRef.current === "landing";
    landingX.setValue(onLanding ? 0 : -panelWidth);
    formX.setValue(onLanding ? panelWidth : 0);
  }, [panelWidth, landingX, formX]);

  function goToEmail() {
    setStep("email");
    Animated.parallel([
      Animated.spring(landingX, { toValue: -panelWidth, useNativeDriver: Platform.OS !== "web", tension: 200, friction: 28 }),
      Animated.spring(formX, { toValue: 0, useNativeDriver: Platform.OS !== "web", tension: 200, friction: 28 }),
    ]).start();
  }

  function goToLanding() {
    setStep("landing");
    Animated.parallel([
      Animated.spring(landingX, { toValue: 0, useNativeDriver: Platform.OS !== "web", tension: 200, friction: 28 }),
      Animated.spring(formX, { toValue: panelWidth, useNativeDriver: Platform.OS !== "web", tension: 200, friction: 28 }),
    ]).start();
  }

  function detectType(raw: string): "email" | "handle" | "phone" {
    const s = raw.trim();
    if (s.includes("@") && /\.\w+$/.test(s.split("@")[1] ?? "")) return "email";
    if (s.startsWith("+") || /^\d{7,15}$/.test(s.replace(/[\s\-()+]/g, ""))) return "phone";
    return "handle";
  }

  async function resolveToEmail(raw: string): Promise<string | null> {
    const res = await fetch(`${SUPABASE_EDGE_URL}/auth-resolve-identifier`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ identifier: raw.trim() }),
    });
    // A refused lookup is not "no such account" — surface why it failed so the
    // user is not told their account is missing when the server is the problem.
    if (!res.ok) throw new Error(await messageFromResponse(res, t("Please try again.")));
    const json = await res.json();
    return json.email ?? null;
  }

  async function handleLogin() {
    if (isSubmittingRef.current) return;
    const raw = identifier.trim();
    if (!raw || !password) return showAlert("Missing fields", "Please enter your email/username and password.");
    isSubmittingRef.current = true;
    setLoading(true);
    if (__DEV__) console.log("[Auth] signInWithPassword →", raw, new Date().toISOString());
    try {
      let resolvedEmail = raw;
      const type = detectType(raw);
      if (type !== "email") {
        let found: string | null = null;
        try {
          found = await resolveToEmail(raw);
        } catch (lookupError) {
          setLoading(false);
          showAlert(t("Error"), messageFromError(lookupError, t("Please try again.")));
          return;
        }
        if (!found) {
          setLoading(false);
          showAlert("Account not found", type === "handle" ? "No account found for that username." : "No account found for that phone number.");
          return;
        }
        resolvedEmail = found;
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email: resolvedEmail, password });
      if (error) {
        setLoading(false);
        const msg = error.message ?? "";
        const msgL = msg.toLowerCase();
        const isRateLimit = error.status === 429 || msgL.includes("rate limit") || msgL.includes("too many requests") || msgL.includes("over_email_send_rate_limit") || msgL.includes("email rate limit exceeded") || msgL.includes("too many sign");
        if (isRateLimit) showAlert("Too many attempts", "You've made too many sign-in attempts.\n\nPlease wait a few minutes before trying again.");
        else showAlert("Sign in failed", msg || "An unexpected error occurred. Please try again.");
        return;
      }
      let postAuthRoute: any = returnTarget || "/(tabs)/chats";
      if (data.user) {
        if (!data.user.email_confirmed_at) {
          // Local scope only: signing in on this device must never revoke the
          // account's other sessions (another phone, or another Afu product).
          // Sessions end only when the user signs out or revokes a device.
          await supabase.auth.signOut({ scope: "local" });
          setLoading(false);
          Keyboard.dismiss();
          setVerifyEmail(resolvedEmail); setVerifyVisible(true); return;
        }
        const { data: prof } = await supabase.from("profiles").select("scheduled_deletion_at, account_deleted, onboarding_completed").eq("id", data.user.id).single();
        // Signing in is unchanged, except that an account which never finished
        // profile setup lands back in onboarding instead of the app home.
        if (prof?.onboarding_completed !== true) {
          postAuthRoute = { pathname: "/onboarding", params: { userId: data.user.id } } as any;
        }
        if (prof?.account_deleted) {
          setLoading(false); await supabase.auth.signOut({ scope: "local" });
          showAlert("Account Deleted", "This account has been permanently deleted."); return;
        }
        if (prof?.scheduled_deletion_at) {
          const days = Math.max(0, Math.ceil((new Date(prof.scheduled_deletion_at).getTime() - Date.now()) / 86400000));
          setLoading(false);
          showAlert("Account Scheduled for Deletion", `Your account will be deleted in ${days} day${days !== 1 ? "s" : ""}. Restore it?`, [
            { text: "Delete Anyway", style: "destructive", onPress: async () => supabase.auth.signOut({ scope: "local" }) },
            { text: "Restore", style: "default", onPress: async () => { await supabase.from("profiles").update({ scheduled_deletion_at: null }).eq("id", data.user!.id); router.replace("/(tabs)/chats"); } },
          ]); return;
        }
      }
      if (data.session) storeSessionForBio(data.session.refresh_token, resolvedEmail);
      setLoading(false);
      router.replace(postAuthRoute);
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function handleGitHub() {
    try {
      setOauthLoading("github");
      if (Platform.OS === "web" && typeof window !== "undefined") {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: "github",
          options: { redirectTo: `${window.location.origin}/` },
        });
        if (error) {
          showAlert("Error", error.message);
          setOauthLoading(null);
        }
        return;
      }

      const redirectUrl = getAuthRedirectUrl("afuchat://(auth)/login");
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "github",
        options: { redirectTo: redirectUrl, skipBrowserRedirect: true },
      });
      if (error) { showAlert("Error", error.message); setOauthLoading(null); return; }
      if (!data?.url) { setOauthLoading(null); return; }
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectUrl, { showInRecents: false });
      if (result.type === "success" && result.url) {
        const url = new URL(result.url);
        const code = url.searchParams.get("code");
        if (code) {
          const { data: sd, error: e } = await supabase.auth.exchangeCodeForSession(code);
          if (e) { showAlert("Error", e.message); }
          else {
            const uid = sd.user?.id;
            if (uid) {
              const { data: prof } = await supabase.from("profiles").select("onboarding_completed").eq("id", uid).maybeSingle();
              if (!prof?.onboarding_completed) { setOauthLoading(null); router.replace({ pathname: "/onboarding", params: { userId: uid } } as any); return; }
            }
            setOauthLoading(null); router.replace("/(tabs)/chats"); return;
          }
        }
        let at = url.hash ? new URLSearchParams(url.hash.substring(1)).get("access_token") : null;
        let rt = url.hash ? new URLSearchParams(url.hash.substring(1)).get("refresh_token") : null;
        if (!at) { at = url.searchParams.get("access_token"); rt = url.searchParams.get("refresh_token"); }
        if (at && rt) {
          const { error: e } = await supabase.auth.setSession({ access_token: at, refresh_token: rt });
          if (e) showAlert("Error", e.message);
          else router.replace("/(tabs)/chats");
        }
      }
      setOauthLoading(null);
    } catch { setOauthLoading(null); showAlert("Error", "Could not complete GitHub sign-in."); }
  }

  async function handleGoogle() {
    try {
      setOauthLoading("google");
      if (Platform.OS !== "android" || isExpoGo()) {
        await handleGoogleOAuthFallback();
        return;
      }

      let nativeResult: Awaited<ReturnType<typeof signInWithNativeGoogleOneTap>>;
      try {
        nativeResult = await signInWithNativeGoogleOneTap();
      } catch (error) {
        if (!isNativeGoogleConfigurationError(error)) throw error;
        await handleGoogleOAuthFallback();
        return;
      }

      if (nativeResult.kind === "cancelled" || nativeResult.kind === "no_saved_credential") return;
      if (nativeResult.kind === "unavailable") {
        await handleGoogleOAuthFallback();
        return;
      }
      await finishGoogleIdTokenSignIn(nativeResult.idToken);
    } catch (error: any) {
      showAlert("Google sign-in failed", error?.message || "Could not complete Google sign-in.");
    } finally {
      setOauthLoading(null);
    }
  }

  const idType = detectType(identifier);
  const idIcon = idType === "email" ? "mail" : idType === "phone" ? "call" : "at";
  const showBioBtn = bioAvailable && bioStored;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, overflow: "hidden", flexDirection: desktopWeb ? "row" : "column" }}>
      <StatusBar style={isDark ? "light" : "dark"} />

      {/* ── Background orbs ── */}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: "none" }]}>
        <SoftOrb cx={SW * 0.85} cy={SH * 0.08} size={280} color={accent} />
        <SoftOrb cx={SW * 0.10} cy={SH * 0.55} size={220} color="#7B5EA7" />
        <SoftOrb cx={SW * 0.55} cy={SH * 0.85} size={180} color={accent} />
      </View>

      {/* ── Desktop brand column ── */}
      <AuthDesktopHero showBrand={false} />

      <View style={sc.pane}>
      <AuthLanguagePicker />
      {/* ── LANDING PANEL ── */}
      <Animated.View style={[sc.panel, { transform: [{ translateX: landingX }], pointerEvents: step === "landing" ? "auto" : "none" } as any]}>
        <ScrollView
          contentContainerStyle={[
            { flexGrow: 1, paddingTop: desktopWeb ? 32 : webTopInset + 40, paddingBottom: Math.max(insets.bottom, desktopWeb ? 34 : 0) + 32 },
            desktopWeb && sc.desktopLandingScroll,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
        >
        <AuthContent style={[
          { flexGrow: 1, paddingHorizontal: 28 },
          desktopWeb && [sc.desktopLandingCard, { backgroundColor: colors.cardSurface, borderColor: colors.border }],
        ]}>

          {/* Logo + wordmark */}
          <View style={{ alignItems: "center", marginBottom: showBioBtn ? 32 : 48 }}>
            <AfuBrandLockup size={desktopWeb ? 28 : 20} />
          </View>

          {/* Biometric quick-sign-in */}
          {showBioBtn && (
            <View style={{ alignItems: "center", marginBottom: 28 }}>
              <TouchableOpacity
                style={[sc.bioCircle, { borderColor: accent + "50", backgroundColor: accent + "12" }]}
                onPress={handleBioSignIn}
                disabled={bioLoading}
                activeOpacity={0.82}
              >
                {bioLoading
                  ? <ActivityIndicator size="large" color={accent} />
                  : <Ionicons name={bioIcon} size={32} color={accent} />
                }
              </TouchableOpacity>
              <Text style={{ marginTop: 10, fontSize: 13, fontFamily: "Inter_600SemiBold", color: accent, letterSpacing: 0.1 }}>
                {bioLoading ? "Verifying…" : `Sign in with ${bioLabel}`}
              </Text>
              <Text style={{ marginTop: 3, fontSize: 11.5, fontFamily: "Inter_400Regular", color: colors.textMuted }}>
                Tap to unlock instantly
              </Text>
            </View>
          )}

          <SessionEndedNotice />

          <Text style={[sc.heading, { color: colors.text }]}>{t("Welcome back")}</Text>
          <Text style={[sc.subheading, { color: colors.textSecondary }]}>{t("Sign in to your AfuChat account")}</Text>

          <View style={{ gap: 12, marginTop: 28 }}>
            <TouchableOpacity style={[sc.glassBtn, { backgroundColor: colors.surface, borderColor: colors.border }, oauthLoading === "google" && { opacity: 0.62 }]} onPress={handleGoogle} disabled={oauthLoading !== null} activeOpacity={0.78}>
              {oauthLoading === "google" ? <ActivityIndicator size="small" color={accent} /> : <GoogleLogo size={20} />}
              <Text style={[sc.glassBtnText, { color: colors.text }]}>{oauthLoading === "google" ? t("Signing in…") : t("Continue with Google")}</Text>
            </TouchableOpacity>

            {/* GitHub */}
            <TouchableOpacity style={[sc.glassBtn, { backgroundColor: colors.surface, borderColor: colors.border }, oauthLoading === "github" && { opacity: 0.62 }]} onPress={handleGitHub} disabled={oauthLoading !== null} activeOpacity={0.78}>
              {oauthLoading === "github" ? <ActivityIndicator size="small" color={accent} /> : <GitHubLogo size={20} color={colors.text} />}
              <Text style={[sc.glassBtnText, { color: colors.text }]}>{oauthLoading === "github" ? t("Signing in…") : t("Continue with GitHub")}</Text>
            </TouchableOpacity>

            {/* Email */}
            <TouchableOpacity style={[sc.glassBtn, { backgroundColor: colors.surface, borderColor: colors.border }]} onPress={goToEmail} activeOpacity={0.78}>
              <Ionicons name="mail" size={20} color={colors.icon} />
              <Text style={[sc.glassBtnText, { color: colors.text }]}>{t("Continue with email")}</Text>
            </TouchableOpacity>
          </View>

          {/* Divider */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginVertical: 24 }}>
            <View style={{ flex: 1, height: 0.5, backgroundColor: colors.separator }} />
            <Text style={{ fontSize: 12, fontFamily: "Inter_500Medium", color: colors.textMuted, letterSpacing: 0.4 }}>{t("or")}</Text>
            <View style={{ flex: 1, height: 0.5, backgroundColor: colors.separator }} />
          </View>

          {/* Create account */}
          <TouchableOpacity
            style={[sc.outlineBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
            onPress={() => router.push("/(auth)/register")}
            activeOpacity={0.78}
          >
            <Text style={[sc.outlineBtnText, { color: accent }]}>{t("Create a new account")}</Text>
          </TouchableOpacity>

          {/* Footer */}
          <View style={{ marginTop: "auto", paddingTop: 28, alignItems: "center", gap: 6 }}>
            <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              <Text style={[sc.footerLink, { color: accent }]} onPress={() => router.push("/terms")}>{t("Terms")}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>·</Text>
              <Text style={[sc.footerLink, { color: accent }]} onPress={() => router.push("/privacy")}>{t("Privacy")}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>·</Text>
              <Text style={[sc.footerLink, { color: accent }]} onPress={() => router.push("/help")}>{t("Help")}</Text>
            </View>
            <Text style={{ fontSize: 10.5, fontFamily: "Inter_400Regular", color: colors.textMuted }}>
              © {new Date().getFullYear()} AfuChat Technologies Limited
            </Text>
          </View>
        </AuthContent>
        </ScrollView>
      </Animated.View>

      {/* ── EMAIL FORM PANEL ── */}
      <Animated.View style={[sc.panel, { transform: [{ translateX: formX }], pointerEvents: step === "email" ? "auto" : "none" } as any]}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <ScrollView
            contentContainerStyle={[
              { flexGrow: 1, paddingTop: desktopWeb ? 32 : webTopInset + 16, paddingBottom: Math.max(insets.bottom, desktopWeb ? 34 : 0) + 40 },
              desktopWeb && sc.desktopFormScroll,
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator
          >
            <AuthContent style={[
              { flexGrow: 1, paddingHorizontal: 28 },
              desktopWeb && [sc.desktopFormCard, { backgroundColor: colors.cardSurface, borderColor: colors.border }],
            ]}>
            {/* Back */}
            <GlassBackButton onPress={goToLanding} style={sc.backBtn} />

            <View style={{ marginTop: 24 }}>
              <SessionEndedNotice />
            </View>

            <View style={{ marginTop: 24, marginBottom: 36 }}>
              <Text style={[sc.heading, { color: colors.text }]}>{t("Sign in")}</Text>
              <Text style={[sc.subheading, { color: colors.textSecondary }]}>{t("Enter your credentials to continue")}</Text>
            </View>

            <View style={{ gap: 14 }}>
              <AuthInput
                icon={idIcon}
                placeholder={t("Email, @username, or phone")}
                value={identifier} onChangeText={setIdentifier}
                keyboardType={idType === "phone" ? "phone-pad" : "email-address"}
                autoComplete="username"
                returnKeyType="next" onSubmitEditing={() => pwdRef.current?.focus()}
                accent={accent}
              />
              <AuthInput
                inputRef={pwdRef}
                icon="lock-closed" placeholder={t("Password")}
                value={password} onChangeText={setPassword}
                secureTextEntry={!showPwd} autoComplete="current-password"
                returnKeyType="go" onSubmitEditing={handleLogin}
                accent={accent}
                rightElement={
                  <TouchableOpacity onPress={() => setShowPwd(p => !p)} style={{ padding: 4 }}>
                    <Ionicons name={showPwd ? "eye-off" : "eye"} size={18} color={colors.iconMuted} />
                  </TouchableOpacity>
                }
              />
            </View>

            <TouchableOpacity onPress={() => setForgotVisible(true)} style={{ alignSelf: "flex-end", paddingVertical: 12, marginBottom: 4 }}>
              <Text style={{ fontSize: 13.5, fontFamily: "Inter_500Medium", color: accent }}>{t("Forgot password?")}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[sc.primaryBtn, loading && { opacity: 0.62 }]}
              onPress={handleLogin}
              disabled={loading}
              activeOpacity={0.85}
            >
              <LinearGradient colors={[accent, Colors.brandDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={sc.primaryGrad}>
                {loading ? <ActivityIndicator color="#fff" size="small" /> : (
                  <Text style={sc.primaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
                    {t("Sign in")}
                  </Text>
                )}
              </LinearGradient>
            </TouchableOpacity>

            <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4, marginTop: 24 }}>
              <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.textSecondary }}>{t("Don't have an account?")}</Text>
              <TouchableOpacity onPress={() => router.push("/(auth)/register")} activeOpacity={0.7}>
                <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: accent }}>{t("Sign up")}</Text>
              </TouchableOpacity>
            </View>
            </AuthContent>
          </ScrollView>
        </KeyboardAvoidingView>
      </Animated.View>
      </View>

      <ForgotPasswordModal visible={forgotVisible} onClose={() => setForgotVisible(false)} isDark={isDark} accent={accent} />
      <EmailVerifyModal
        visible={verifyVisible} email={verifyEmail}
        onClose={() => { Keyboard.dismiss(); setVerifyVisible(false); }}
        onVerified={async () => {
          Keyboard.dismiss();
          setVerifyVisible(false);
          const { data } = await supabase.auth.getUser();
          const uid = data.user?.id;
          if (!uid) { router.replace((returnTarget || "/(tabs)/chats") as any); return; }
          try {
            const destination = await getPostAuthDestination(uid);
            // Profile setup still comes first; otherwise return to the page
            // that sent the visitor to sign-in.
            router.replace(
              (destination === "/(tabs)/chats" && returnTarget ? returnTarget : destination) as any,
            );
          } catch {
            router.replace((returnTarget || "/(tabs)/chats") as any);
          }
        }}
        isDark={isDark} accent={accent}
      />
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const sc = StyleSheet.create({
  pane: { flex: 1, minWidth: 0, position: "relative", overflow: "hidden" },
  panel: { ...StyleSheet.absoluteFill, backgroundColor: "transparent" },
  desktopLandingCard: {
    ...DESKTOP_CARD_SHADOW,
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: "auto",
    maxWidth: 460,
    marginVertical: "auto" as any,
    paddingHorizontal: 40,
    paddingVertical: 34,
    borderRadius: 30,
    borderWidth: StyleSheet.hairlineWidth,
  },
  desktopLandingScroll: { justifyContent: "center", paddingHorizontal: 24 },
  desktopFormScroll: { justifyContent: "center", paddingHorizontal: 24 },
  desktopFormCard: {
    ...DESKTOP_CARD_SHADOW,
    flexGrow: 0,
    width: "100%",
    maxWidth: 460,
    padding: 36,
    borderRadius: 30,
    borderWidth: StyleSheet.hairlineWidth,
  },

  heading: {
    fontSize: 32,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.8,
    lineHeight: 40,
    marginBottom: 8,
  },
  subheading: {
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    lineHeight: 22,
  },

  bioCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 0,
    alignItems: "center",
    justifyContent: "center",
  },

  glassBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    height: 56,
    borderRadius: 999,
    borderWidth: 1,
  },
  glassBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.1,
  },
  outlineBtn: {
    height: 56,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  outlineBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },

  backBtn: {
    marginBottom: 4,
  },
  backBtnInner: {
    width: 42,
    height: 42,
    borderRadius: 999,
    borderWidth: 0,
    alignItems: "center",
    justifyContent: "center",
  },

  primaryBtn: { borderRadius: 999, overflow: "hidden", marginTop: 4 },
  primaryGrad: { height: 58, alignItems: "center", justifyContent: "center" },
  primaryText: {
    color: "#fff",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.1,
    flexShrink: 1,
    minWidth: 0,
    textAlign: "center",
    ...Platform.select({
      web: { whiteSpace: "nowrap" } as any,
    }),
  },

  footerLink: { fontSize: 12.5, fontFamily: "Inter_500Medium" },
});

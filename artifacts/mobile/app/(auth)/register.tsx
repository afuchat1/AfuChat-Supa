import React, { useState, useRef, useEffect } from "react";
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  findNodeHandle,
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

import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { GlassBackButton } from "@/components/ui/GlassBackButton";
import AuthContent from "@/components/ui/AuthContent";
import * as WebBrowser from "expo-web-browser";
import { LinearGradient } from "@/components/ui/SafeGradient";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/hooks/useTheme";
import { useAppAccent } from "@/context/AppAccentContext";
import { useLanguage } from "@/context/LanguageContext";
import { showAlert } from "@/lib/alert";
import { getPostAuthDestination } from "@/lib/postAuthDestination";
import AfuBrandLockup from "@/components/ui/AfuBrandLockup";
import AuthDesktopHero from "@/components/web/AuthDesktopHero";
import AuthLanguagePicker from "@/components/web/AuthLanguagePicker";
import { GitHubLogo, GoogleLogo } from "@/components/ui/OAuthLogos";
import Colors from "@/constants/colors";
import {
  isNativeGoogleConfigurationError,
  signInWithNativeGoogleOneTap,
} from "@/lib/nativeGoogleAuth";
import { getAuthRedirectUrl } from "@/lib/authRedirect";
import {
  continueWithGoogleOAuth,
  getGoogleAuthDestination,
} from "@/lib/googleOAuth";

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
function AuthInput({ icon, placeholder, value, onChangeText, secureTextEntry, keyboardType, inputMode, autoCapitalize, autoComplete, maxLength, testID, rightElement, onSubmitEditing, returnKeyType, inputRef, accent, onFocus, onBlur }: any) {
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
        onFocus={() => { setFocused(true); onFocus?.(); }}
        onBlur={() => { setFocused(false); onBlur?.(); }}
        onSubmitEditing={onSubmitEditing} returnKeyType={returnKeyType ?? "next"}
      />
      {rightElement}
    </View>
  );
}
const inp = StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "center", borderRadius: 999, paddingHorizontal: 18, height: 56, borderWidth: StyleSheet.hairlineWidth },
  icon: { marginRight: 10 },
  text: { flex: 1, minWidth: 0, fontSize: 15, fontFamily: "Inter_400Regular", height: 56, outlineStyle: "none" } as any,
});

// ─── Checkbox ─────────────────────────────────────────────────────────────────
function Checkbox({ checked, onToggle, accent, isDark, children }: { checked: boolean; onToggle: () => void; isDark: boolean; accent: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity style={cb.row} onPress={onToggle} activeOpacity={0.7} hitSlop={8}>
      {/* The ring is painted with two filled layers (not a border) so it stays
          visible on every platform and theme. */}
      <View style={[cb.box, { backgroundColor: checked ? accent : isDark ? "#8F8AEA" : accent }]}>
        <View style={[cb.inner, { backgroundColor: checked ? accent : colors.surface }]} />
        {checked && <Ionicons name="checkmark" size={14} color="#fff" />}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </TouchableOpacity>
  );
}
const cb = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  box: { width: 24, height: 24, borderRadius: 7, alignItems: "center", justifyContent: "center", marginTop: 1, flexShrink: 0, overflow: "hidden" },
  inner: { position: "absolute", top: 2, left: 2, right: 2, bottom: 2, borderRadius: 5 },
});

// ─── Glass modal wrapper ───────────────────────────────────────────────────────
function GlassModal({ visible, onClose, children }: { visible: boolean; onClose: () => void; isDark: boolean; children: React.ReactNode }) {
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
  topBorder: { height: 1 },
});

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
    try {
      const { error } = await supabase.auth.resend({ type: "signup", email });
      if (error) throw error;
    } catch (error: any) {
      showAlert("Could not send code", error?.message || "We couldn't send a verification code. Please try again.");
    } finally {
      setSending(false);
    }
  }

  async function verify() {
    if (code.length !== 6) return showAlert("Enter code", "Please enter the 6-digit code from your email.");
    setLoading(true);
    const { error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: "signup" });
    setLoading(false);
    if (error) showAlert("Invalid code", "The code is incorrect or expired. Try resending.");
    else {
      Keyboard.dismiss();
      onVerified();
    }
  }

  return (
    <GlassModal visible={visible} onClose={onClose} isDark={isDark}>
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
            testID="signup-email-code-input"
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
              {(loading || sending) ? <ActivityIndicator color="#fff" size="small" /> : <Text style={sc.primaryText}>{t("Verify email")}</Text>}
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

// ─── Sign up screen ────────────────────────────────────────────────────────────
export default function SignUpScreen() {
  const { isDark, colors } = useTheme();
  const { accent } = useAppAccent();
  const { t } = useLanguage();
  const { user, isAuthenticated } = useAuth();
  const insets = useSafeAreaInsets();
  const { width: SW, height: SH } = useWindowDimensions();
  const panelWidth = SW || 2048;
  const desktopWeb = Platform.OS === "web" && SW >= 1024;
  const webTopInset = desktopWeb ? Math.max(insets.top, 67) : insets.top;
  // Only redirect already-logged-in users when this screen first mounts.
  // Do NOT react to `user` becoming set during the sign-up flow itself —
  // the sign-up handlers navigate explicitly. Reacting to [user] caused a
  // race: SIGNED_IN fires → setUser() → this effect → router.replace("/(tabs)/chats")
  // which overwrote the intentional router.replace("/onboarding") and sent
  // the new user back to the start of onboarding with a fresh (empty) state.
  useEffect(() => {
    // A cached offline identity is not a signed-in account; only a live
    // session may skip registration and head into the app.
    if (!user || !isAuthenticated) return;
    void getPostAuthDestination(user.id)
      .then((destination) => router.replace(destination as any))
      .catch(() => router.replace("/(tabs)/chats"));
  }, []);

  const [step, setStep] = useState<"landing" | "email">("landing");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [ageOk, setAgeOk] = useState(false);
  const [termsOk, setTermsOk] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<"google" | "github" | null>(null);
  const [verifyVisible, setVerifyVisible] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState("");
  const [signupUserId, setSignupUserId] = useState<string | null>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const pwdRef = useRef<TextInputInstance>(null);
  const formScrollRef = useRef<any>(null);
  const activeInputRef = useRef<TextInputInstance | null>(null);
  const focusScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function scrollFocusedRegisterInputIntoView() {
    if (Platform.OS === "web") return;
    const nativeHandle = activeInputRef.current ? findNodeHandle(activeInputRef.current) : null;
    const scrollView = formScrollRef.current;
    if (nativeHandle == null || !scrollView?.scrollResponderScrollNativeHandleToKeyboard) return;

    const scrollToFocusedInput = (scrollViewTop = 0) => {
      scrollView.scrollResponderScrollNativeHandleToKeyboard(
        nativeHandle,
        Math.max(0, scrollViewTop) + 24,
        true,
      );
    };

    if (typeof scrollView.measureInWindow === "function") {
      scrollView.measureInWindow((_x: number, y: number) => scrollToFocusedInput(y));
    } else {
      scrollToFocusedInput();
    }
  }

  function focusRegisterInput(inputRef: React.RefObject<TextInputInstance | null>) {
    activeInputRef.current = inputRef.current;
    if (focusScrollTimerRef.current) clearTimeout(focusScrollTimerRef.current);
    focusScrollTimerRef.current = Keyboard.isVisible()
      ? setTimeout(scrollFocusedRegisterInputIntoView, 100)
      : null;
  }

  function blurRegisterInput(inputRef: React.RefObject<TextInputInstance | null>) {
    if (activeInputRef.current === inputRef.current) activeInputRef.current = null;
  }

  useEffect(() => {
    const subscription = Keyboard.addListener("keyboardDidShow", () => {
      if (!activeInputRef.current) return;
      if (focusScrollTimerRef.current) clearTimeout(focusScrollTimerRef.current);
      focusScrollTimerRef.current = setTimeout(scrollFocusedRegisterInputIntoView, 90);
    });
    return () => {
      subscription.remove();
      if (focusScrollTimerRef.current) clearTimeout(focusScrollTimerRef.current);
    };
  }, []);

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

  async function handleSignup() {
    const e = email.trim();
    if (!e || !password) return showAlert("Missing fields", "Please enter your email and a password.");
    if (!ageOk) return showAlert("Age required", "You must confirm that you are 13 years of age or older.");
    if (!termsOk) return showAlert("Terms required", "You must agree to the Terms of Service and Privacy Policy.");
    if (password.length < 8) return showAlert("Password too short", "Password must be at least 8 characters.");
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({ email: e, password });
      if (error) {
        const message = error.message || "We couldn't create your account. Please try again.";
        if (/already registered|already exists|user already/i.test(message)) {
          showAlert("Account exists", "An account with this email already exists. Please sign in instead.");
          router.replace("/(auth)/login");
        } else {
          showAlert("Sign up failed", message);
        }
        return;
      }
      if (!data.user) {
        showAlert("Sign up failed", "No account was created. Please try again.");
        return;
      }
      if (data.user.identities && data.user.identities.length === 0) {
        showAlert("Account exists", "An account with this email already exists. Please sign in instead.");
        router.replace("/(auth)/login"); return;
      }
      setSignupUserId(data.user.id);
      if (!data.session) {
        Keyboard.dismiss();
        activeInputRef.current = null;
        setVerifyEmail(e);
        setVerifyVisible(true);
      }
      else router.replace({ pathname: "/onboarding", params: { userId: data.user.id } } as any);
    } catch (error: any) {
      showAlert("Sign up failed", error?.message || "We couldn't create your account. Check your connection and try again.");
    } finally {
      setLoading(false);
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

      const redirectUrl = getAuthRedirectUrl("afuchat://(auth)/register");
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
      if (Platform.OS !== "android") {
        const result = await continueWithGoogleOAuth();
        if (!result.redirected && result.user) {
          router.replace(await getGoogleAuthDestination(result.user.id) as any);
        }
        return;
      }

      let nativeResult: Awaited<ReturnType<typeof signInWithNativeGoogleOneTap>>;
      try {
        nativeResult = await signInWithNativeGoogleOneTap();
      } catch (error) {
        if (!isNativeGoogleConfigurationError(error)) throw error;
        const result = await continueWithGoogleOAuth();
        if (!result.redirected && result.user) {
          router.replace(await getGoogleAuthDestination(result.user.id) as any);
        }
        return;
      }
      if (nativeResult.kind === "cancelled" || nativeResult.kind === "no_saved_credential") return;
      if (nativeResult.kind === "unavailable") {
        const result = await continueWithGoogleOAuth();
        if (!result.redirected && result.user) {
          router.replace(await getGoogleAuthDestination(result.user.id) as any);
        }
        return;
      }

      const { data: authData, error: authError } = await supabase.auth.signInWithIdToken({
        provider: "google",
        token: nativeResult.idToken,
      });
      if (authError) throw authError;

      const uid = authData.user?.id;
      if (!uid) throw new Error("Google sign-up did not create a user session.");
      router.replace(await getGoogleAuthDestination(uid) as any);
    } catch (error: any) {
      showAlert("Google sign-up failed", error?.message || "Could not complete Google sign-up.");
    } finally {
      setOauthLoading(null);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, overflow: "hidden", flexDirection: desktopWeb ? "row" : "column" }}>
      <StatusBar style={isDark ? "light" : "dark"} />

      {/* ── Background orbs ── */}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: "none" }]}>
        <SoftOrb cx={SW * 0.15} cy={SH * 0.10} size={260} color={accent} />
        <SoftOrb cx={SW * 0.88} cy={SH * 0.50} size={220} color={accent} />
        <SoftOrb cx={SW * 0.40} cy={SH * 0.88} size={180} color={accent} />
      </View>

      {/* ── Desktop brand column ── */}
      <AuthDesktopHero showBrand={false} />

      <View style={sc.pane}>
      <AuthLanguagePicker />
      {/* ── LANDING PANEL ── */}
      <Animated.View style={[sc.panel, { transform: [{ translateX: landingX }], pointerEvents: step === "landing" ? "auto" : "none" } as any]}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1 }}
          showsVerticalScrollIndicator
          keyboardShouldPersistTaps="handled"
        >
        <AuthContent style={[
          { flexGrow: 1, paddingHorizontal: 28, paddingTop: desktopWeb ? 32 : webTopInset + 40, paddingBottom: Math.max(insets.bottom, desktopWeb ? 34 : 0) + 32 },
          desktopWeb && [sc.desktopLandingCard, { backgroundColor: colors.cardSurface, borderColor: colors.border }],
        ]}>

          {/* Logo + tagline */}
          <View style={{ alignItems: "center", marginBottom: 48 }}>
            <AfuBrandLockup size={desktopWeb ? 28 : 20} style={{ marginBottom: 14 }} />
            <View style={sc.freeBadge}>
              <Text style={[sc.freeBadgeText, { color: colors.text }]}>{t("Free forever")}</Text>
            </View>
          </View>

          <Text style={[sc.heading, { color: colors.text }]}>{t("Create account")}</Text>
          <Text style={[sc.subheading, { color: colors.textSecondary }]}>{t("Join millions of people on AfuChat")}</Text>

          <View style={{ gap: 12, marginTop: 28 }}>
            <TouchableOpacity style={[sc.glassBtn, { backgroundColor: colors.surface, borderColor: colors.border }, oauthLoading === "google" && { opacity: 0.62 }]} onPress={handleGoogle} disabled={oauthLoading !== null} activeOpacity={0.78}>
              {oauthLoading === "google" ? <ActivityIndicator size="small" color={accent} /> : <GoogleLogo size={20} />}
              <Text style={[sc.glassBtnText, { color: colors.text }]}>{oauthLoading === "google" ? t("Signing up…") : t("Continue with Google")}</Text>
            </TouchableOpacity>

            {/* GitHub */}
            <TouchableOpacity style={[sc.glassBtn, { backgroundColor: colors.surface, borderColor: colors.border }, oauthLoading === "github" && { opacity: 0.62 }]} onPress={handleGitHub} disabled={oauthLoading !== null} activeOpacity={0.78}>
              {oauthLoading === "github" ? <ActivityIndicator size="small" color={accent} /> : <GitHubLogo size={20} color={colors.text} />}
              <Text style={[sc.glassBtnText, { color: colors.text }]}>{oauthLoading === "github" ? t("Signing up…") : t("Continue with GitHub")}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[sc.glassBtn, { backgroundColor: colors.surface, borderColor: colors.border }]} onPress={goToEmail} activeOpacity={0.78}>
              <Ionicons name="mail" size={20} color={colors.icon} />
              <Text style={[sc.glassBtnText, { color: colors.text }]}>{t("Continue with email")}</Text>
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginVertical: 24 }}>
            <View style={{ flex: 1, height: 0.5, backgroundColor: colors.separator }} />
            <Text style={{ fontSize: 12, fontFamily: "Inter_500Medium", color: colors.textMuted, letterSpacing: 0.4 }}>or</Text>
            <View style={{ flex: 1, height: 0.5, backgroundColor: colors.separator }} />
          </View>

          <TouchableOpacity
            style={[sc.outlineBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
            onPress={() => router.replace("/(auth)/login")}
            activeOpacity={0.78}
          >
            <Text style={[sc.outlineBtnText, { color: accent }]}>{t("Already have an account")}</Text>
          </TouchableOpacity>

          <View style={{ marginTop: "auto", paddingTop: 32, alignItems: "center", gap: 6 }}>
            <Text style={{ fontSize: 11, fontFamily: "Inter_400Regular", color: colors.textMuted, textAlign: "center", lineHeight: 17, paddingHorizontal: 8 }}>
              {t("By continuing, you agree to our")}{" "}
              <Text style={{ color: accent }} onPress={() => router.push("/terms")}>{t("Terms")}</Text>
              {" "}{t("and")}{" "}
              <Text style={{ color: accent }} onPress={() => router.push("/privacy")}>{t("Privacy Policy")}</Text>
            </Text>
            <Text style={{ fontSize: 10.5, fontFamily: "Inter_400Regular", color: colors.textMuted }}>
              {`© ${new Date().getFullYear()} AfuChat Technologies Limited`}
            </Text>
          </View>
      </AuthContent>
        </ScrollView>
      </Animated.View>

      {/* ── EMAIL FORM PANEL ── */}
      <Animated.View style={[sc.panel, { transform: [{ translateX: formX }], pointerEvents: step === "email" ? "auto" : "none" } as any]}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={0}
        >
          <ScrollView
            ref={formScrollRef}
            style={{ flex: 1 }}
            contentContainerStyle={[
              { flexGrow: 1, paddingTop: desktopWeb ? 32 : webTopInset + 16, paddingBottom: Math.max(insets.bottom, desktopWeb ? 34 : 0) + 40 },
              desktopWeb && sc.desktopFormScroll,
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
            showsVerticalScrollIndicator
          >
            <AuthContent style={[
              { flexGrow: 1, paddingHorizontal: 28 },
              desktopWeb && [sc.desktopFormCard, { backgroundColor: colors.cardSurface, borderColor: colors.border }],
            ]}>
            <GlassBackButton onPress={goToLanding} style={sc.backBtn} />

            <View style={{ marginTop: 24, marginBottom: 32 }}>
              <Text style={[sc.heading, { color: colors.text }]}>{t("Create account")}</Text>
              <Text style={[sc.subheading, { color: colors.textSecondary }]}>{t("Enter your details to get started")}</Text>
            </View>

            <View style={{ gap: 14 }}>
              <AuthInput
                icon="mail" placeholder={t("Email address")}
                inputRef={emailRef}
                value={email} onChangeText={setEmail}
                keyboardType="email-address" autoComplete="email"
                testID="signup-email-input"
                returnKeyType="next"
                onSubmitEditing={() => pwdRef.current?.focus()}
                onFocus={() => focusRegisterInput(emailRef)}
                onBlur={() => blurRegisterInput(emailRef)}
                accent={accent}
              />
              <AuthInput
                inputRef={pwdRef}
                icon="lock-closed" placeholder={t("Password (min. 8 characters)")}
                value={password} onChangeText={setPassword}
                secureTextEntry={!showPwd} autoComplete="new-password"
                testID="signup-password-input"
                returnKeyType="go" onSubmitEditing={handleSignup}
                onFocus={() => focusRegisterInput(pwdRef)}
                onBlur={() => blurRegisterInput(pwdRef)}
                accent={accent}
                rightElement={
                  <TouchableOpacity onPress={() => setShowPwd(p => !p)} style={{ padding: 4 }}>
                    <Ionicons name={showPwd ? "eye-off" : "eye"} size={18} color={colors.iconMuted} />
                  </TouchableOpacity>
                }
              />
            </View>

            <View style={{ gap: 14, marginTop: 20, marginBottom: 24 }}>
              <Checkbox checked={ageOk} onToggle={() => setAgeOk(p => !p)} isDark={isDark} accent={accent}>
                <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.textSecondary, lineHeight: 19, flex: 1, minWidth: 0, textAlign: "left" }}>
                  {`${t("I confirm I am")} `}
                  <Text style={{ fontFamily: "Inter_600SemiBold", color: colors.text }}>{t("13 years of age or older")}</Text>
                </Text>
              </Checkbox>
              <Checkbox checked={termsOk} onToggle={() => setTermsOk(p => !p)} isDark={isDark} accent={accent}>
                <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.textSecondary, lineHeight: 19, flex: 1, minWidth: 0, textAlign: "left" }}>
                  {`${t("I agree to the")} `}
                  <Text style={{ color: accent, fontFamily: "Inter_500Medium" }} onPress={() => router.push("/terms")}>{t("Terms of Service")}</Text>
                  {` ${t("and")} `}
                  <Text style={{ color: accent, fontFamily: "Inter_500Medium" }} onPress={() => router.push("/privacy")}>{t("Privacy Policy")}</Text>
                </Text>
              </Checkbox>
            </View>

            <TouchableOpacity
              style={[sc.primaryBtn, loading && { opacity: 0.62 }]}
              onPress={handleSignup}
              disabled={loading}
              activeOpacity={0.85}
            >
              <LinearGradient colors={[accent, accent]} style={sc.primaryGrad}>
                {loading
                  ? <ActivityIndicator color="#fff" size="small" />
                  : <Text style={sc.primaryText}>{t("Create account")}</Text>
                }
              </LinearGradient>
            </TouchableOpacity>

            <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4, marginTop: 24 }}>
              <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.textSecondary }}>{t("Already have an account?")}</Text>
              <TouchableOpacity onPress={() => router.replace("/(auth)/login")} activeOpacity={0.7}>
                <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: accent }}>{t("Sign in")}</Text>
              </TouchableOpacity>
            </View>
            </AuthContent>
          </ScrollView>
        </KeyboardAvoidingView>
      </Animated.View>
      </View>

      <EmailVerifyModal
        visible={verifyVisible} email={verifyEmail}
        onClose={() => { Keyboard.dismiss(); setVerifyVisible(false); }}
        onVerified={() => {
          Keyboard.dismiss();
          setVerifyVisible(false);
          if (signupUserId) router.replace({ pathname: "/onboarding", params: { userId: signupUserId } } as any);
          else router.replace("/(tabs)/chats");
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

  freeBadge: {
    backgroundColor: "rgba(175,82,222,0.20)",
    borderWidth: 1,
    borderColor: "rgba(175,82,222,0.35)",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  freeBadgeText: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.2,
  },

  heading: {
    width: "100%",
    minWidth: 0,
    flexShrink: 1,
    fontSize: 32,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.8,
    lineHeight: 40,
    marginBottom: 8,
  },
  subheading: {
    width: "100%",
    minWidth: 0,
    flexShrink: 1,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    lineHeight: 22,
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

  backBtn: { marginBottom: 4 },
  backBtnInner: {
    width: 42,
    height: 42,
    borderRadius: 999,
    backgroundColor: "transparent",
    borderWidth: 0,
    alignItems: "center",
    justifyContent: "center",
  },

  primaryBtn: { borderRadius: 999, overflow: "hidden", marginTop: 4 },
  primaryGrad: { height: 58, alignItems: "center", justifyContent: "center" },
  primaryText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold", letterSpacing: -0.1, flexShrink: 1, textAlign: "center", paddingHorizontal: 12 },
});

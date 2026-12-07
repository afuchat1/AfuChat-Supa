import React from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { KeyboardAvoidingViewCompat as KeyboardAvoidingView } from "@/components/KeyboardAvoidingViewCompat";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { LinearGradient } from "@/components/ui/SafeGradient";
import AuthContent from "@/components/ui/AuthContent";
import AfuLogo from "@/components/ui/AfuLogo";
import { GitHubLogo, GoogleLogo } from "@/components/ui/OAuthLogos";
import Colors from "@/constants/colors";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "@/context/LanguageContext";

function webTestID(name: string): any {
  return Platform.OS === "web" ? { testID: name } : {};
}

type SignInLayoutProps = {
  identifierField: React.ReactNode;
  passwordField: React.ReactNode;
  loading: boolean;
  oauthLoading: "google" | "github" | null;
  showBioBtn: boolean;
  bioLoading: boolean;
  bioLabel: "Face ID" | "Touch ID" | "Biometrics";
  bioIcon: "scan" | "finger-print";
  onLogin: () => void;
  onGoogle: () => void;
  onGitHub: () => void;
  onBiometric: () => void;
  onForgotPassword: () => void;
};

export default function SignInLayout({
  identifierField,
  passwordField,
  loading,
  oauthLoading,
  showBioBtn,
  bioLoading,
  bioLabel,
  bioIcon,
  onLogin,
  onGoogle,
  onGitHub,
  onBiometric,
  onForgotPassword,
}: SignInLayoutProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { colors, isDark, accent } = useTheme();
  const { t } = useLanguage();
  const isWide = width >= 768;
  const surface = isDark ? colors.cardSurface : "#FFFFFF";

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <KeyboardAvoidingView
        style={styles.keyboardLayer}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          {...webTestID("afu-signin-scroll")}
          contentContainerStyle={[
            styles.pageScroll,
            {
              paddingTop: Math.max(insets.top, 12) + (isWide ? 24 : 12),
              paddingBottom: insets.bottom + 24,
              paddingHorizontal: isWide ? 32 : 16,
              justifyContent: isWide ? "center" : "flex-start",
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View
            {...webTestID("afu-signin-card")}
            style={[
              styles.card,
              {
                flexDirection: isWide ? "row" : "column",
                maxWidth: isWide ? 1120 : 560,
                minHeight: isWide ? 590 : undefined,
                backgroundColor: surface,
                borderColor: isDark ? "#34373D" : "#E2E8F0",
              },
            ]}
          >
            <View
              {...webTestID("afu-signin-brand-panel")}
              style={[
                styles.brandPanel,
                {
                  flex: isWide ? 0.92 : undefined,
                  minHeight: isWide ? 590 : 184,
                  paddingHorizontal: isWide ? 40 : 24,
                  paddingVertical: isWide ? 36 : 18,
                },
              ]}
            >
              <LinearGradient
                colors={[Colors.brand, Colors.brandDark]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[StyleSheet.absoluteFill, styles.brandGradient]}
              />
              <View style={styles.brandTop}>
                <View style={styles.logoTile}>
                  <AfuLogo size={38} visualScale={1.12} forceTheme="dark" />
                </View>
                <Text style={styles.wordmark}>AfuChat</Text>
              </View>

              <View
                {...webTestID("afu-signin-brand-copy")}
                style={[styles.brandCopy, !isWide && { marginVertical: 16, gap: 10 }]}
              >
                <Text style={styles.brandEyebrow}>{t("YOUR PEOPLE. ONE PLACE.")}</Text>
                <Text
                  {...webTestID("afu-signin-brand-headline")}
                  style={[styles.brandHeadline, { fontSize: isWide ? 36 : 23, lineHeight: isWide ? 43 : 28 }]}
                >
                  {t("Your people,")}{"\n"}{t("your conversations.")}
                </Text>
                <Text style={[styles.brandBody, { maxWidth: isWide ? 330 : 390 }]}>
                  {t("Chat, share stories, and keep up with the moments that matter.")}
                </Text>
              </View>

              <View
                {...webTestID("afu-signin-footnote")}
                style={[styles.brandFootnote, !isWide && { display: "none" }]}
              >
                <Ionicons name="chatbubble-ellipses-outline" size={16} color="#EAF4FF" />
                <Text style={styles.brandFootnoteText}>{t("Good to have you back.")}</Text>
              </View>
            </View>

            <View
              {...webTestID("afu-signin-form-panel")}
              style={[
                styles.formPanel,
                {
                  flex: 1,
                  paddingHorizontal: isWide ? 52 : 24,
                  paddingVertical: isWide ? 44 : 28,
                  backgroundColor: surface,
                },
              ]}
            >
              <AuthContent style={styles.formContent}>
                <View style={[styles.formHeader, !isWide && { marginBottom: 20 }]}>
                  <View style={[styles.formIcon, { backgroundColor: `${accent}15` }]}>
                    <Ionicons name="chatbubbles-outline" size={20} color={accent} />
                  </View>
                  <Text style={[styles.heading, { color: colors.text }]}>{t("Welcome back")}</Text>
                  <Text style={[styles.subheading, { color: colors.textSecondary }]}>
                    {t("Sign in to pick up where you left off.")}
                  </Text>
                </View>

                {showBioBtn && (
                  <TouchableOpacity
                    style={[styles.biometricButton, { borderColor: `${accent}35`, backgroundColor: `${accent}0C` }]}
                    onPress={onBiometric}
                    disabled={bioLoading}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={t(`Sign in with ${bioLabel}`)}
                  >
                    <View style={[styles.biometricIcon, { backgroundColor: `${accent}18` }]}>
                      {bioLoading ? (
                        <ActivityIndicator size="small" color={accent} />
                      ) : (
                        <Ionicons name={bioIcon} size={19} color={accent} />
                      )}
                    </View>
                    <View style={styles.biometricCopy}>
                      <Text style={[styles.biometricTitle, { color: colors.text }]}>
                        {bioLoading ? t("Verifying…") : t(`Sign in with ${bioLabel}`)}
                      </Text>
                      <Text style={[styles.biometricSubtitle, { color: colors.textMuted }]}>
                        {t("Use your saved secure sign-in")}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.iconMuted} />
                  </TouchableOpacity>
                )}

                <View style={styles.fields}>
                  <View style={styles.fieldGroup}>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
                      {t("Email, username, or phone")}
                    </Text>
                    {identifierField}
                  </View>
                  <View style={styles.fieldGroup}>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t("Password")}</Text>
                    {passwordField}
                  </View>
                </View>

                <TouchableOpacity
                  onPress={onForgotPassword}
                  style={styles.forgotLink}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Text style={[styles.forgotText, { color: accent }]}>{t("Forgot password?")}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.primaryButton, loading && styles.disabledButton]}
                  onPress={onLogin}
                  disabled={loading}
                  activeOpacity={0.86}
                  accessibilityRole="button"
                >
                  <LinearGradient
                    colors={[accent, Colors.brandDark]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.primaryGradient}
                  >
                    {loading ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Text style={styles.primaryText}>{t("Sign in")}</Text>
                    )}
                  </LinearGradient>
                </TouchableOpacity>

                <View style={[styles.divider, !isWide && { marginVertical: 16 }]}>
                  <View style={[styles.dividerLine, { backgroundColor: isDark ? "#3A3D42" : "#E6EAF0" }]} />
                  <Text style={[styles.dividerText, { color: colors.textMuted }]}>{t("or continue with")}</Text>
                  <View style={[styles.dividerLine, { backgroundColor: isDark ? "#3A3D42" : "#E6EAF0" }]} />
                </View>

                <View style={styles.socialRow}>
                  <TouchableOpacity
                    style={[styles.socialButton, { borderColor: isDark ? "#3A3D42" : "#E2E8F0", backgroundColor: surface }, oauthLoading === "google" && styles.disabledButton]}
                    onPress={onGoogle}
                    disabled={oauthLoading !== null}
                    activeOpacity={0.78}
                    accessibilityRole="button"
                    accessibilityLabel={t("Continue with Google")}
                  >
                    {oauthLoading === "google" ? <ActivityIndicator size="small" color={accent} /> : <GoogleLogo size={19} />}
                    <Text style={[styles.socialText, { color: colors.text }]} numberOfLines={1}>{t("Google")}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.socialButton, { borderColor: isDark ? "#3A3D42" : "#E2E8F0", backgroundColor: surface }, oauthLoading === "github" && styles.disabledButton]}
                    onPress={onGitHub}
                    disabled={oauthLoading !== null}
                    activeOpacity={0.78}
                    accessibilityRole="button"
                    accessibilityLabel={t("Continue with GitHub")}
                  >
                    {oauthLoading === "github" ? <ActivityIndicator size="small" color={accent} /> : <GitHubLogo size={19} color={colors.text} />}
                    <Text style={[styles.socialText, { color: colors.text }]} numberOfLines={1}>{t("GitHub")}</Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.signupRow, !isWide && { marginTop: 16 }]}>
                  <Text style={[styles.signupPrompt, { color: colors.textSecondary }]}>{t("Don't have an account?")}</Text>
                  <TouchableOpacity
                    onPress={() => router.push("/(auth)/register")}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.signupLink, { color: accent }]}>{t("Sign up")}</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.legalRow}>
                  <TouchableOpacity onPress={() => router.push("/terms")} accessibilityRole="link">
                    <Text style={[styles.legalLink, { color: colors.textMuted }]}>{t("Terms")}</Text>
                  </TouchableOpacity>
                  <Text style={[styles.legalDot, { color: colors.textMuted }]}>·</Text>
                  <TouchableOpacity onPress={() => router.push("/privacy")} accessibilityRole="link">
                    <Text style={[styles.legalLink, { color: colors.textMuted }]}>{t("Privacy")}</Text>
                  </TouchableOpacity>
                  <Text style={[styles.legalDot, { color: colors.textMuted }]}>·</Text>
                  <TouchableOpacity onPress={() => router.push("/help")} accessibilityRole="link">
                    <Text style={[styles.legalLink, { color: colors.textMuted }]}>{t("Help")}</Text>
                  </TouchableOpacity>
                </View>
              </AuthContent>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: "hidden" },
  keyboardLayer: { flex: 1 },
  pageScroll: { flexGrow: 1, alignItems: "center" },
  card: {
    width: "100%",
    borderRadius: 28,
    overflow: "hidden",
    borderWidth: 1,
    shadowColor: "#101827",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.11,
    shadowRadius: 30,
    elevation: 7,
  },
  brandPanel: { position: "relative", justifyContent: "space-between", overflow: "hidden" },
  brandGradient: { borderRadius: 0 },
  brandTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  logoTile: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
  },
  wordmark: { color: "#FFFFFF", fontSize: 21, fontFamily: "Inter_700Bold", letterSpacing: -0.4 },
  brandCopy: { gap: 12, marginVertical: 24 },
  brandEyebrow: { color: "#DDEEFF", fontSize: 10.5, fontFamily: "Inter_700Bold", letterSpacing: 1.6 },
  brandHeadline: { color: "#FFFFFF", fontFamily: "Inter_700Bold", letterSpacing: -1, maxWidth: 380 },
  brandBody: { color: "#E7F2FF", fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 21 },
  brandFootnote: { flexDirection: "row", alignItems: "center", gap: 8 },
  brandFootnoteText: { color: "#EAF4FF", fontSize: 12, fontFamily: "Inter_500Medium" },
  formPanel: { justifyContent: "center" },
  formContent: { flexGrow: 1, justifyContent: "center", paddingVertical: 2 },
  formHeader: { marginBottom: 24 },
  formIcon: { width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center", marginBottom: 15 },
  heading: { fontSize: 29, lineHeight: 35, fontFamily: "Inter_700Bold", letterSpacing: -0.7, marginBottom: 6 },
  subheading: { fontSize: 14, lineHeight: 21, fontFamily: "Inter_400Regular" },
  biometricButton: { minHeight: 62, borderRadius: 15, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 11, marginBottom: 18 },
  biometricIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  biometricCopy: { flex: 1, gap: 2 },
  biometricTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  biometricSubtitle: { fontSize: 11.5, fontFamily: "Inter_400Regular" },
  fields: { gap: 15 },
  fieldGroup: { gap: 7 },
  fieldLabel: { fontSize: 12.5, fontFamily: "Inter_600SemiBold" },
  forgotLink: { alignSelf: "flex-end", paddingVertical: 10, marginBottom: 2 },
  forgotText: { fontSize: 12.5, fontFamily: "Inter_600SemiBold" },
  primaryButton: { borderRadius: 14, overflow: "hidden", marginTop: 4 },
  primaryGradient: { height: 54, alignItems: "center", justifyContent: "center" },
  primaryText: { color: "#FFFFFF", fontSize: 15, fontFamily: "Inter_700Bold", letterSpacing: 0.1 },
  disabledButton: { opacity: 0.62 },
  divider: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 20 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth },
  dividerText: { fontSize: 11.5, fontFamily: "Inter_500Medium" },
  socialRow: { flexDirection: "row", gap: 11 },
  socialButton: { flex: 1, minWidth: 0, height: 50, borderWidth: 1, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, paddingHorizontal: 10 },
  socialText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  signupRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", flexWrap: "wrap", gap: 5, marginTop: 22 },
  signupPrompt: { fontSize: 13, fontFamily: "Inter_400Regular" },
  signupLink: { fontSize: 13, fontFamily: "Inter_700Bold" },
  legalRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 9, marginTop: 20 },
  legalLink: { fontSize: 11, fontFamily: "Inter_500Medium" },
  legalDot: { fontSize: 11 },
});

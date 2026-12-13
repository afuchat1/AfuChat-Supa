import React, { useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import {
  KeyboardAwareScrollView,
  KeyboardStickyView,
} from "@/components/KeyboardControllerCompat";
import { TextInput } from "@/components/ui/AfuTextInput";
import Image from "@/components/ui/OptimizedImage";
import { router, useLocalSearchParams } from "expo-router";
import { useDeviceAdaptation } from "@/hooks/useDeviceAdaptation";
import { Ionicons } from "@expo/vector-icons";
import { GlassBackButton } from "@/components/ui/GlassBackButton";
import ThemeToggleButton from "@/components/ui/ThemeToggleButton";
import LanguageDropdown from "@/components/onboarding/LanguageDropdown";
import { DEFAULT_UI_LANGUAGE, UI_LANGUAGE_OPTIONS } from "@/lib/languageOptions";
import { useLanguage } from "@/context/LanguageContext";
import { localizedCountryName } from "@/lib/countryNames";
import { formatDate } from "@/lib/i18n";
import * as Haptics from "@/lib/haptics";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { supabase } from "@/lib/supabase";
import { uploadAvatar as uploadAvatarMedia } from "@/lib/mediaUpload";
import { useAuth } from "@/context/AuthContext";
import { setOnboardingCompleted } from "@/lib/onboardingState";
import { useTheme } from "@/hooks/useTheme";
import { showAlert } from "@/lib/alert";
import { getGoogleProfileDetails } from "@/lib/googleOAuth";
import type { Country } from "@/constants/countries";
const getCountries = () => (require("@/constants/countries").COUNTRIES as Country[]);
import {
  parsePhoneNumberFromString,
  AsYouType,
  type CountryCode,
} from "libphonenumber-js";
import { Avatar } from "@/components/ui/Avatar";
import UserName from "@/components/ui/UserName";
import { ensureAfuAiChat } from "@/lib/afuAiBot";
import { checkUsernameAvailability, usernamePurchasePrompt } from "@/lib/usernameAvailability";
import AfuBrandLockup from "@/components/ui/AfuBrandLockup";
import CountryFlag from "@/components/ui/CountryFlag";
import { DESKTOP_CARD_SHADOW } from "@/constants/desktopCardShadow";
import OnboardingBackdrop from "@/components/onboarding/OnboardingBackdrop";

// ─── Constants ────────────────────────────────────────────────────────────────
const TOTAL_STEPS  = 5;
const NEXT_BUTTON_HEIGHT = 52;
const BOTTOM_BAR_TOP_PADDING = 12;
const KEYBOARD_BOTTOM_PADDING = 12;
const KEYBOARD_INPUT_GAP = 16;
const KEYBOARD_ACTION_CLEARANCE =
  NEXT_BUTTON_HEIGHT + BOTTOM_BAR_TOP_PADDING + KEYBOARD_BOTTOM_PADDING + KEYBOARD_INPUT_GAP;

const INTERESTS = [
  { id: "technology", label: "Technology",   icon: "laptop"         },
  { id: "music",      label: "Music",         icon: "musical-notes"  },
  { id: "sports",     label: "Sports",         icon: "football"       },
  { id: "fashion",    label: "Fashion",        icon: "shirt"          },
  { id: "food",       label: "Food & Cooking", icon: "restaurant"     },
  { id: "travel",     label: "Travel",         icon: "airplane"       },
  { id: "art",        label: "Art & Design",   icon: "color-palette"  },
  { id: "gaming",     label: "Gaming",         icon: "game-controller"},
  { id: "fitness",    label: "Fitness",        icon: "barbell"        },
  { id: "photography",label: "Photography",    icon: "camera"         },
  { id: "business",   label: "Business",       icon: "briefcase"      },
  { id: "education",  label: "Education",      icon: "school"         },
  { id: "movies",     label: "Movies & TV",    icon: "film"           },
  { id: "reading",    label: "Reading",        icon: "book"           },
  { id: "nature",     label: "Nature",         icon: "leaf"           },
  { id: "politics",   label: "Politics",       icon: "megaphone"      },
  { id: "science",    label: "Science",        icon: "flask"          },
  { id: "crypto",     label: "Crypto & Web3",  icon: "logo-bitcoin"           },
];

const MONTHS = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];

function getDaysInMonth(month: number, year: number) {
  if (!month || !year) return 31;
  return new Date(year, month, 0).getDate();
}

// ─── Main screen ───────────────────────────────────────────────────────────────
export default function OnboardingScreen() {
  const { colors } = useTheme();
  const { t, preferredLang, setPreferredLang } = useLanguage();
  const { user, profile, refreshProfile } = useAuth();
  const { safeAreaInsets: insets } = useDeviceAdaptation();
  const { width } = useWindowDimensions();
  const desktopWeb = Platform.OS === "web" && width >= 1024;
  const webTopInset = desktopWeb ? Math.max(insets.top, 67) : insets.top;
  const params = useLocalSearchParams<{ userId?: string }>();

  // ── Form state (identical to original) ──────────────────────────────────────
  const [step, setStep] = useState(1);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const draftRef = useRef<Record<string, any> | null>(null);
  const draftCompletedRef = useRef(false);
  // Accounts already handed back to the app from this screen in this session.
  const selfHealAttemptedRef = useRef<Set<string>>(new Set());
  const handleInputRef = useRef<any>(null);
  const scrollRef = useRef<any>(null);
  const displayNameInputRef = useRef<any>(null);
  const displayNameEditedRef = useRef(false);
  const phoneInputRef = useRef<any>(null);
  const activeInputRef = useRef<any>(null);
  const [loading, setLoading] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [handle, setHandle] = useState("");
  const [handleStatus, setHandleStatus] = useState<"idle"|"checking"|"available"|"owned"|"listed"|"taken"|"invalid_format"|"error">("idle");
  const [listedHandle, setListedHandle] = useState<{ username: string; price: number; listing_id: string } | null>(null);
  const handleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [phoneAvailStatus, setPhoneAvailStatus] = useState<"idle"|"checking"|"available"|"taken"|"error">("idle");
  const phoneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [takenHandleProfile, setTakenHandleProfile] = useState<{ display_name: string; avatar_url: string | null; handle: string } | null>(null);
  const [takenPhoneProfile, setTakenPhoneProfile] = useState<{ id: string; display_name: string; avatar_url: string | null; handle: string } | null>(null);

  const [selectedCountry, setSelectedCountry] = useState<Country | null>(null);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [countrySearch, setCountrySearch] = useState("");

  const [dobDay, setDobDay]     = useState(0);
  const [dobMonth, setDobMonth] = useState(0);
  const [dobYear, setDobYear]   = useState(0);
  const [showDobPicker, setShowDobPicker] = useState<"day"|"month"|"year"|null>(null);
  const [gender, setGender] = useState<"male"|"female"|"">("");

  const [selectedInterests, setSelectedInterests] = useState<Set<string>>(new Set());
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const userId = params.userId || user?.id;
  const activeDraftKey = userId ? `afuchat:onboarding:draft:${userId}` : null;
  const currentProfile = profile?.id === userId ? profile : null;
  const googleProfile = getGoogleProfileDetails(user?.id === userId ? user : null);
  const currentAvatarUrl = avatarUri || currentProfile?.avatar_url || googleProfile.avatarUrl;

  useEffect(() => {
    if (!userId || hydratedUserId !== userId || displayNameEditedRef.current) return;
    const suggestedName = currentProfile?.display_name?.trim() || googleProfile.displayName;
    if (!suggestedName) return;
    setDisplayName((current) => current.trim() ? current : suggestedName);
  }, [userId, hydratedUserId, currentProfile?.display_name, googleProfile.displayName]);

  function focusInput(field: string, inputRef: React.RefObject<any>) {
    setFocusedField(field);
    activeInputRef.current = inputRef.current;
  }

  function blurInput(field: string, inputRef: React.RefObject<any>) {
    if (activeInputRef.current !== inputRef.current) return;
    activeInputRef.current = null;
    setFocusedField((current) => current === field ? null : current);
  }

  // Restore this account's saved progress before enabling autosave or country detection.
  useEffect(() => {
    let active = true;
    if (!userId || !activeDraftKey) {
      setHydratedUserId(null);
      return () => { active = false; };
    }
    setHydratedUserId(null);
    AsyncStorage.getItem(activeDraftKey)
      .then(async (raw) => {
        if (!active || !raw) return;
        const draft = JSON.parse(raw);
        if (!draft || draft.version !== 1) return;
        setStep(Math.max(1, Math.min(TOTAL_STEPS, Number(draft.step) || 1)));
        setDisplayName(typeof draft.displayName === "string" ? draft.displayName : "");
        setHandle(typeof draft.handle === "string" ? draft.handle : "");
        setSelectedCountry(draft.selectedCountry && typeof draft.selectedCountry === "object" ? draft.selectedCountry : null);
        setPhoneNumber(typeof draft.phoneNumber === "string" ? draft.phoneNumber : "");
        setDobDay(Number(draft.dobDay) || 0);
        setDobMonth(Number(draft.dobMonth) || 0);
        setDobYear(Number(draft.dobYear) || 0);
        setGender(draft.gender === "male" || draft.gender === "female" ? draft.gender : "");
        setSelectedInterests(new Set(Array.isArray(draft.selectedInterests) ? draft.selectedInterests.filter((v: unknown) => typeof v === "string") : []));
        if (typeof draft.avatarUri === "string" && draft.avatarUri) {
          const info = await FileSystem.getInfoAsync(draft.avatarUri).catch(() => ({ exists: false }));
          if (active && info.exists) setAvatarUri(draft.avatarUri);
        }
      })
      .catch((error) => console.warn("[Onboarding] Could not restore saved draft:", error))
      .finally(() => { if (active) setHydratedUserId(userId); });
    return () => { active = false; };
  }, [userId, activeDraftKey]);

  // A finished account must never be held in setup. If the profile already
  // says setup is done (completed on another device, or the app closed before
  // the last navigation), remember it locally and hand the user back to the
  // app. One attempt per account per session so a stale cache can never bounce
  // the user between setup and chats.
  const profileOnboardingDone =
    currentProfile?.onboarding_completed === true;
  useEffect(() => {
    if (!userId || !profileOnboardingDone || draftCompletedRef.current) return;
    setOnboardingCompleted(userId, true);
    if (selfHealAttemptedRef.current.has(userId)) return;
    selfHealAttemptedRef.current.add(userId);
    router.replace("/(tabs)/chats");
  }, [userId, profileOnboardingDone]);

  const draftSnapshot = {
    version: 1, step, displayName, handle, selectedCountry, phoneNumber,
    dobDay, dobMonth, dobYear, gender,
    selectedInterests: Array.from(selectedInterests), avatarUri,
  };
  draftRef.current = draftSnapshot;

  // Save changes continuously, with a small debounce to avoid disk writes per keystroke.
  useEffect(() => {
    if (!activeDraftKey || hydratedUserId !== userId || draftCompletedRef.current) return;
    const timer = setTimeout(() => {
      AsyncStorage.setItem(activeDraftKey, JSON.stringify(draftRef.current)).catch((error) => {
        console.warn("[Onboarding] Could not save progress:", error);
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [activeDraftKey, hydratedUserId, userId, step, displayName, handle, selectedCountry, phoneNumber, dobDay, dobMonth, dobYear, gender, selectedInterests, avatarUri]);

  // Flush the latest form snapshot when Android backgrounds or interrupts the app.
  useEffect(() => {
    if (!activeDraftKey || hydratedUserId !== userId || draftCompletedRef.current) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (!draftCompletedRef.current && state !== "active" && draftRef.current) {
        AsyncStorage.setItem(activeDraftKey, JSON.stringify(draftRef.current)).catch(() => {});
      }
    });
    return () => subscription.remove();
  }, [activeDraftKey, hydratedUserId, userId]);

  // Flush the latest snapshot before the page closes or reloads on web, so a
  // refresh mid-setup never loses what the user already entered.
  useEffect(() => {
    if (Platform.OS !== "web" || !activeDraftKey || hydratedUserId !== userId) return;
    if (typeof window === "undefined") return;
    const flush = () => {
      if (draftCompletedRef.current || !draftRef.current) return;
      AsyncStorage.setItem(activeDraftKey, JSON.stringify(draftRef.current)).catch(() => {});
    };
    window.addEventListener("beforeunload", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [activeDraftKey, hydratedUserId, userId]);

  // ── Navigation helpers ────────────────────────────────────────────────────────
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [step]);

  // The last step is the full profile preview: give its scroll area a visible,
  // themed scrollbar on web so long summaries read as scrollable.
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const id = "afu-onboarding-summary-scrollbar";
    document.getElementById(id)?.remove();
    const tag = document.createElement("style");
    tag.id = id;
    tag.textContent = `
      [data-afu-scroll="onboarding-summary"] { scrollbar-width: thin; scrollbar-color: ${colors.textMuted} transparent; }
      [data-afu-scroll="onboarding-summary"]::-webkit-scrollbar { width: 8px; }
      [data-afu-scroll="onboarding-summary"]::-webkit-scrollbar-track { background: transparent; }
      [data-afu-scroll="onboarding-summary"]::-webkit-scrollbar-thumb {
        background: ${colors.textMuted}80;
        border-radius: 999px;
      }
    `;
    document.head.appendChild(tag);
    return () => tag.remove();
  }, [colors.textMuted]);

  function goNext() {
    if (step >= TOTAL_STEPS) return;
    Keyboard.dismiss();
    activeInputRef.current = null;
    Haptics.selectionAsync();
    setStep(step + 1);
  }

  function goBack() {
    if (step <= 1) return;
    Keyboard.dismiss();
    activeInputRef.current = null;
    Haptics.selectionAsync();
    setStep(step - 1);
  }

  // ── Validation (unchanged) ───────────────────────────────────────────────────
  function canProceed(): boolean {
    switch (step) {
      case 1:
        return displayName.trim().length >= 2 && handle.trim().length >= 3 &&
          (handleStatus === "available" || handleStatus === "owned" || handleStatus === "error");
      case 2:
        return selectedCountry !== null && validatePhone() &&
          (phoneAvailStatus === "available" || phoneAvailStatus === "error");
      case 3: {
        const currentYear = new Date().getFullYear();
        return dobDay > 0 && dobMonth > 0 && dobYear > 0 && dobYear <= currentYear - 13 && gender !== "";
      }
      case 4:
        return selectedInterests.size >= 3;
      case 5:
        return true;
      default:
        return false;
    }
  }

  // ── Effects (unchanged) ──────────────────────────────────────────────────────
  useEffect(() => {
    if (hydratedUserId === userId && !selectedCountry) detectCountry();
  }, [hydratedUserId, userId, selectedCountry]);

  useEffect(() => {
    if (handleTimerRef.current) clearTimeout(handleTimerRef.current);
    const raw = handle.trim();
    if (!raw) { setHandleStatus("idle"); return; }
    const clean = raw.replace(/[^a-zA-Z0-9_]/g, "").toLowerCase();
    if (raw !== raw.replace(/[^a-zA-Z0-9_@]/g, "") || clean.length < 3) {
      setHandleStatus("invalid_format"); return;
    }
    setHandleStatus("checking");
    setTakenHandleProfile(null);
    setListedHandle(null);
    handleTimerRef.current = setTimeout(async () => {
      try {
        const result = await checkUsernameAvailability(clean);
        if (!result) {
          setHandleStatus("error");
          return;
        }
        if (result.status === "listed") {
          setHandleStatus("listed");
          setListedHandle({ username: clean, price: result.price, listing_id: result.listing_id });
        } else if (result.status === "taken") {
          setHandleStatus("taken");
        } else if (result.status === "owned") {
          setHandleStatus("owned");
        } else {
          setHandleStatus(result.status === "available" ? "available" : "invalid_format");
        }
      } catch {
        setHandleStatus("error");
      }
    }, 600);
    return () => { if (handleTimerRef.current) clearTimeout(handleTimerRef.current); };
  }, [handle]);

  useEffect(() => {
    if (phoneTimerRef.current) clearTimeout(phoneTimerRef.current);
    if (!selectedCountry || !phoneNumber) { setPhoneAvailStatus("idle"); return; }
    const v = getPhoneValidation();
    if (!v.valid) { setPhoneAvailStatus("idle"); return; }
    const fullPhone = v.e164;
    if (!fullPhone) { setPhoneAvailStatus("error"); return; }
    setPhoneAvailStatus("checking");
    setTakenPhoneProfile(null);
    phoneTimerRef.current = setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from("profiles")
          .select("id, display_name, avatar_url, handle")
          .eq("phone_number", fullPhone)
          .neq("id", userId || "")
          .maybeSingle();
        if (error) throw error;
        if (data) {
          setPhoneAvailStatus("taken");
          setTakenPhoneProfile({ id: data.id, display_name: data.display_name, avatar_url: data.avatar_url, handle: data.handle });
        } else {
          setPhoneAvailStatus("available");
          setTakenPhoneProfile(null);
        }
      } catch {
        setPhoneAvailStatus("error");
      }
    }, 700);
    return () => { if (phoneTimerRef.current) clearTimeout(phoneTimerRef.current); };
  }, [phoneNumber, selectedCountry]);

  // ── Country detection (unchanged) ────────────────────────────────────────────
  async function detectCountry() {
    if (selectedCountry) return;
    const pickByCode = (code?: string | null) => {
      if (!code) return false;
      const match = getCountries().find((c) => c.code.toUpperCase() === code.toUpperCase());
      if (match) { setSelectedCountry(match); return true; }
      return false;
    };
    // ipapi.co sends no CORS headers, so browsers block it. ipwho.is and
    // ipinfo.io both allow cross-origin reads.
    const ipEndpoints = [
      { url: "https://ipwho.is/",      field: "country_code" },
      { url: "https://ipinfo.io/json", field: "country"      },
    ];
    for (const { url, field } of ipEndpoints) {
      try {
        const ctrl  = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4000);
        const res   = await fetch(url, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) continue;
        const json = await res.json();
        if (pickByCode(json?.[field])) return;
      } catch { /* try next */ }
    }
    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== "granted") return;
      const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
      const [geo]    = await Location.reverseGeocodeAsync({ latitude: location.coords.latitude, longitude: location.coords.longitude });
      pickByCode(geo?.isoCountryCode);
    } catch { /* ignore */ }
  }

  // ── Phone helpers (unchanged) ────────────────────────────────────────────────
  function normalizeLocalNumber(raw: string): string {
    const digits = raw.replace(/\D/g, "");
    return digits.startsWith("0") ? digits.replace(/^0+/, "") : digits;
  }

  // Longest national number the selected country's plan allows (Uganda: 9
  // digits after the trunk 0), so the field cannot accept extra digits.
  function maxPhoneDigits(): number {
    if (!selectedCountry) return 15;
    return Math.max(...selectedCountry.phoneLength);
  }

  function limitPhoneDigits(raw: string): string {
    return normalizeLocalNumber(raw).slice(0, maxPhoneDigits());
  }

  function formatPhoneForDisplay(raw: string): string {
    if (!selectedCountry) return raw;
    const local = normalizeLocalNumber(raw);
    try { return new AsYouType(selectedCountry.code as CountryCode).input(local); }
    catch { return local; }
  }

  function getPhoneValidation(): { valid: boolean; reason?: "empty"|"tooShort"|"tooLong"|"invalid"; e164?: string } {
    if (!selectedCountry) return { valid: false, reason: "empty" };
    const local = normalizeLocalNumber(phoneNumber);
    if (!local) return { valid: false, reason: "empty" };
    try {
      const parsed = parsePhoneNumberFromString(`${selectedCountry.dial}${local}`, selectedCountry.code as CountryCode);
      if (parsed?.isValid()) return { valid: true, e164: parsed.number };
      const expected = selectedCountry.phoneLength;
      const min = Math.min(...expected);
      const max = Math.max(...expected);
      if (local.length < min) return { valid: false, reason: "tooShort" };
      if (local.length > max) return { valid: false, reason: "tooLong" };
      return { valid: false, reason: "invalid" };
    } catch {
      const ok = selectedCountry.phoneLength.includes(local.length);
      return ok ? { valid: true, e164: `${selectedCountry.dial}${local}` } : { valid: false, reason: "invalid" };
    }
  }

  function validatePhone(): boolean { return getPhoneValidation().valid; }

  // ── Interest helpers ─────────────────────────────────────────────────────────
  function toggleInterest(id: string) {
    setSelectedInterests((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    Haptics.selectionAsync();
  }

  // ── Avatar (unchanged) ───────────────────────────────────────────────────────
  async function pickAvatar() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      showAlert("Permission needed", "Please allow access to your photo library to upload a profile picture.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    if (!result.canceled && result.assets[0]) {
      const sourceUri = result.assets[0].uri;
      if (Platform.OS === "web" || !FileSystem.documentDirectory) {
        setAvatarUri(sourceUri);
        return;
      }
      try {
        const directory = `${FileSystem.documentDirectory}onboarding/`;
        const directoryInfo = await FileSystem.getInfoAsync(directory);
        if (!directoryInfo.exists) await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
        const extension = sourceUri.split("?")[0].split(".").pop()?.replace(/[^a-z0-9]/gi, "").toLowerCase() || "jpg";
        const safeUserId = (userId || "guest").replace(/[^a-z0-9_-]/gi, "");
        const stableUri = `${directory}avatar_${safeUserId}_${Date.now()}.${extension}`;
        await FileSystem.copyAsync({ from: sourceUri, to: stableUri });
        const copied = await FileSystem.getInfoAsync(stableUri);
        if (!copied.exists) throw new Error("The selected photo could not be saved on this device.");
        setAvatarUri(stableUri);
      } catch (error: any) {
        showAlert("Photo could not be saved", error?.message || "Please choose the photo again.");
      }
    }
  }

  async function uploadAvatar(): Promise<string | null> {
    if (!avatarUri || !userId) return null;
    return uploadAvatarMedia(userId, avatarUri);
  }

  // ── Complete (unchanged) ─────────────────────────────────────────────────────
  async function handleComplete() {
    if (loading) return;
    if (!userId) { showAlert("Error", "User session not found. Please log in again."); return; }
    const cleanHandle = handle.replace(/[^a-zA-Z0-9_]/g, "").toLowerCase();
    if (cleanHandle.length < 3) { showAlert("Invalid handle", "Handle must be at least 3 characters."); return; }

    setLoading(true);
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    const availability = await checkUsernameAvailability(cleanHandle);
    if (!availability || (availability.status !== "available" && availability.status !== "owned")) {
      setLoading(false);
      if (availability?.status === "listed") {
        showAlert(
          "Username listed for sale",
          `@${cleanHandle} is reserved and can only be used after purchase.`,
          usernamePurchasePrompt(cleanHandle, availability.price, () => router.push("/app/afuusernames")),
        );
      } else if (availability?.status === "taken") {
        showAlert("Handle taken", "This handle is already in use. Please choose another one.");
      } else {
        showAlert("Username unavailable", "We could not verify this username. Please try again.");
      }
      return;
    }

    let avatarUrl: string | null = currentProfile?.avatar_url || googleProfile.avatarUrl;
    if (avatarUri) {
      try {
        avatarUrl = await uploadAvatar();
      } catch (_) {
        setLoading(false);
        showAlert("Upload failed", "Could not upload your profile photo. Please try again.");
        return;
      }
    }

    const fullPhone = getPhoneValidation().e164 ?? null;
    if (fullPhone) {
      const { data: existingPhone, error: phoneLookupError } = await supabase.from("profiles").select("id").eq("phone_number", fullPhone).neq("id", userId).limit(1).maybeSingle();
      if (phoneLookupError) throw phoneLookupError;
      if (existingPhone) {
        setLoading(false);
        showAlert("Phone number taken", "This phone number is already linked to another account.");
        return;
      }
    }

    const profileData: any = {
      id: userId,
      handle: cleanHandle,
      display_name: displayName.trim(),
      gender,
      date_of_birth: `${String(dobYear).padStart(4,"0")}-${String(dobMonth).padStart(2,"0")}-${String(dobDay).padStart(2,"0")}`,
      country: selectedCountry?.name || null,
      phone_number: fullPhone,
      interests: Array.from(selectedInterests),
      onboarding_completed: false,
    };
    if (avatarUrl) profileData.avatar_url = avatarUrl;

    const { error: profileError } = await supabase.from("profiles").upsert(profileData, { onConflict: "id" });
    if (profileError) {
      setLoading(false);
      if (profileError.code === "23505") {
        const constraint = (profileError as any).details || profileError.message || "";
        if (constraint.includes("phone_number") || constraint.includes("profiles_phone_number")) {
          showAlert("Phone number taken", "This phone number is already linked to another account.");
        } else if (profileError.message.toLowerCase().includes("listed for sale")) {
          showAlert(
            "Username listed for sale",
            `@${cleanHandle} is reserved and can only be used after purchase.`,
            usernamePurchasePrompt(cleanHandle, listedHandle?.price, () => router.push("/app/afuusernames")),
          );
        } else {
          showAlert("Handle taken", "This handle is already in use.");
        }
      } else {
        if (profileError.message.toLowerCase().includes("listed for sale")) {
          showAlert(
            "Username listed for sale",
            `@${cleanHandle} is reserved and can only be used after purchase.`,
            usernamePurchasePrompt(cleanHandle, listedHandle?.price, () => router.push("/app/afuusernames")),
          );
        } else {
          showAlert("Error", profileError.message || "Could not save your profile. Please try again.");
        }
      }
      return;
    }
    // Do not mark the account complete until profile persistence and username
    // ownership have both succeeded. A failed finalization keeps the local draft.
    const { data: completedProfile, error: completionError } = await supabase
      .from("profiles")
      .update({ onboarding_completed: true })
      .eq("id", userId)
      .select("id")
      .maybeSingle();
    if (completionError || !completedProfile) {
      throw completionError || new Error("Your profile was saved, but setup could not be finalized. Please try again.");
    }

    draftCompletedRef.current = true;
    // Persist completion on this device before navigating, so a refresh or a
    // cold start never asks a finished account to set up again.
    setOnboardingCompleted(userId, true);
    if (activeDraftKey) await AsyncStorage.removeItem(activeDraftKey).catch(() => {});
    try { const { rewardXp } = await import("../../lib/rewardXp"); await rewardXp("profile_completed"); } catch (_) {}
    await refreshProfile().catch(() => {});
    ensureAfuAiChat(userId, displayName.trim()).catch(() => {});
    setLoading(false);

    router.replace("/(tabs)/discover");
    } catch (error: any) {
      showAlert("Could not finish setup", error?.message || "Please try again.");
    } finally {
      setLoading(false);
    }
  }

  // ── Derived display data ─────────────────────────────────────────────────────
  // Country names come from the runtime's CLDR data, so the list and the
  // search both follow the selected UI language.
  const countryNameOf = (c: { code: string; name: string }) =>
    localizedCountryName(c.code, c.name, preferredLang);
  const filteredCountries = countrySearch.trim()
    ? getCountries().filter(
        (c) =>
          countryNameOf(c).toLowerCase().includes(countrySearch.toLowerCase()) ||
          c.name.toLowerCase().includes(countrySearch.toLowerCase()) ||
          c.dial.includes(countrySearch) ||
          c.code.toLowerCase().includes(countrySearch.toLowerCase()),
      )
    : getCountries();

  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: currentYear - 1920 - 12 }, (_, i) => currentYear - 13 - i);
  const days  = Array.from({ length: getDaysInMonth(dobMonth, dobYear) }, (_, i) => i + 1);

  // Month names follow the selected UI language instead of staying English.
  const monthName = (month: number, style: "long" | "short" = "long") => {
    if (!month) return "";
    try {
      return formatDate(new Date(2020, month - 1, 15), preferredLang, { month: style });
    } catch {
      return style === "short" ? MONTHS[month - 1].slice(0, 3) : MONTHS[month - 1];
    }
  };

  // ── Step renderers (identical content to original) ───────────────────────────
  function renderStep1() {
    return (
      <View style={st.stepContent}>
        <View style={st.stepHeader}>
          <Text style={[st.stepTitle, { color: colors.text }]}>{t("Create your profile")}</Text>
          <Text style={[st.stepDesc, { color: colors.textSecondary }]}>
            {"Choose the name people see and a username they can use to find you."}
          </Text>
        </View>

        <View style={st.fieldsGroup}>
          <View style={st.fieldWrap}>
            <Text style={[st.fieldLabel, { color: colors.textSecondary }]}>{t("Display Name")}</Text>
            <View style={[st.fieldShell, {
              backgroundColor: colors.background,
              borderColor: focusedField === "displayName" ? colors.accent : "transparent",
            }]}>
              <View style={st.inputSlot}>
                <TextInput
                  ref={displayNameInputRef}
                  appearance="embedded"
                  style={[st.input, { color: colors.text }]}
                  placeholder={t("e.g. John Doe")}
                  placeholderTextColor={colors.textMuted}
                  value={displayName}
                  onChangeText={(value) => {
                    displayNameEditedRef.current = true;
                    setDisplayName(value);
                  }}
                  autoCapitalize="words"
                  returnKeyType="next"
                  onSubmitEditing={() => handleInputRef.current?.focus()}
                  onFocus={() => focusInput("displayName", displayNameInputRef)}
                  onBlur={() => blurInput("displayName", displayNameInputRef)}
                />
              </View>
            </View>
          </View>

          <View style={st.fieldWrap}>
            <Text style={[st.fieldLabel, { color: colors.textSecondary }]}>{t("Username")}</Text>
            <View style={[st.fieldShell, {
              backgroundColor: colors.background,
              borderColor: focusedField === "handle" ? colors.accent : "transparent",
            }]}>
              <View style={st.inputSlot}>
                <TextInput
                  ref={handleInputRef}
                  appearance="embedded"
                  style={[st.input, { color: colors.text }]}
                  placeholder={t("e.g. johndoe")}
                  placeholderTextColor={colors.textMuted}
                  value={handle}
                  onChangeText={(t) => setHandle(t.replace(/[^a-zA-Z0-9_@]/g, "").toLowerCase())}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onFocus={() => focusInput("handle", handleInputRef)}
                  onBlur={() => blurInput("handle", handleInputRef)}
                />
              </View>
              {handleStatus === "checking" && <ActivityIndicator size="small" color={colors.accent} style={{ marginRight: 8 }} />}
              {handleStatus === "available" && <Ionicons name="checkmark-circle" size={20} color="#34C759" style={{ marginRight: 8 }} />}
              {(handleStatus === "taken" || handleStatus === "listed") && <Ionicons name="close-circle" size={20} color="#FF3B30" style={{ marginRight: 8 }} />}
            </View>
            {handleStatus === "invalid_format" && <Text style={st.errorHint}>{t("Use only letters, numbers, and underscores (min 3 chars)")}</Text>}
            {handleStatus === "taken" && <Text style={st.errorHint}>{t("Username already taken")}</Text>}
            {handleStatus === "available" && <Text style={st.successHint}>✓ @{handle.replace(/[^a-zA-Z0-9_]/g,"").toLowerCase()} is available</Text>}
            {handleStatus === "taken" && takenHandleProfile && (
              <View style={[st.takenCard, { backgroundColor: colors.inputBg, borderColor: "#FF3B30" }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                  <Avatar uri={takenHandleProfile.avatar_url} name={takenHandleProfile.display_name} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={[{ fontSize: 14, fontFamily: "Inter_600SemiBold", minWidth: 0, flexShrink: 1 }, { color: colors.text }]}>{takenHandleProfile.display_name}</Text>
                    <Text numberOfLines={1} style={[{ fontSize: 12, fontFamily: "Inter_400Regular", minWidth: 0, flexShrink: 1 }, { color: colors.textMuted }]}>@{takenHandleProfile.handle}</Text>
                  </View>
                </View>
                <TouchableOpacity style={[st.takenLoginBtn, { backgroundColor: colors.accent }]} onPress={() => router.replace("/(auth)/login")}>
                  <Text style={{ color: "#fff", fontSize: 13, fontFamily: "Inter_600SemiBold" }}>{t("Log In Instead")}</Text>
                </TouchableOpacity>
              </View>
            )}
            {handleStatus === "listed" && listedHandle && (
              <View style={[st.takenCard, { backgroundColor: colors.inputBg, borderColor: colors.accent }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[{ fontSize: 14, fontFamily: "Inter_600SemiBold" }, { color: colors.text }]}>@{listedHandle.username} is reserved</Text>
                  <Text style={[{ fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 3 }, { color: colors.textMuted }]}>
                    {`Listed for ${listedHandle.price} ACoin. Buy it first to use it.`}
                  </Text>
                </View>
                <TouchableOpacity style={[st.takenLoginBtn, { backgroundColor: colors.accent }]} onPress={() => router.push("/app/afuusernames")}>
                  <Text style={{ color: "#fff", fontSize: 13, fontFamily: "Inter_600SemiBold" }}>{t("Buy username")}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </View>
    );
  }

  function renderStep2() {
    const phoneV = getPhoneValidation();
    return (
      <View style={st.stepContent}>
        <View style={st.stepHeader}>
          <Text style={[st.stepTitle, { color: colors.text }]}>{t("Add account recovery")}</Text>
          <Text style={[st.stepDesc, { color: colors.textSecondary }]}>
            {"Add a number to recover your account and find people you know. It is never shown publicly."}
          </Text>
        </View>

        <View style={st.fieldsGroup}>
          <View style={st.fieldWrap}>
            <Text style={[st.fieldLabel, { color: colors.textSecondary }]}>{t("Country")}</Text>
            <TouchableOpacity style={[st.fieldShell, { backgroundColor: colors.background }]} onPress={() => setShowCountryPicker(true)}>
              {selectedCountry ? (
                <>
                  <View style={st.countryFlagWrap}><CountryFlag code={selectedCountry.code} size={22} /></View>
                  <Text style={[st.countryName, { color: colors.text }]}>{countryNameOf(selectedCountry)}</Text>
                </>
              ) : (
                <>
                  <Ionicons name="globe" size={18} color={colors.textMuted} style={st.fieldIcon} />
                  <Text style={[st.placeholderText, { color: colors.textMuted }]}>{t("Select your country")}</Text>
                </>
              )}
              <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          {selectedCountry && (
            <View style={st.fieldWrap}>
              <Text style={[st.fieldLabel, { color: colors.textSecondary }]}>{t("Phone Number")}</Text>
              <View style={st.phoneRow}>
                <View style={[st.dialCodeBox, { backgroundColor: colors.background }]}>
                  <View style={st.countryFlagWrap}><CountryFlag code={selectedCountry.code} size={22} /></View>
                  <Text style={[st.dialCodeText, { color: colors.text }]}>{selectedCountry.dial}</Text>
                </View>
                <View style={[st.phoneField, {
                  backgroundColor: colors.background,
                  borderColor: focusedField === "phone" ? colors.accent : "transparent",
                  flex: 1,
                }]}>
                  <View style={st.inputSlot}>
                    <TextInput
                      ref={phoneInputRef}
                      appearance="embedded"
                      style={[st.input, { color: colors.text }]}
                      placeholder={t("e.g. 772 123 456")}
                      placeholderTextColor={colors.textMuted}
                      value={phoneNumber}
                      onChangeText={(t) => setPhoneNumber(formatPhoneForDisplay(limitPhoneDigits(t)))}
                      keyboardType="phone-pad"
                      onFocus={() => focusInput("phone", phoneInputRef)}
                      onBlur={() => blurInput("phone", phoneInputRef)}
                    />
                  </View>
                  {phoneAvailStatus === "checking" && <ActivityIndicator size="small" color={colors.accent} style={{ marginRight: 8 }} />}
                  {phoneAvailStatus === "available" && <Ionicons name="checkmark-circle" size={20} color="#34C759" style={{ marginRight: 8 }} />}
                  {phoneAvailStatus === "taken" && <Ionicons name="close-circle" size={20} color="#FF3B30" style={{ marginRight: 8 }} />}
                </View>
              </View>
              {!!phoneNumber && !phoneV.valid && phoneV.reason === "tooShort" && <Text style={[st.fieldHint, { color: colors.textMuted }]}>{t("Number seems too short")}</Text>}
              {!!phoneNumber && !phoneV.valid && phoneV.reason === "tooLong"  && <Text style={st.errorHint}>{t("Number seems too long")}</Text>}
              {phoneV.valid && phoneAvailStatus === "available" && <Text style={st.successHint}>✓ Phone number is available</Text>}
              {phoneAvailStatus === "taken" && takenPhoneProfile && (
                <View style={[st.takenCard, { backgroundColor: colors.inputBg, borderColor: "#FF3B30" }]}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                    <Avatar uri={takenPhoneProfile.avatar_url} name={takenPhoneProfile.display_name} size={36} />
                    <View style={{ flex: 1 }}>
                      <UserName userId={takenPhoneProfile.id} name={takenPhoneProfile.display_name} style={[{ fontSize: 14, fontFamily: "Inter_600SemiBold", minWidth: 0, flexShrink: 1 }, { color: colors.text }]} />
                      <Text numberOfLines={1} style={[{ fontSize: 12, fontFamily: "Inter_400Regular", minWidth: 0, flexShrink: 1 }, { color: colors.textMuted }]}>@{takenPhoneProfile.handle}</Text>
                    </View>
                  </View>
                  <TouchableOpacity style={[st.takenLoginBtn, { backgroundColor: colors.accent }]} onPress={() => router.replace("/(auth)/login")}>
                    <Text style={{ color: "#fff", fontSize: 13, fontFamily: "Inter_600SemiBold" }}>{t("Log In Instead")}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}
        </View>
      </View>
    );
  }

  function renderStep3() {
    return (
      <View style={st.stepContent}>
        <View style={st.stepHeader}>
          <Text style={[st.stepTitle, { color: colors.text }]}>{t("Set your profile details")}</Text>
          <Text style={[st.stepDesc, { color: colors.textSecondary }]}>
            {"Your birthday is private and used only for age verification and recommendations."}
          </Text>
        </View>

        <View style={st.fieldsGroup}>
          <View style={st.fieldWrap}>
            <Text style={[st.fieldLabel, { color: colors.textSecondary }]}>{t("Date of Birth")}</Text>
            <View style={st.dobRow}>
              {(["day","month","year"] as const).map((part) => (
                <TouchableOpacity
                  key={part}
                  style={[st.dobSelector, { backgroundColor: colors.background, flex: part === "month" ? 1.4 : 1 }]}
                  onPress={() => setShowDobPicker(part)}
                >
                  <Text style={[st.dobSelectorText, {
                    color: (part === "day" ? dobDay : part === "month" ? dobMonth : dobYear) ? colors.text : colors.textMuted,
                  }]}>
                    {part === "day" ? (dobDay || t("Day")) : part === "month" ? (dobMonth ? monthName(dobMonth, "short") : t("Month")) : (dobYear || t("Year"))}
                  </Text>
                  <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={st.fieldWrap}>
            <Text style={[st.fieldLabel, { color: colors.textSecondary }]}>{t("Gender")}</Text>
            <View style={st.genderRow}>
              {([["male",t("Male"),"♂"], ["female",t("Female"),"♀"]] as const).map(([val, label, icon]) => (
                <TouchableOpacity
                  key={val}
                  style={[st.genderBtn, { backgroundColor: gender === val ? colors.accent : colors.inputBg }]}
                  onPress={() => { setGender(val); Haptics.selectionAsync(); }}
                >
                  <Text style={{ fontSize: 20 }}>{icon}</Text>
                  <Text style={[st.genderText, { color: gender === val ? "#fff" : colors.text }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>
      </View>
    );
  }

  function renderStep4() {
    return (
      <View style={st.stepContent}>
        <View style={st.stepHeader}>
          <Text style={[st.stepTitle, { color: colors.text }]}>{t("Personalize your feed")}</Text>
          <Text style={[st.stepDesc, { color: colors.textSecondary }]}>
            {"Pick at least three interests to shape the people, communities and conversations you discover."}
          </Text>
        </View>

        <View style={st.fieldsGroup}>
          <View>
            <Text style={[st.interestCount, { color: colors.textSecondary, textAlign: "left", marginBottom: 10 }]}>
              {selectedInterests.size}/3
            </Text>
            <View style={st.interestsGrid}>
              {INTERESTS.map(({ id, label, icon }) => {
                const sel = selectedInterests.has(id);
                return (
                  <TouchableOpacity
                    key={id}
                    style={[st.interestChip, { backgroundColor: sel ? colors.accent : colors.inputBg, borderColor: sel ? colors.accent : colors.border }]}
                    onPress={() => toggleInterest(id)}
                  >
                    <Ionicons name={icon as any} size={16} color={sel ? "#fff" : colors.textMuted} />
                    <Text style={[st.interestText, { color: sel ? "#fff" : colors.text }]}>{t(label)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>
      </View>
    );
  }

  function renderStep5() {
    return (
      <View style={st.stepContent}>
        <View style={st.stepHeader}>
          <Text style={[st.stepTitle, { color: colors.text }]}>{t("Finish your profile")}</Text>
          <Text style={[st.stepDesc, { color: colors.textSecondary }]}>
            {googleProfile.avatarUrl && !avatarUri
              ? "Your Google profile photo is ready to use. You can change it or add one later."
              : currentAvatarUrl
                ? "Your current profile photo will stay unless you choose another one."
                : "A profile photo is optional. You can add one later."}
          </Text>
        </View>

        <View style={st.avatarSection}>
          <TouchableOpacity onPress={pickAvatar} activeOpacity={0.8}>
            <View style={st.avatarContainer}>
              {currentAvatarUrl ? (
                <Image source={{ uri: currentAvatarUrl }} style={st.avatarImage} />
              ) : (
                <View style={[st.avatarPlaceholder, { backgroundColor: colors.inputBg }]}>
                  <Ionicons name="camera" size={40} color={colors.textMuted} />
                </View>
              )}
              <View style={st.avatarBadge}>
                <Ionicons name="add-circle" size={28} color={colors.accent} />
              </View>
            </View>
          </TouchableOpacity>
          <TouchableOpacity onPress={pickAvatar}>
            <Text style={[st.photoActionText, { color: colors.accent }]}>
              {currentAvatarUrl ? "Change Photo" : "Add Photo (optional)"}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[st.summaryCard, { backgroundColor: colors.inputBg }]}>
          <Text style={[st.summaryTitle, { color: colors.text }]}>{t("Your Profile Summary")}</Text>
          {[
            [t("Name"),     displayName],
            [t("Username"), `@${handle.replace(/[^a-zA-Z0-9_]/g,"").toLowerCase()}`],
                  [t("Country"),  `${selectedCountry?.flag ?? ""} ${selectedCountry ? countryNameOf(selectedCountry) : "N/A"}`],
            [t("Phone"),    `${selectedCountry?.dial ?? ""} ${phoneNumber}`],
            [t("Date of Birth"), `${dobDay} ${monthName(dobMonth)} ${dobYear}`],
                  [t("Gender"),   gender === "male" ? t("Male") : gender === "female" ? t("Female") : "N/A"],
          ].map(([label, val]) => (
            <View key={label} style={st.summaryRow}>
              <Text style={[st.summaryLabel, { color: colors.textMuted }]}>{label}</Text>
              <Text style={[st.summaryValue, { color: colors.text }]}>{val}</Text>
            </View>
          ))}
        </View>

      </View>
    );
  }

  // ── Modal renderers (unchanged) ──────────────────────────────────────────────
  function renderCountryPicker() {
    return (
      <Modal visible={showCountryPicker} animationType="slide" presentationStyle="pageSheet">
        <View style={[st.modalOverlay, desktopWeb && st.modalOverlayDesktop]}>
        <OnboardingBackdrop />
        <View style={[st.modalContainer, desktopWeb && st.modalContainerDesktop, { backgroundColor: desktopWeb ? colors.cardSurface : "transparent" }]}>
          <View style={[st.modalHeader, { borderBottomColor: colors.border, paddingTop: desktopWeb ? 16 : insets.top + 12 }]}>
            <TouchableOpacity
              onPress={() => { setShowCountryPicker(false); setCountrySearch(""); }}
              accessibilityRole="button"
              accessibilityLabel={t("Go back")}
              hitSlop={8}
            >
              <Ionicons name="chevron-back" size={24} color={colors.text} />
            </TouchableOpacity>
            <Text numberOfLines={1} style={[st.modalTitle, { color: colors.text }]}>{t("Select Country")}</Text>
            <View style={st.modalHeaderActions}>
              <ThemeToggleButton size={34} />
              <LanguageDropdown
                compact
                options={UI_LANGUAGE_OPTIONS}
                value={preferredLang ?? DEFAULT_UI_LANGUAGE}
                onChange={(code) => { void setPreferredLang(code); }}
              />
            </View>
          </View>
          <FlatList
            data={filteredCountries}
            keyExtractor={(item) => item.code}
            ListHeaderComponent={
              <View style={[st.searchShell, { backgroundColor: colors.background }]}>
                <Ionicons name="search" size={18} color={colors.textMuted} />
                <View style={st.inputSlot}>
                  <TextInput
                    appearance="embedded"
                    style={[st.searchInput, { color: colors.text }]}
                    placeholder={t("Search country...")}
                    placeholderTextColor={colors.textMuted}
                    value={countrySearch}
                    onChangeText={setCountrySearch}
                    autoFocus
                  />
                </View>
              </View>
            }
            renderScrollComponent={(props) => (
              <KeyboardAwareScrollView {...props} bottomOffset={16} />
            )}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={[st.countryItem, { borderBottomColor: colors.border }, selectedCountry?.code === item.code && { backgroundColor: colors.inputBg }]}
                onPress={() => { setSelectedCountry(item); setShowCountryPicker(false); setCountrySearch(""); setPhoneNumber(""); Haptics.selectionAsync(); }}
              >
                <CountryFlag code={item.code} size={24} />
                <Text style={[st.countryItemName, { color: colors.text }]}>{countryNameOf(item)}</Text>
                <Text style={[st.countryItemDial, { color: colors.textMuted }]}>{item.dial}</Text>
                {selectedCountry?.code === item.code && <Ionicons name="checkmark-circle" size={20} color={colors.accent} style={{ marginLeft: 8 }} />}
              </TouchableOpacity>
            )}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: desktopWeb ? 16 : insets.bottom + 16 }}
          />
        </View>
        </View>
      </Modal>
    );
  }

  function renderDobPicker() {
    if (!showDobPicker) return null;
    let data: { label: string; value: number }[] = [];
    let title = "";
    if (showDobPicker === "day")        { data = days.map((d) => ({ label: String(d), value: d })); title = t("Select Day"); }
    else if (showDobPicker === "month") { data = MONTHS.map((_, i) => ({ label: monthName(i + 1), value: i + 1 })); title = t("Select Month"); }
    else                                { data = years.map((y) => ({ label: String(y), value: y })); title = t("Select Year"); }

    return (
      <Modal visible={!!showDobPicker} animationType="slide" presentationStyle="pageSheet">
        <View style={[st.modalOverlay, desktopWeb && st.modalOverlayDesktop]}>
          <OnboardingBackdrop />
          <View style={[st.modalContainer, desktopWeb && st.modalContainerDesktop, { backgroundColor: desktopWeb ? colors.cardSurface : "transparent" }]}>
            <View style={[st.modalHeader, { borderBottomColor: colors.border, paddingTop: desktopWeb ? 16 : insets.top + 12 }]}>
              <TouchableOpacity
                onPress={() => setShowDobPicker(null)}
                accessibilityRole="button"
                accessibilityLabel={t("Go back")}
                hitSlop={8}
              >
                <Ionicons name="chevron-back" size={24} color={colors.text} />
              </TouchableOpacity>
              <Text numberOfLines={1} style={[st.modalTitle, { color: colors.text }]}>{title}</Text>
              <View style={st.modalHeaderActions}>
                <ThemeToggleButton size={34} />
                <LanguageDropdown
                  compact
                  options={UI_LANGUAGE_OPTIONS}
                  value={preferredLang ?? DEFAULT_UI_LANGUAGE}
                  onChange={(code) => { void setPreferredLang(code); }}
                />
              </View>
            </View>
            <FlatList
              data={data}
              keyExtractor={(item) => String(item.value)}
              renderItem={({ item }) => {
                const selected = (showDobPicker === "day" && dobDay === item.value) || (showDobPicker === "month" && dobMonth === item.value) || (showDobPicker === "year" && dobYear === item.value);
                return (
                  <TouchableOpacity
                    style={[st.pickerItem, { borderBottomColor: colors.border }, selected && { backgroundColor: colors.inputBg }]}
                    onPress={() => {
                      if (showDobPicker === "day") setDobDay(item.value);
                      else if (showDobPicker === "month") setDobMonth(item.value);
                      else setDobYear(item.value);
                      setShowDobPicker(null);
                      Haptics.selectionAsync();
                    }}
                  >
                    <Text style={[st.pickerItemText, { color: colors.text }]}>{item.label}</Text>
                    {selected && <Ionicons name="checkmark-circle" size={20} color={colors.accent} />}
                  </TouchableOpacity>
                );
              }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: desktopWeb ? 16 : insets.bottom + 16 }}
            />
          </View>
        </View>
      </Modal>
    );
  }

  // ── Render ───────────────────────────────────────────────────────────────────
  const stepRenderers = [renderStep1, renderStep2, renderStep3, renderStep4, renderStep5];

  return (
    <React.Fragment>
    <OnboardingBackdrop />
    <View style={st.root}>
      <View style={desktopWeb ? st.paneDesktop : st.paneMobile}>
      {/* Desktop: nav controls float outside the card */}
      {desktopWeb ? (
        <View style={st.floatingBarDesktop}>
          {step > 1 ? (
            <GlassBackButton onPress={goBack} icon="chevron-back" />
          ) : (
            <View style={{ width: 40, height: 40 }} />
          )}
          <View style={st.navActions}>
            <ThemeToggleButton size={40} />
            <LanguageDropdown
              compact
              options={UI_LANGUAGE_OPTIONS}
              value={preferredLang ?? DEFAULT_UI_LANGUAGE}
              onChange={(code) => { void setPreferredLang(code); }}
            />
          </View>
        </View>
      ) : null}
      <View
        style={
          desktopWeb
            ? [st.cardDesktop, DESKTOP_CARD_SHADOW, { backgroundColor: colors.cardSurface, borderColor: colors.border }]
            : st.cardMobile
        }
      >
      {desktopWeb ? (
        <View style={st.cardBrandRow}>
          <AfuBrandLockup size={36} />
        </View>
      ) : null}
      {/* ── Top bar (mobile) ── */}
      {!desktopWeb ? (
        <View style={[st.topBar, { paddingTop: webTopInset + 8 }]}>
          {step > 1 ? (
            <GlassBackButton onPress={goBack} icon="chevron-back" />
          ) : (
            <View style={{ width: 40, height: 40 }} />
          )}
          <View style={st.navActions}>
            <ThemeToggleButton size={40} />
            <LanguageDropdown
              compact
              options={UI_LANGUAGE_OPTIONS}
              value={preferredLang ?? DEFAULT_UI_LANGUAGE}
              onChange={(code) => { void setPreferredLang(code); }}
            />
          </View>
        </View>
      ) : null}

      {/* A single vertical scroll container avoids nested pager/keyboard gesture
          conflicts on Android OEM keyboards and keeps the active form mounted. */}
      <KeyboardAwareScrollView
        ref={scrollRef}
        bottomOffset={KEYBOARD_ACTION_CLEARANCE}
        style={[st.pagerOuter, desktopWeb && st.pagerOuterDesktop]}
        contentContainerStyle={[
          st.scrollContent,
          desktopWeb && [st.scrollContentDesktop, { backgroundColor: colors.cardSurface, borderColor: colors.border }],
          { paddingBottom: desktopWeb ? 24 : insets.bottom + 140 },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        showsVerticalScrollIndicator={step === TOTAL_STEPS}
        {...(Platform.OS === "web" ? ({ dataSet: { "afu-scroll": "onboarding-summary" } } as any) : {})}
      >
        {stepRenderers[step - 1]()}
      </KeyboardAwareScrollView>

      {/* Keep the primary action above the live keyboard frame without guessing its height. */}
      <KeyboardStickyView
        style={[
          st.bottomBar,
          desktopWeb && st.bottomBarDesktop,
          { paddingBottom: desktopWeb ? 0 : Math.max(insets.bottom, 16) },
        ]}
      >
        <Pressable
          style={[
            st.nextBtn,
            {
              backgroundColor: canProceed() ? colors.accent : colors.inputBg,
              borderColor: canProceed() ? colors.accent : colors.border,
            },
          ]}
          onPress={step === TOTAL_STEPS ? handleComplete : goNext}
          disabled={!canProceed() || loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={[st.nextBtnText, { color: canProceed() ? "#fff" : colors.textMuted }]}>
              {step === TOTAL_STEPS ? t("Get Started") : t("Continue")}
            </Text>
          )}
        </Pressable>
      </KeyboardStickyView>

      </View>
      </View>

      {renderCountryPicker()}
      {renderDobPicker()}
    </View>

    </React.Fragment>
  );
}

// ─── Styles ────────────────────────────────────────────────────────────────────
const st = StyleSheet.create({
  root:    { flex: 1 },

  // Desktop: brand column + centered form card
  paneMobile: { flex: 1, minHeight: 0 },
  cardMobile: { flex: 1, minHeight: 0 },
  paneDesktop: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "auto" as any,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 40,
  },
  cardDesktop: {
    width: "100%",
    maxWidth: 560,
    maxHeight: "92%",
    flexShrink: 1,
    borderRadius: 32,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  cardBrandRow: { alignItems: "center", paddingTop: 24, paddingBottom: 8 },

  // Header
  topBar: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    flexDirection:  "row",
    alignItems:     "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom:  12,
  },
  floatingBarDesktop: {
    position: "absolute",
    top: 24,
    left: 24,
    right: 24,
    zIndex: 5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  navActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  pagerOuter: { flex: 1, minHeight: 0 },
  pagerOuterDesktop: { width: "100%" },

  // Per-step scroll
  scrollContent: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    paddingHorizontal: 24,
    paddingTop: 24,
    flexGrow: 1,
    minWidth: 0,
  },
  scrollContentDesktop: {
    maxWidth: "100%",
    paddingHorizontal: 24,
    paddingTop: 10,
    paddingBottom: 24,
    flexGrow: 1,
  },

  // Step content layout
  stepContent: { width: "100%", minWidth: 0, gap: 20 },
  stepHeader:  { width: "100%", minWidth: 0, alignItems: "stretch", gap: 8 },
  stepTitle:   { width: "100%", minWidth: 0, flexShrink: 1, fontSize: 24, fontFamily: "Inter_700Bold", textAlign: "left", letterSpacing: -0.4 },
  stepDesc:    { width: "100%", minWidth: 0, flexShrink: 1, fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "left", lineHeight: 21, paddingHorizontal: 0 },

  // Form fields
  fieldsGroup: { gap: 18 },
  fieldWrap:   { gap: 8 },
  fieldLabel:  { minWidth: 0, flexShrink: 1, fontSize: 13, fontFamily: "Inter_600SemiBold", paddingLeft: 2 },
  fieldShell: {
    flexDirection: "row",
    alignItems:    "center",
    borderRadius:  999,
    paddingHorizontal: 18,
    height: 56,
    borderWidth: 1,
  },
  inputSlot:   { flex: 1, minWidth: 0 },
  fieldIcon:   { marginRight: 10 },
  input:       { flex: 1, minWidth: 0, fontSize: 16, fontFamily: "Inter_400Regular", height: 56, outlineStyle: "none" } as any,
  fieldHint:   { minWidth: 0, flexShrink: 1, fontSize: 12, fontFamily: "Inter_400Regular", paddingLeft: 2 },
  errorHint:   { minWidth: 0, flexShrink: 1, fontSize: 12, fontFamily: "Inter_500Medium",  paddingLeft: 2, color: "#FF3B30" },
  successHint: { minWidth: 0, flexShrink: 1, fontSize: 12, fontFamily: "Inter_500Medium",  paddingLeft: 2, color: "#34C759" },
  takenCard:   { borderRadius: 12, borderWidth: 1, padding: 12, marginTop: 4, flexDirection: "row", alignItems: "center", gap: 8 },
  takenLoginBtn: { borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },

  // Phone
  countryFlagWrap: { marginRight: 10 },
  countryName:  { fontSize: 16, fontFamily: "Inter_400Regular", flex: 1, minWidth: 0, flexShrink: 1 },
  placeholderText: { fontSize: 16, fontFamily: "Inter_400Regular", flex: 1, minWidth: 0, flexShrink: 1 },
  phoneRow:     { width: "100%", minWidth: 0, flexDirection: "row", gap: 8 },
  dialCodeBox:  { flexDirection: "row", alignItems: "center", borderRadius: 999, paddingHorizontal: 16, height: 56, minWidth: 90, flexShrink: 0 },
  dialCodeText: { fontSize: 15, fontFamily: "Inter_500Medium" },
  phoneField:   { minWidth: 0, flexDirection: "row", alignItems: "center", borderRadius: 999, paddingHorizontal: 18, height: 56, borderWidth: 1 },

  // DOB / gender
  dobRow:          { width: "100%", minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 },
  dobSelector:     { minWidth: 0, flexShrink: 1, height: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 999, paddingHorizontal: 18 },
  dobSelectorText: { minWidth: 0, flexShrink: 1, fontSize: 15, fontFamily: "Inter_500Medium" },
  genderRow:       { width: "100%", minWidth: 0, flexDirection: "row", gap: 12 },
  genderBtn:       { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 56, paddingHorizontal: 16, borderRadius: 999 },
  genderText:      { minWidth: 0, flexShrink: 1, fontSize: 16, fontFamily: "Inter_600SemiBold" },

  // Interests
  interestsGrid:  { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  interestChip:   { maxWidth: "100%", minWidth: 0, flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderWidth: 1 },
  interestText:   { minWidth: 0, flexShrink: 1, fontSize: 14, fontFamily: "Inter_500Medium" },
  interestCount:  { minWidth: 0, flexShrink: 1, fontSize: 14, fontFamily: "Inter_500Medium", marginTop: 4 },


  // Avatar
  avatarSection:     { alignItems: "center", gap: 16, marginTop: 8 },
  avatarContainer:   { position: "relative" },
  avatarImage:       { width: 120, height: 120, borderRadius: 60 },
  avatarPlaceholder: { width: 120, height: 120, borderRadius: 60, alignItems: "center", justifyContent: "center" },
  avatarBadge:       { position: "absolute", bottom: 0, right: 0, backgroundColor: "#fff", borderRadius: 14 },
  photoActionText:   { fontSize: 15, fontFamily: "Inter_600SemiBold" },

  // Profile summary
  summaryCard:   { borderRadius: 14, padding: 16, gap: 12, marginTop: 16 },
  summaryTitle:  { fontSize: 16, fontFamily: "Inter_600SemiBold", marginBottom: 4 },
  summaryRow:    { width: "100%", minWidth: 0, flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  summaryLabel:  { fontSize: 13, fontFamily: "Inter_400Regular", width: 80, flexShrink: 0 },
  summaryValue:  { fontSize: 14, fontFamily: "Inter_500Medium", flex: 1, minWidth: 0, flexShrink: 1, textAlign: "right" },

  // Bottom action bar
  bottomBar: {
    position:         "absolute",
    bottom:  0,
    left:    0,
    right:   0,
    paddingHorizontal: 24,
    paddingTop: BOTTOM_BAR_TOP_PADDING,
    alignItems: "center",
  },
  bottomBarDesktop: {
    position: "relative",
    maxWidth: "100%",
    left: 0,
    right: 0,
    alignSelf: "stretch",
    backgroundColor: "transparent",
    paddingHorizontal: 24,
    paddingTop: 8,
    paddingBottom: 24,
  },
  nextBtn:     { width: "100%", maxWidth: 560, height: NEXT_BUTTON_HEIGHT, borderRadius: 999, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  nextBtnText: { color: "#fff", fontSize: 17, fontFamily: "Inter_600SemiBold" },

  // Modals
  modalOverlay: { flex: 1 },
  modalOverlayDesktop: {
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
  },
  modalContainer: { flex: 1 },
  modalContainerDesktop: {
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: "auto",
    width: "100%",
    maxWidth: 520,
    height: "82%",
    borderRadius: 24,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(0,0,0,0.12)",
  },
  modalHeader: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 16 },
  modalTitle:  { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, fontSize: 18, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  modalHeaderActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  searchShell: { flexDirection: "row", alignItems: "center", margin: 16, borderRadius: 999, paddingHorizontal: 12, height: 44, gap: 8 },
  searchInput: { flex: 1, fontSize: 16, fontFamily: "Inter_400Regular", height: 44 },
  countryItem: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14, gap: 12 },

  countryItemName: { fontSize: 16, fontFamily: "Inter_400Regular", flex: 1, minWidth: 0, flexShrink: 1 },
  countryItemDial: { fontSize: 14, fontFamily: "Inter_400Regular", flexShrink: 0 },
  pickerItem:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 14 },
  pickerItemText: { fontSize: 16, fontFamily: "Inter_400Regular" },
});

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { showToast } from "@/lib/toast";
import { startIncomingCallRingtone, stopIncomingCallRingtone } from "@/lib/callRingtone";
import {
  acceptCall as engineAccept,
  addCallEngineListener,
  declineCall as engineDecline,
  endCall as engineEnd,
  getWebRTCAvailable,
  initCallEngine,
  startCall as engineStart,
  toggleMute as engineMute,
  toggleSpeaker as engineSpeaker,
  type CallInfo,
  type CallStatus,
  type IncomingCallNotice,
} from "@/lib/callEngine";

type CallContextValue = {
  status: CallStatus;
  callInfo: CallInfo | null;
  incomingNotice: IncomingCallNotice | null;
  isMuted: boolean;
  isSpeaker: boolean;
  isAvailable: boolean;
  startCall: (params: {
    calleeId: string;
    calleeName: string;
    calleeAvatar: string | null;
    chatId: string | null;
  }) => Promise<string>;
  acceptCall: () => Promise<void>;
  declineCall: () => void;
  endCall: () => Promise<void>;
  toggleMute: () => void;
  toggleSpeaker: () => void;
};

const noop: CallContextValue = {
  status: "idle",
  callInfo: null,
  incomingNotice: null,
  isMuted: false,
  isSpeaker: false,
  isAvailable: false,
  startCall: async () => "",
  acceptCall: async () => {},
  declineCall: () => {},
  endCall: async () => {},
  toggleMute: () => {},
  toggleSpeaker: () => {},
};

const CallContext = createContext<CallContextValue>(noop);

export function useCall() {
  return useContext(CallContext);
}

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { user, profile, isAuthenticated } = useAuth();
  const [status, setStatus] = useState<CallStatus>("idle");
  const [callInfo, setCallInfo] = useState<CallInfo | null>(null);
  const [incomingNotice, setIncomingNotice] = useState<IncomingCallNotice | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaker, setIsSpeaker] = useState(false);
  const [isAvailable, setIsAvailable] = useState(false);
  const userRef = useRef(user);
  const profileRef = useRef(profile);
  const isAuthenticatedRef = useRef(isAuthenticated);
  userRef.current = user;
  profileRef.current = profile;
  isAuthenticatedRef.current = isAuthenticated;

  useEffect(() => {
    let disposed = false;
    if (!isAuthenticated || !user?.id) {
      setStatus("idle");
      setCallInfo(null);
      setIncomingNotice(null);
      setIsAvailable(false);
      return () => {
        disposed = true;
      };
    }

    // Report whether this build can support calls without touching the native
    // WebRTC module. Loading it here can abort the whole Android process in
    // release builds before the user reaches the call feature.
    const available = getWebRTCAvailable();
    setIsAvailable(available);
    if (!available) {
      setIncomingNotice(null);
      setStatus("idle");
      return () => {
        disposed = true;
      };
    }

    const removeListener = addCallEngineListener((event) => {
      if (disposed) return;
      if (event.type === "status") {
        setStatus(event.status);
        setCallInfo(event.info);
        if (event.status === "idle" || event.status === "ended") {
          setIncomingNotice(null);
          setIsSpeaker(false);
        }
      } else if (event.type === "incoming") {
        setIncomingNotice(event.notice);
      } else if (event.type === "error") {
        showToast(event.message, { type: "error" });
      }
    });
    const cleanupPromise = initCallEngine(user.id);
    return () => {
      disposed = true;
      removeListener();
      cleanupPromise.then((cleanup) => cleanup()).catch(() => {});
    };
  }, [isAuthenticated, user?.id]);

  // Incoming calls ring the phone. No notification banner is posted for a
  // ringing call — the recipient only gets a notification for a missed one.
  useEffect(() => {
    if (incomingNotice) startIncomingCallRingtone();
    else stopIncomingCallRingtone();
    return () => stopIncomingCallRingtone();
  }, [incomingNotice]);

  const startCall = useCallback(async (params: {
    calleeId: string;
    calleeName: string;
    calleeAvatar: string | null;
    chatId: string | null;
  }): Promise<string> => {
    const u = userRef.current;
    if (!isAuthenticatedRef.current || !u) {
      throw new Error("Reconnect to your account before making calls.");
    }
    try {
      return await engineStart({
        ...params,
        myId: u.id,
        myName: profileRef.current?.display_name ?? "AfuChat user",
        myAvatar: profileRef.current?.avatar_url ?? null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not start the call";
      showToast(message, { type: "error" });
      throw error instanceof Error ? error : new Error(message);
    }
  }, []);

  const acceptCall = useCallback(async () => {
    const notice = incomingNotice;
    const u = userRef.current;
    if (!isAuthenticatedRef.current || !notice || !u) return;
    try {
      await engineAccept(notice, {
        myId: u.id,
        myName: profileRef.current?.display_name ?? "AfuChat user",
        myAvatar: profileRef.current?.avatar_url ?? null,
      });
      setIncomingNotice(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not connect the call";
      showToast(message, { type: "error" });
      throw error instanceof Error ? error : new Error(message);
    }
  }, [incomingNotice]);

  const declineCall = useCallback(() => {
    if (isAuthenticatedRef.current && incomingNotice) {
      engineDecline(incomingNotice);
    }
    setIncomingNotice(null);
  }, [incomingNotice]);

  const endCall = useCallback(async () => {
    if (isAuthenticatedRef.current) await engineEnd();
  }, []);

  const toggleMute = useCallback(() => setIsMuted(engineMute()), []);
  const toggleSpeaker = useCallback(() => setIsSpeaker(engineSpeaker()), []);

  return (
    <CallContext.Provider value={{
      status,
      callInfo,
      incomingNotice,
      isMuted,
      isSpeaker,
      isAvailable,
      startCall,
      acceptCall,
      declineCall,
      endCall,
      toggleMute,
      toggleSpeaker,
    }}>
      {children}
    </CallContext.Provider>
  );
}
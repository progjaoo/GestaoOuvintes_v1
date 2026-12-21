import type { AdminUser } from "@/types/api";

const SESSION_KEY = "radio88_cadastros_admin_session";
export const ADMIN_SESSION_ENDED_STORAGE_KEY = "radio88-admin-session-ended";
let sessionEndSignal = 0;

export interface AdminSession {
  accessToken: string;
  user: AdminUser;
}

let memorySession: AdminSession | null = null;

export function getSession(): AdminSession | null {
  if (memorySession) {
    return memorySession;
  }

  const stored = sessionStorage.getItem(SESSION_KEY);
  if (!stored) {
    return null;
  }

  try {
    memorySession = JSON.parse(stored) as AdminSession;
    return memorySession;
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export function setSession(session: AdminSession): void {
  memorySession = session;
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  memorySession = null;
  sessionStorage.removeItem(SESSION_KEY);
}

export function signalSessionEnded(): void {
  if (typeof window === "undefined") return;
  try {
    // Storage events notify sibling tabs; the marker contains no session data.
    window.localStorage.setItem(ADMIN_SESSION_ENDED_STORAGE_KEY, `${Date.now()}-${++sessionEndSignal}`);
  } catch {
    // The server still rejects a revoked session if browser storage is unavailable.
  }
}

export function getAccessToken(): string | null {
  return getSession()?.accessToken ?? null;
}

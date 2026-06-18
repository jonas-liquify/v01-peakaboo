import type { Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';

import { registerPushToken } from '@/lib/push';
import { supabase } from '@/lib/supabase';

type AuthContextValue = {
  session: Session | null;
  initializing: boolean;
  /** Sends a one-time login code (and magic link) by email. */
  signInWithEmail: (email: string) => Promise<{ error?: string }>;
  /** Verifies the 6-digit code from the email and establishes a session. */
  verifyEmailOtp: (email: string, token: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue>({
  session: null,
  initializing: true,
  signInWithEmail: async () => ({}),
  verifyEmailOtp: async () => ({}),
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

/** Deep link the magic-link redirects back to (e.g. friendsmap://). */
export const redirectTo = Linking.createURL('/');

/**
 * Supabase returns the session tokens in the URL fragment (#access_token=...)
 * or query (?error_code=...) of the redirect deep link. Parse them and
 * establish the session.
 */
export async function createSessionFromUrl(url: string): Promise<Session | null> {
  const fragment = url.includes('#') ? url.split('#')[1] : '';
  const query = url.includes('?') ? url.split('?')[1].split('#')[0] : '';
  const params = new URLSearchParams(fragment || query);

  const errorCode = params.get('error_code') ?? params.get('error');
  if (errorCode) {
    throw new Error(params.get('error_description') ?? errorCode);
  }

  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (!access_token || !refresh_token) {
    return null;
  }

  const { data, error } = await supabase.auth.setSession({ access_token, refresh_token });
  if (error) throw error;
  return data.session;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);
  const url = Linking.useURL();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setInitializing(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  // Handle the magic-link deep link when the app is opened via the email link.
  useEffect(() => {
    if (!url) return;
    createSessionFromUrl(url).catch((e) => console.warn('[auth] magic-link error:', e));
  }, [url]);

  // Register this device for push once signed in (no-ops in Expo Go / simulators).
  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;
    registerPushToken(uid).catch((e) => console.warn('[push] register error:', e));
  }, [session?.user.id]);

  const value: AuthContextValue = {
    session,
    initializing,
    async signInWithEmail(email) {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: redirectTo, shouldCreateUser: true },
      });
      return { error: error?.message };
    },
    async verifyEmailOtp(email, token) {
      const { error } = await supabase.auth.verifyOtp({
        email,
        token: token.trim(),
        type: 'email',
      });
      return { error: error?.message };
    },
    async signOut() {
      await supabase.auth.signOut();
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

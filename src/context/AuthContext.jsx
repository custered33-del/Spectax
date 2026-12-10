import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase.js';
import { ensureLocalUser } from '../lib/api/localApi.js';

/**
 * Auth modes
 *  • supabase — email/password, Google, or Guest (Supabase anonymous sign-in)
 *  • local    — Demo Mode (no keys yet) or Guest fallback when anonymous
 *               sign-ins are disabled; everything lives on this device.
 */
const AuthContext = createContext(null);
const LOCAL_USER_KEY = 'spectax:local-user';
const APP_URL = () => new URL(import.meta.env.BASE_URL, window.location.origin).href;

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', mode: null, user: null, profile: null, notice: null });
  const modeRef = useRef(null);

  const enterLocal = useCallback((opts = {}) => {
    const profile = ensureLocalUser(opts);
    localStorage.setItem(LOCAL_USER_KEY, profile.id);
    modeRef.current = 'local';
    setState({
      status: 'ready',
      mode: 'local',
      user: { id: profile.id, email: null, isGuest: profile.is_guest },
      profile,
      notice: opts.notice ?? null,
    });
  }, []);

  const enterSupabase = useCallback(async (authUser) => {
    let profile = null;
    // The profile row is created by the on_auth_user_created trigger; retry briefly just in case.
    for (let i = 0; i < 3 && !profile; i++) {
      const { data } = await supabase.from('profiles').select('*').eq('id', authUser.id).maybeSingle();
      profile = data;
      if (!profile) await new Promise((r) => setTimeout(r, 400));
    }
    modeRef.current = 'supabase';
    localStorage.removeItem(LOCAL_USER_KEY);
    setState({
      status: 'ready',
      mode: 'supabase',
      user: { id: authUser.id, email: authUser.email ?? null, isGuest: Boolean(authUser.is_anonymous) },
      profile: profile ?? { id: authUser.id, username: 'you', display_name: 'You', is_guest: Boolean(authUser.is_anonymous) },
      notice: null,
    });
  }, []);

  const signedOut = useCallback(() => {
    modeRef.current = null;
    setState({ status: 'signedOut', mode: null, user: null, profile: null, notice: null });
  }, []);

  // ── Boot ─────────────────────────────────────────────────
  useEffect(() => {
    let sub;
    (async () => {
      const localId = localStorage.getItem(LOCAL_USER_KEY);
      if (!isSupabaseConfigured) {
        localId ? enterLocal({ id: localId }) : signedOut();
        return;
      }
      const { data } = await supabase.auth.getSession();
      if (data.session) await enterSupabase(data.session.user);
      else if (localId) enterLocal({ id: localId });
      else signedOut();

      sub = supabase.auth.onAuthStateChange((event, session) => {
        // Defer: calling Supabase inside this callback can deadlock the auth lock.
        setTimeout(() => {
          if (event === 'SIGNED_OUT' && modeRef.current === 'supabase') signedOut();
          else if (session && ['SIGNED_IN', 'USER_UPDATED'].includes(event)) enterSupabase(session.user);
        }, 0);
      }).data.subscription;
    })();
    return () => sub?.unsubscribe();
  }, [enterLocal, enterSupabase, signedOut]);

  // ── Actions ──────────────────────────────────────────────
  const actions = useMemo(
    () => ({
      async signInWithEmail(email, password) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      },

      async signUpWithEmail(email, password, username) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { username }, emailRedirectTo: APP_URL() },
        });
        if (error) throw error;
        return { needsConfirmation: !data.session };
      },

      async signInWithGoogle() {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: APP_URL() },
        });
        if (error) throw error;
      },

      /** Guest Mode: Supabase anonymous user if enabled, otherwise on-device. */
      async continueAsGuest(username) {
        if (!isSupabaseConfigured) return enterLocal({ username: username || undefined });
        const { error } = await supabase.auth.signInAnonymously();
        if (error) {
          enterLocal({
            notice: 'Guest Mode is on-device only. Enable Anonymous Sign-Ins in Supabase to sync guests.',
          });
        }
      },

      /** Guest → permanent account (email link; Google needs Manual Linking enabled). */
      async linkEmail(email) {
        const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: APP_URL() });
        if (error) throw error;
      },
      async linkGoogle() {
        const { error } = await supabase.auth.linkIdentity({
          provider: 'google',
          options: { redirectTo: APP_URL() },
        });
        if (error) throw error;
      },
      async setPassword(password) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
      },

      async signOut() {
        if (modeRef.current === 'supabase') await supabase.auth.signOut();
        localStorage.removeItem(LOCAL_USER_KEY);
        signedOut();
      },

      setProfile(profile) {
        setState((s) => ({ ...s, profile }));
      },

      dismissNotice() {
        setState((s) => ({ ...s, notice: null }));
      },
    }),
    [enterLocal, signedOut],
  );

  const value = useMemo(() => ({ ...state, isSupabaseConfigured, ...actions }), [state, actions]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase.js';
import { ensureLocalUser, exportLocal } from '../lib/api/localApi.js';
import { cloudApi } from '../lib/api/cloudApi.js';
import { cloud, cloudEnabled, loadSession, saveSession, stretch, thisDevice } from '../lib/cloud.js';

/**
 * Auth modes
 *  • cloud    — a Spectax account on the Spectax server (username + password, or a
 *               device linked with a code). Synced across all your devices.
 *  • supabase — email/password, Google, or Guest (Supabase anonymous sign-in)
 *  • local    — on-device Guest; everything lives on this device.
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

  const enterCloud = useCallback((session, notice = null) => {
    cloudApi.reset();
    modeRef.current = 'cloud';
    setState({
      status: 'ready',
      mode: 'cloud',
      user: { id: session.profile.id, email: null, isGuest: false },
      profile: session.profile,
      notice,
    });
  }, []);

  /** Signed in: keep the session, bring a guest's on-device activity along, open the app. */
  const signedIn = useCallback(
    async (session) => {
      saveSession(session);
      const guestId = localStorage.getItem(LOCAL_USER_KEY);
      let notice = `Signed in as @${session.profile.username}`;
      if (guestId) {
        try {
          const { items, creators } = await exportLocal(guestId);
          if (items.length || creators.length) {
            await cloud('import_local', { items, creators }, { token: session.token });
            notice = `Signed in. Your Plus, Saves and Secores from this device came with you.`;
          }
          localStorage.removeItem(LOCAL_USER_KEY);
        } catch {
          /* keep them on the device; nothing lost */
        }
      }
      enterCloud(session, notice);
    },
    [enterCloud],
  );

  const signedOut = useCallback((authView = 'home') => {
    modeRef.current = null;
    setState({ status: 'signedOut', mode: null, user: null, profile: null, notice: null, authView });
  }, []);

  // ── Boot ─────────────────────────────────────────────────
  useEffect(() => {
    let sub;
    (async () => {
      const localId = localStorage.getItem(LOCAL_USER_KEY);
      // A Spectax account: open straight away, then check the session is still good
      const session = cloudEnabled ? loadSession() : null;
      if (session) {
        enterCloud(session);
        cloud('me', {}, { token: session.token })
          .then(({ profile }) => {
            saveSession({ ...session, profile });
            setState((s) => (s.mode === 'cloud' ? { ...s, profile } : s));
          })
          .catch((err) => {
            if (err.status !== 401) return; // offline: keep going
            saveSession(null);
            modeRef.current = null;
            setState({ status: 'signedOut', mode: null, user: null, profile: null, notice: 'You were signed out on this device. Sign in again.', authView: 'signin' });
          });
        return;
      }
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
  }, [enterLocal, enterSupabase, enterCloud, signedOut]);

  // Signed out from another device while open here
  useEffect(() => {
    const onOut = () => {
      if (modeRef.current !== 'cloud') return;
      saveSession(null);
      cloudApi.reset();
      modeRef.current = null;
      setState({ status: 'signedOut', mode: null, user: null, profile: null, notice: 'This device was signed out. Sign in again.', authView: 'signin' });
    };
    window.addEventListener('spectax:signed-out', onOut);
    return () => window.removeEventListener('spectax:signed-out', onOut);
  }, []);

  // ── Actions ──────────────────────────────────────────────
  const actions = useMemo(
    () => ({
      // ── Spectax accounts ──
      async createAccount({ username, password, name }) {
        const u = username.trim().toLowerCase();
        const pass = await stretch(u, password);
        const r = await cloud('signup', { username: u, name: name?.trim() || u, pass, ...thisDevice() }, { token: null });
        await signedIn(r);
      },
      async signIn({ username, password }) {
        const u = username.trim().toLowerCase().replace(/^@/, '');
        const pass = await stretch(u, password);
        const r = await cloud('login', { username: u, pass, ...thisDevice() }, { token: null });
        await signedIn(r);
      },
      /** This device shows a code; a signed-in device approves it. → { code, poll, expires_at } */
      startLink() {
        return cloud('link_start', thisDevice(), { token: null });
      },
      /** → true once approved (and signed in), false while waiting. Throws when the code ran out. */
      async checkLink({ code, poll }) {
        const r = await cloud('link_poll', { code, poll }, { token: null });
        if (r.pending) return false;
        await signedIn(r);
        return true;
      },
      /** From a signed-in device: let the device showing `code` in. → { device, kind } */
      approveLink(code) {
        return cloud('link_approve', { code });
      },
      listDevices() {
        return cloud('devices').then((r) => r.devices);
      },
      removeDevice(id) {
        return cloud('device_remove', { id });
      },
      async changePassword(oldPassword, newPassword) {
        const u = state.profile?.username || '';
        await cloud('password', { old: await stretch(u, oldPassword), pass: await stretch(u, newPassword) });
      },
      async deleteAccount(password) {
        await cloud('delete_account', { pass: await stretch(state.profile?.username || '', password) });
        saveSession(null);
        cloudApi.reset();
        signedOut();
      },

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
        // Back to the same on-device guest if there is one (after looking at the account screen)
        const id = localStorage.getItem(LOCAL_USER_KEY);
        if (id && !username) return enterLocal({ id });
        if (!isSupabaseConfigured || cloudEnabled) return enterLocal({ username: username || undefined });
        const { error } = await supabase.auth.signInAnonymously();
        if (error) {
          enterLocal({
            notice: 'Couldn’t reach Spectax accounts, so you’re watching on this device for now.',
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

      /** A guest wants an account: open the account screen, keeping their on-device activity to bring along. */
      openAccounts(view = 'signup') {
        signedOut(view);
      },

      async signOut() {
        if (modeRef.current === 'cloud') {
          await cloud('logout').catch(() => {});
          saveSession(null);
          cloudApi.reset();
        }
        if (modeRef.current === 'supabase') await supabase.auth.signOut();
        localStorage.removeItem(LOCAL_USER_KEY);
        signedOut();
      },

      setProfile(profile) {
        setState((s) => ({ ...s, profile }));
        const session = loadSession();
        if (modeRef.current === 'cloud' && session) saveSession({ ...session, profile });
      },

      dismissNotice() {
        setState((s) => ({ ...s, notice: null }));
      },
    }),
    [enterLocal, signedOut, signedIn, state.profile?.username],
  );

  const value = useMemo(() => ({ ...state, isSupabaseConfigured, cloudEnabled, ...actions }), [state, actions]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

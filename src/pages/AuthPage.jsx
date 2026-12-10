import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { GoogleIcon, Logo, PlusIcon, SaveIcon, IssIcon } from '../components/icons.jsx';

/** Welcome: Google, email/password, or instant Guest Mode. */
export default function AuthPage() {
  const auth = useAuth();
  const configured = auth.isSupabaseConfigured;
  const [view, setView] = useState('signin'); // signin | signup
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const run = (key, fn) => async (e) => {
    e?.preventDefault();
    setBusy(key);
    setError('');
    setInfo('');
    try {
      await fn();
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(null);
    }
  };

  const submitEmail = run('email', async () => {
    if (view === 'signin') await auth.signInWithEmail(email, password);
    else {
      const uname = username.trim().toLowerCase();
      if (uname && !/^[a-z0-9_]{3,24}$/.test(uname)) throw new Error('Username: 3–24 lowercase letters, numbers or _');
      const { needsConfirmation } = await auth.signUpWithEmail(email, password, uname || undefined);
      if (needsConfirmation) setInfo('Check your inbox to confirm your email, then sign in.');
    }
  });

  const field =
    'h-12 w-full rounded-2xl bg-surface px-4 text-sm outline-none placeholder:text-faint hairline focus:border-white/25';

  return (
    <div className="flex h-full flex-col overflow-y-auto px-7 pt-safe pb-safe no-scrollbar">
      <div className="flex flex-1 flex-col justify-center py-10">
        <div className="mb-10 space-y-5">
          <Logo size={52} />
          <div className="space-y-2">
            <h1 className="text-[34px] font-semibold leading-none tracking-tight">Spectax</h1>
            <p className="max-w-72 text-[15px] leading-snug text-dim">
              TikTok, YouTube and Twitch in one ad-free For You.
            </p>
          </div>
          <div className="flex gap-2 text-white/80" aria-hidden>
            {[PlusIcon, SaveIcon, IssIcon].map((I, i) => (
              <span key={i} className="grid size-9 place-items-center rounded-full hairline">
                <I size={16} strokeWidth={2.2} />
              </span>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            onClick={run('guest', () => auth.continueAsGuest(configured ? undefined : username.trim()))}
            disabled={Boolean(busy)}
            className="h-12 w-full rounded-full bg-white text-sm font-semibold text-black transition-transform active:scale-[0.98] disabled:opacity-50"
          >
            {busy === 'guest' ? 'Opening…' : 'Start watching as Guest'}
          </button>

          {configured ? (
            <>
              <button
                type="button"
                onClick={run('google', auth.signInWithGoogle)}
                disabled={Boolean(busy)}
                className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full bg-surface text-sm font-semibold hairline disabled:opacity-50"
              >
                <GoogleIcon /> Continue with Google
              </button>

              <div className="flex items-center gap-3 py-2 text-[11px] uppercase tracking-[0.16em] text-faint">
                <span className="h-px flex-1 bg-line" /> or email <span className="h-px flex-1 bg-line" />
              </div>

              <form onSubmit={submitEmail} className="space-y-3">
                {view === 'signup' && (
                  <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username (optional)" aria-label="Username" autoComplete="username" className={field} />
                )}
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" aria-label="Email" autoComplete="email" className={field} />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  aria-label="Password"
                  autoComplete={view === 'signin' ? 'current-password' : 'new-password'}
                  className={field}
                />
                <button type="submit" disabled={Boolean(busy)} className="h-12 w-full rounded-full text-sm font-semibold hairline disabled:opacity-50">
                  {busy === 'email' ? '…' : view === 'signin' ? 'Sign in' : 'Create account'}
                </button>
              </form>
              <button
                type="button"
                onClick={() => setView(view === 'signin' ? 'signup' : 'signin')}
                className="w-full pt-1 text-center text-xs text-dim"
              >
                {view === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}
              </button>
            </>
          ) : (
            <div className="space-y-3 pt-2">
              <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Pick a name (optional)" aria-label="Name" className={field} />
              <p className="rounded-2xl bg-surface px-4 py-3 text-xs leading-relaxed text-dim hairline">
                <span className="font-semibold text-white">Demo Mode.</span> No Supabase keys found, so Spectax runs on
                this device with 15 starter videos and a few demo friends. Add your keys to <code>.env.local</code> to
                enable accounts, Google login and sync.
              </p>
            </div>
          )}

          {error && <p className="text-center text-xs text-red-300">{error}</p>}
          {info && <p className="text-center text-xs text-white/80">{info}</p>}
        </div>
      </div>
      <p className="pb-4 text-center text-[11px] leading-relaxed text-faint">
        Videos play through official YouTube, TikTok and Twitch embeds.
      </p>
    </div>
  );
}

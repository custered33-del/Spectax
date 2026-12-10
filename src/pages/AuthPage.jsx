import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { GoogleIcon, Logo } from '../components/icons.jsx';
import { loadCatalog } from '../lib/catalog.js';

/** A slow, endless wall of real Shorts behind the welcome screen. */
function Mosaic() {
  const [thumbs, setThumbs] = useState([]);
  useEffect(() => {
    let alive = true;
    loadCatalog().then(({ videos }) => {
      if (!alive) return;
      const shorts = videos.filter((v) => v.format === 'short' && v.thumbnail_url);
      for (let i = shorts.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shorts[i], shorts[j]] = [shorts[j], shorts[i]];
      }
      setThumbs(shorts.slice(0, 18).map((v) => v.thumbnail_url));
    });
    return () => {
      alive = false;
    };
  }, []);
  if (thumbs.length < 9) return null;
  const cols = [0, 1, 2].map((c) => thumbs.filter((_, i) => i % 3 === c));
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-55" aria-hidden>
      <div className="absolute -inset-x-6 -top-10 flex gap-2.5">
        {cols.map((col, c) => (
          <div key={c} className="flex flex-1 flex-col gap-2.5 animate-drift" style={{ animationDelay: `${c * -9}s`, animationDuration: `${38 + c * 6}s` }}>
            {[...col, ...col].map((src, i) => (
              <img
                key={i}
                src={src}
                alt=""
                draggable={false}
                onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
                className="aspect-[9/16] w-full rounded-2xl bg-surface object-cover"
              />
            ))}
          </div>
        ))}
      </div>
      <div className="absolute inset-0 bg-gradient-to-b from-ink/30 via-ink/70 to-ink" />
    </div>
  );
}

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
    <div className="relative h-full">
      <Mosaic />
      <div className="relative flex h-full flex-col overflow-y-auto px-7 pt-safe pb-safe no-scrollbar">
      <div className="flex flex-1 flex-col justify-end py-10">
        <div className="mb-9 space-y-4">
          <Logo size={48} />
          <div className="space-y-2.5">
            <h1 className="text-[40px] font-bold leading-none tracking-tight">Spectax</h1>
            <p className="max-w-72 text-[16px] leading-snug text-white/70">
              YouTube Shorts, TikTok, YouTube and Twitch. One feed, zero ads.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            onClick={run('guest', () => auth.continueAsGuest())}
            disabled={Boolean(busy)}
            className="h-[52px] w-full rounded-full bg-white text-[15px] font-semibold text-black shadow-[0_8px_30px_rgba(255,255,255,0.12)] transition-transform active:scale-[0.98] disabled:opacity-50"
          >
            {busy === 'guest' ? 'Opening…' : 'Start watching'}
          </button>

          {configured ? (
            <>
              <button
                type="button"
                onClick={run('google', auth.signInWithGoogle)}
                disabled={Boolean(busy)}
                className="glass flex h-12 w-full items-center justify-center gap-2.5 rounded-full text-sm font-semibold hairline disabled:opacity-50"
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
            <p className="pt-1 text-center text-xs text-dim">No account needed. Your likes and Saves stay on this device.</p>
          )}

          {error && <p className="text-center text-xs text-red-300">{error}</p>}
          {info && <p className="text-center text-xs text-white/80">{info}</p>}
        </div>
      </div>
      <p className="pb-4 text-center text-[11px] leading-relaxed text-faint">
        Videos play through official YouTube, TikTok and Twitch embeds.
      </p>
      </div>
    </div>
  );
}

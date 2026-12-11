import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { GoogleIcon, Logo } from '../components/icons.jsx';
import { loadCatalog } from '../lib/catalog.js';

const COLORS = { tiktok: '#25F4EE', youtube: '#FF3B30', twitch: '#9146FF' };
const WORDS = ['TikToks', 'YouTube Shorts', 'YouTube videos', 'Twitch streams'];

/** Slow glowing colour clouds in the platforms' colours. */
function Aurora() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <div className="absolute -top-1/4 -left-1/3 size-[110%] rounded-full opacity-35 blur-[90px] animate-aurora" style={{ background: `radial-gradient(circle, ${COLORS.tiktok} 0%, transparent 60%)` }} />
      <div className="absolute top-1/4 -right-1/2 size-[120%] rounded-full opacity-30 blur-[100px] animate-aurora" style={{ background: `radial-gradient(circle, ${COLORS.youtube} 0%, transparent 60%)`, animationDelay: '-6s', animationDuration: '22s' }} />
      <div className="absolute -bottom-1/3 left-0 size-[110%] rounded-full opacity-30 blur-[90px] animate-aurora" style={{ background: `radial-gradient(circle, ${COLORS.twitch} 0%, transparent 60%)`, animationDelay: '-11s', animationDuration: '26s' }} />
    </div>
  );
}

/** A tilted, endlessly moving wall of real videos from the catalog. */
function Wall({ columns = 4 }) {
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
      setThumbs(shorts.slice(0, 36).map((v) => v.thumbnail_url));
    });
    return () => {
      alive = false;
    };
  }, []);
  if (thumbs.length < 9) return null;
  const cols = Array.from({ length: columns }, (_, c) => thumbs.filter((_, i) => i % columns === c));
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden [perspective:900px]" aria-hidden>
      <div className="absolute -inset-x-[30%] -top-[20%] flex h-[150%] gap-3 opacity-60 [transform:rotateX(24deg)_rotateZ(-14deg)_scale(1.05)] [transform-origin:50%_30%]">
        {cols.map((col, c) => (
          <div
            key={c}
            className="flex flex-1 flex-col gap-3 animate-drift"
            style={{ animationDuration: `${34 + c * 7}s`, animationDirection: c % 2 ? 'reverse' : 'normal', animationDelay: `${c * -8}s` }}
          >
            {[...col, ...col].map((src, i) => (
              <img
                key={i}
                src={src}
                alt=""
                draggable={false}
                onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
                className="aspect-[9/16] w-full rounded-[18px] bg-surface object-cover shadow-2xl ring-1 ring-white/10"
              />
            ))}
          </div>
        ))}
      </div>
      {columns > 4 ? (
        <>
          <div className="absolute inset-0 bg-ink/45" />
          <div className="absolute inset-y-0 left-0 w-[60%] bg-gradient-to-r from-ink via-ink/85 to-transparent" />
        </>
      ) : (
        <>
          <div className="absolute inset-0 bg-gradient-to-b from-ink/20 via-ink/55 to-ink" />
          <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-ink via-ink/90 to-transparent" />
        </>
      )}
    </div>
  );
}

/** "All your ___ in one feed": the word changes every couple of seconds. */
function CyclingWord() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % WORDS.length), 2200);
    return () => clearInterval(t);
  }, []);
  const color = [COLORS.tiktok, COLORS.youtube, '#ff8a80', COLORS.twitch][i];
  return (
    <span key={i} className="inline-block animate-rise font-semibold" style={{ color }}>
      {WORDS[i]}
    </span>
  );
}

const field =
  'h-12 w-full rounded-2xl bg-white/[0.06] px-4 text-[15px] outline-none backdrop-blur placeholder:text-faint ring-1 ring-white/10 focus:ring-white/30';

/** Shown on a new device: a code to type on a device that's already signed in. */
function LinkCode({ onBack }) {
  const auth = useAuth();
  const [link, setLink] = useState(null);
  const [left, setLeft] = useState(0);
  const [error, setError] = useState('');
  const timer = useRef(null);

  const start = async () => {
    setError('');
    setLink(null);
    try {
      setLink(await auth.startLink());
    } catch (err) {
      setError(err.message);
    }
  };
  useEffect(() => {
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wait for the other device to approve it
  useEffect(() => {
    if (!link) return undefined;
    let stopped = false;
    const tick = async () => {
      setLeft(Math.max(0, Math.round((Date.parse(link.expires_at) - Date.now()) / 1000)));
      try {
        await auth.checkLink(link);
      } catch (err) {
        if (!stopped && err.status === 410) {
          setLink(null);
          setError('That code ran out.');
          return;
        }
      }
      if (!stopped) timer.current = setTimeout(tick, 2500);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  return (
    <div className="space-y-5 text-center animate-rise">
      <p className="text-sm text-white/75">On a phone or computer that’s signed in, open</p>
      <p className="text-sm font-semibold">Spectax → Profile → Link a device</p>
      <p className="text-sm text-white/75">and type this code:</p>
      {link ? (
        <div aria-label={`Your code is ${link.code.split('').join(' ')}`} className="flex justify-center gap-2" data-testid="link-code">
          {link.code.split('').map((ch, i) => (
            <span key={i} className="grid h-14 w-11 place-items-center rounded-xl bg-white/10 text-2xl font-bold tracking-tight ring-1 ring-white/15 backdrop-blur">
              {ch}
            </span>
          ))}
        </div>
      ) : (
        !error && <div className="mx-auto h-14 w-72 animate-pulse rounded-xl bg-white/10" />
      )}
      {link && (
        <p className="text-xs text-dim">
          Waiting for the other device… {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} left
        </p>
      )}
      {error && (
        <div className="space-y-3">
          <p className="text-xs text-red-300">{error}</p>
          <button type="button" onClick={start} className="h-11 rounded-full bg-white px-5 text-sm font-semibold text-black">
            Get a new code
          </button>
        </div>
      )}
      <button type="button" onClick={onBack} className="text-xs text-dim">
        Back
      </button>
    </div>
  );
}

/** The opening page: a moving wall of videos, and the ways in. */
export default function AuthPage() {
  const auth = useAuth();
  const { wide } = useUI();
  const accounts = auth.cloudEnabled;
  const supabase = !accounts && auth.isSupabaseConfigured;
  const [view, setView] = useState(() => (accounts && auth.authView) || 'home'); // home | signup | signin | link | email
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const go = (v) => {
    setView(v);
    setError('');
    setInfo('');
  };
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

  const submitAccount = run('account', async () => {
    const u = username.trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9_]{3,20}$/.test(u)) throw new Error('Usernames are 3–20 letters, numbers or _');
    if (view === 'signup') {
      if (password.length < 8) throw new Error('Use at least 8 characters for your password');
      await auth.createAccount({ username: u, password, name });
    } else await auth.signIn({ username: u, password });
  });

  const submitEmail = run('email', async () => {
    const { needsConfirmation } = await auth.signUpWithEmail(email, password);
    if (needsConfirmation) setInfo('Check your inbox to confirm your email, then sign in.');
  });

  return (
    <div className="relative h-full overflow-hidden bg-ink">
      <Aurora />
      <Wall columns={wide ? 7 : 4} />
      <div className={`relative z-10 flex h-full flex-col overflow-y-auto px-7 pt-safe pb-safe no-scrollbar ${wide ? 'max-w-[480px] ml-[6vw]' : ''}`}>
        <div className="flex flex-1 flex-col justify-end py-8">
          {/* Brand */}
          <div className="mb-8 space-y-5">
            <div className="inline-block animate-rise">
              <div className="relative rounded-[22px] animate-glow">
                <div className="relative overflow-hidden rounded-[22px]">
                  <Logo size={64} />
                  <span className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/70 to-transparent mix-blend-overlay animate-shine" />
                </div>
              </div>
            </div>
            <div className="space-y-3">
              <h1
                className="animate-rise bg-gradient-to-r from-white via-white to-white/60 bg-clip-text text-[54px] leading-[0.95] font-black tracking-[-0.04em] text-transparent"
                style={{ animationDelay: '80ms' }}
              >
                Spectax
              </h1>
              <p className="max-w-80 animate-rise text-[17px] leading-snug text-white/75" style={{ animationDelay: '160ms' }}>
                All your <CyclingWord /> in one feed. No ads, ever.
              </p>
              <div className="flex animate-rise gap-2 pt-1" style={{ animationDelay: '240ms' }}>
                {[
                  ['TikTok', COLORS.tiktok],
                  ['YouTube', COLORS.youtube],
                  ['Twitch', COLORS.twitch],
                ].map(([label, color]) => (
                  <span key={label} className="flex items-center gap-1.5 rounded-full bg-white/[0.07] px-3 py-1 text-[11px] font-semibold text-white/80 ring-1 ring-white/10 backdrop-blur">
                    <span className="size-1.5 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
                    {label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Ways in */}
          <div className="animate-rise space-y-3" style={{ animationDelay: '320ms' }}>
            {view === 'home' && (
              <>
                <button
                  type="button"
                  onClick={run('guest', () => auth.continueAsGuest())}
                  disabled={Boolean(busy)}
                  className="relative h-[54px] w-full overflow-hidden rounded-full bg-white text-[15px] font-bold text-black shadow-[0_10px_40px_rgba(255,255,255,0.18)] transition-transform active:scale-[0.98] disabled:opacity-50"
                >
                  {busy === 'guest' ? 'Opening…' : 'Start watching'}
                  <span className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-black/10 to-transparent animate-shine" />
                </button>
                {accounts && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <button type="button" onClick={() => go('signup')} className="h-12 rounded-full bg-white/[0.08] text-sm font-semibold ring-1 ring-white/15 backdrop-blur active:scale-[0.98]">
                        Create account
                      </button>
                      <button type="button" onClick={() => go('signin')} className="h-12 rounded-full bg-white/[0.08] text-sm font-semibold ring-1 ring-white/15 backdrop-blur active:scale-[0.98]">
                        Sign in
                      </button>
                    </div>
                    <button type="button" onClick={() => go('link')} className="flex w-full items-center justify-center gap-2 pt-1 text-xs font-medium text-white/60">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                        <rect x="2.5" y="4" width="19" height="13" rx="2" />
                        <path d="M8 20h8" />
                      </svg>
                      On a TV or new device? Link it with a code
                    </button>
                  </>
                )}
                {supabase && (
                  <>
                    <button type="button" onClick={run('google', auth.signInWithGoogle)} disabled={Boolean(busy)} className="glass flex h-12 w-full items-center justify-center gap-2.5 rounded-full text-sm font-semibold hairline disabled:opacity-50">
                      <GoogleIcon /> Continue with Google
                    </button>
                    <button type="button" onClick={() => go('email')} className="w-full pt-1 text-center text-xs text-dim">
                      Use email instead
                    </button>
                  </>
                )}
                {!accounts && !supabase && <p className="pt-1 text-center text-xs text-dim">No account needed. Your likes and Saves stay on this device.</p>}
              </>
            )}

            {(view === 'signup' || view === 'signin') && (
              <form onSubmit={submitAccount} className="space-y-3 animate-rise">
                <h2 className="pb-1 text-lg font-semibold">{view === 'signup' ? 'Create your account' : 'Welcome back'}</h2>
                <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" aria-label="Username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={field} />
                {view === 'signup' && (
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name (optional)" aria-label="Your name" autoComplete="nickname" className={field} />
                )}
                <div className="relative">
                  <input
                    type={show ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    aria-label="Password"
                    autoComplete={view === 'signin' ? 'current-password' : 'new-password'}
                    className={`${field} pr-16`}
                  />
                  <button type="button" onClick={() => setShow((s) => !s)} className="absolute top-1/2 right-3 -translate-y-1/2 px-2 text-xs font-semibold text-dim">
                    {show ? 'Hide' : 'Show'}
                  </button>
                </div>
                <button type="submit" disabled={Boolean(busy)} className="h-12 w-full rounded-full bg-white text-sm font-bold text-black disabled:opacity-60">
                  {busy === 'account' ? 'One moment…' : view === 'signup' ? 'Create account' : 'Sign in'}
                </button>
                <p className="text-center text-xs text-dim">
                  {view === 'signup' ? 'Your Plus, Saves and friends follow you to every device.' : 'Same account on your phone, TV and computer.'}
                </p>
                <div className="flex justify-between pt-1 text-xs">
                  <button type="button" onClick={() => go('home')} className="text-dim">
                    Back
                  </button>
                  <button type="button" onClick={() => go(view === 'signup' ? 'signin' : 'signup')} className="font-semibold text-white/80">
                    {view === 'signup' ? 'I have an account' : 'Create an account'}
                  </button>
                </div>
              </form>
            )}

            {view === 'link' && <LinkCode onBack={() => go('home')} />}

            {view === 'email' && (
              <form onSubmit={submitEmail} className="space-y-3 animate-rise">
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" aria-label="Email" autoComplete="email" className={field} />
                <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" aria-label="Password" className={field} />
                <button type="submit" disabled={Boolean(busy)} className="h-12 w-full rounded-full bg-white text-sm font-semibold text-black disabled:opacity-50">
                  {busy === 'email' ? '…' : 'Create account'}
                </button>
                <button type="button" onClick={run('email-in', () => auth.signInWithEmail(email, password))} className="w-full text-center text-xs text-dim">
                  Sign in instead
                </button>
                <button type="button" onClick={() => go('home')} className="w-full text-center text-xs text-dim">
                  Back
                </button>
              </form>
            )}

            {error && <p role="alert" className="text-center text-xs text-red-300">{error}</p>}
            {info && <p className="text-center text-xs text-white/80">{info}</p>}
          </div>
        </div>
        <p className="pb-4 text-center text-[11px] leading-relaxed text-faint">Videos play through official YouTube, TikTok and Twitch players.</p>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useSpectax } from '../context/SpectaxContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import Avatar from '../components/Avatar.jsx';
import SecoreButton from '../components/SecoreButton.jsx';
import VideoSections from '../components/VideoSections.jsx';
import BottomSheet from '../components/BottomSheet.jsx';
import DevicesSheet, { DeviceIcon } from '../components/DevicesSheet.jsx';
import GetApps from '../components/GetApps.jsx';
import { AddOnConnux, ConnuxLinkRow } from '../components/ConnuxLink.jsx';
import ChooseSources from '../components/ChooseSources.jsx';
import { PersonRow } from './FriendsFeed.jsx';
import { BackIcon, MoreIcon, SaveIcon, IssIcon, SearchIcon, GoogleIcon } from '../components/icons.jsx';
import { resetLocalDb } from '../lib/api/localApi.js';
import { creatorKey } from '../lib/platforms.js';

/**
 * Profile — Saved (×) · Reposted (=) · Secores · Friends.
 * /profile is you; /u/:username is anyone else (Saved stays private).
 */
export default function ProfilePage() {
  const { username } = useParams();
  const navigate = useNavigate();
  const auth = useAuth();
  const { ready, api, uid, mine, videosById, secores, friends } = useSpectax();
  const own = !username || username === auth.profile?.username;

  const [profile, setProfile] = useState(own ? auth.profile : null);
  const [notFound, setNotFound] = useState(false);
  const [social, setSocial] = useState({ secoring: [], secoredBy: [], creators: [], friends: [] });
  const [reposts, setReposts] = useState([]);
  const [tab, setTab] = useState(own ? 'saved' : 'reposted');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);

  useEffect(() => {
    setTab(own ? 'saved' : 'reposted');
    setNotFound(false);
    if (own) setProfile(auth.profile);
    else
      api
        .getProfile({ username })
        .then((p) => (p ? setProfile(p) : setNotFound(true)))
        .catch(() => setNotFound(true));
  }, [own, username, api, auth.profile]);

  const pid = profile?.id;
  useEffect(() => {
    if (!pid || !ready) return;
    let alive = true;
    api.getSocial(pid).then((s) => alive && setSocial(s)).catch(() => {});
    api.getUserReposts(pid).then((r) => alive && setReposts(r)).catch(() => {});
    return () => {
      alive = false;
    };
    // own Iss / Secore changes should refresh the lists
  }, [pid, ready, api, mine.iss, secores, friends.length]);

  const saved = useMemo(
    () =>
      [...mine.save]
        .map((id) => videosById.get(id))
        .filter(Boolean)
        .sort((a, b) => new Date(mine.at[`save:${b.id}`] || 0) - new Date(mine.at[`save:${a.id}`] || 0)),
    [mine, videosById],
  );

  if (notFound) {
    return (
      <div className="grid h-full place-items-center text-center">
        <div className="space-y-3">
          <p className="text-sm font-medium">No one goes by @{username} yet.</p>
          <button type="button" onClick={() => navigate(-1)} className="text-xs text-dim underline">
            Go back
          </button>
        </div>
      </div>
    );
  }

  const tabs = [
    ...(own ? [{ id: 'saved', label: 'Saved', Icon: SaveIcon, count: saved.length }] : []),
    { id: 'reposted', label: 'Reposted', Icon: IssIcon, count: reposts.length },
    { id: 'secores', label: 'Secores', count: social.secoring.length + social.creators.length },
    { id: 'friends', label: 'Friends', count: social.friends.length },
  ];
  const theySecoreMe = !own && social.secoring.some((p) => p.id === uid);

  return (
    <div className="h-full overflow-y-auto pb-nav no-scrollbar">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-ink/85 px-2 pt-safe backdrop-blur-xl">
        {own ? (
          <span className="px-3 text-sm font-semibold">Profile</span>
        ) : (
          <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="grid size-11 place-items-center">
            <BackIcon />
          </button>
        )}
        {own && (
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
            className="grid size-11 place-items-center rounded-full text-white/80"
          >
            <MoreIcon />
          </button>
        )}
      </header>

      {profile && (
        <section className="flex flex-col items-center px-6 pt-2 pb-5 text-center">
          <Avatar profile={profile} size={84} />
          <h1 className="mt-3 text-lg font-semibold">{profile.display_name || profile.username}</h1>
          <p className="text-sm text-dim">@{profile.username}</p>
          <div className="mt-2 flex gap-2">
            {profile.is_guest && <Badge>Guest</Badge>}
            {own && auth.mode === 'local' && <Badge>On this device</Badge>}
            {own && auth.mode === 'cloud' && <Badge>Synced</Badge>}
            {theySecoreMe && <Badge>Secores you</Badge>}
          </div>
          {profile.bio && <p className="mt-3 max-w-72 text-sm leading-relaxed text-white/80">{profile.bio}</p>}

          <dl className="mt-5 grid w-full grid-cols-3 rounded-2xl bg-surface py-3 hairline">
            <Stat label="Secores" value={social.secoring.length + social.creators.length} onClick={() => setTab('secores')} />
            <Stat label="Secored by" value={social.secoredBy.length} onClick={() => setTab('friends')} />
            <Stat label="Friends" value={social.friends.length} onClick={() => setTab('friends')} />
          </dl>

          {!own && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <SecoreButton profile={profile} />
              {/* Only Friends get their Connux (the server leaves it out for everyone else) */}
              {profile.connux && <AddOnConnux connux={profile.connux} name={profile.display_name} />}
            </div>
          )}
          {own && profile.is_guest && auth.mode === 'supabase' && <GuestUpgrade />}
          {own && auth.mode === 'local' && auth.cloudEnabled && <MakeAccount />}
          {own && auth.mode === 'cloud' && (
            <button
              type="button"
              onClick={() => setDevicesOpen(true)}
              className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-surface text-sm font-semibold hairline"
            >
              <DeviceIcon kind="tv" size={18} /> Link a device
            </button>
          )}
          {own && auth.mode === 'cloud' && <ConnuxLinkRow uid={profile.id} username={profile.username} />}
        </section>
      )}

      <div className="sticky top-14 z-20 flex border-b border-line bg-ink/85 backdrop-blur-xl" role="tablist">
        {tabs.map(({ id, label, Icon, count }) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-semibold transition-colors ${
              tab === id ? 'border-white text-white' : 'border-transparent text-white/45'
            }`}
          >
            {Icon && <Icon size={14} strokeWidth={2.4} />}
            {label}
            {count > 0 && <span className="text-faint">{count}</span>}
          </button>
        ))}
      </div>

      <div className="p-3">
        {tab === 'saved' && (
          <VideoGrid videos={saved} empty="Tap × on any video to keep it here. Only you can see your Saved." />
        )}
        {tab === 'reposted' && (
          <VideoGrid
            videos={reposts.map((r) => r.video)}
            empty={own ? 'Tap = to Iss a video to your profile — your Friends will see it.' : 'No reposts yet.'}
          />
        )}
        {tab === 'secores' && <SecoresList social={social} own={own} />}
        {tab === 'friends' && <FriendsList social={social} own={own} />}
      </div>

      {own && (
        <SettingsSheet
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          onDevices={() => {
            setSettingsOpen(false);
            setDevicesOpen(true);
          }}
        />
      )}
      {own && auth.mode === 'cloud' && <DevicesSheet open={devicesOpen} onClose={() => setDevicesOpen(false)} />}
    </div>
  );
}

const Badge = ({ children }) => (
  <span className="rounded-full bg-surface px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim hairline">
    {children}
  </span>
);

const Stat = ({ label, value, onClick }) => (
  <button type="button" onClick={onClick} className="flex flex-col items-center gap-0.5">
    <dd className="text-base font-semibold">{value}</dd>
    <dt className="text-[11px] text-dim">{label}</dt>
  </button>
);

function VideoGrid({ videos, empty }) {
  if (!videos.length) return <p className="mx-auto max-w-64 px-4 py-14 text-center text-sm leading-relaxed text-dim">{empty}</p>;
  return (
    <div className="-m-3">
      <VideoSections videos={videos} layout="grid" />
    </div>
  );
}

function SecoresList({ social, own }) {
  if (!social.secoring.length && !social.creators.length)
    return (
      <p className="mx-auto max-w-64 px-4 py-14 text-center text-sm leading-relaxed text-dim">
        {own ? 'Secore creators from any video’s info drawer, and people from their profiles.' : 'Not Secoring anyone yet.'}
      </p>
    );
  return (
    <div className="space-y-6 px-1 pt-2">
      {social.secoring.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">People</h3>
          {social.secoring.map((p) => (
            <PersonRow key={p.id} profile={p} />
          ))}
        </section>
      )}
      {social.creators.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">Creators</h3>
          {social.creators.map((c) => (
            <div key={c} className="flex items-center gap-3">
              <Avatar profile={{ username: c }} size={40} />
              <p className="min-w-0 flex-1 truncate text-sm font-semibold">{c}</p>
              <SecoreButton creator={c} size="sm" />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function FriendsList({ social, own }) {
  const { api } = useSpectax();
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);

  useEffect(() => {
    if (!q.trim()) return setResults([]);
    const t = setTimeout(() => api.searchUsers(q).then(setResults).catch(() => setResults([])), 250);
    return () => clearTimeout(t);
  }, [q, api]);

  const pending = social.secoredBy.filter((p) => !social.friends.some((f) => f.id === p.id));

  return (
    <div className="space-y-6 px-1 pt-2">
      {own && (
        <label className="flex h-10 items-center gap-2 rounded-full bg-surface px-4 text-dim hairline focus-within:border-white/25">
          <SearchIcon />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find people on Spectax"
            aria-label="Find people"
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-faint"
          />
        </label>
      )}
      {results.length > 0 && (
        <section className="space-y-3">
          {results.map((p) => (
            <PersonRow key={p.id} profile={p} />
          ))}
        </section>
      )}
      <section className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">Friends · mutual Secores</h3>
        {social.friends.length ? (
          social.friends.map((p) => <PersonRow key={p.id} profile={p} />)
        ) : (
          <p className="text-sm text-dim">No Friends yet.</p>
        )}
      </section>
      {own && pending.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">Secores you</h3>
          {pending.map((p) => (
            <PersonRow key={p.id} profile={p} hint="Secore back to become Friends" />
          ))}
        </section>
      )}
    </div>
  );
}

/** A guest on this device: make an account to keep everything and use it everywhere. */
function MakeAccount() {
  const auth = useAuth();
  return (
    <div className="mt-5 w-full space-y-3 rounded-3xl bg-surface p-4 text-left hairline">
      <p className="text-sm font-semibold">Use Spectax on all your devices</p>
      <p className="text-xs leading-relaxed text-dim">
        Make a free account to add friends and watch on your TV and computer. Your Plus, Saves and Secores from this phone come with you.
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={() => auth.openAccounts('signup')} className="h-10 flex-1 rounded-full bg-white text-xs font-semibold text-black">
          Create account
        </button>
        <button type="button" onClick={() => auth.openAccounts('signin')} className="h-10 flex-1 rounded-full text-xs font-semibold hairline">
          Sign in
        </button>
      </div>
    </div>
  );
}

function GuestUpgrade() {
  const { linkEmail, linkGoogle } = useAuth();
  const { toast } = useUI();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await linkEmail(email);
      toast('Check your inbox to confirm — then set a password in Settings', { ms: 6000 });
    } catch (err) {
      toast(err.message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-5 w-full space-y-3 rounded-3xl bg-surface p-4 text-left hairline">
      <p className="text-sm font-semibold">Keep your Saved, Iss and Friends</p>
      <p className="text-xs leading-relaxed text-dim">You’re browsing as a Guest. Link an account to keep everything.</p>
      <button
        type="button"
        onClick={() => linkGoogle().catch((err) => toast(err.message, { tone: 'error' }))}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-white text-xs font-semibold text-black"
      >
        <GoogleIcon size={16} /> Link Google
      </button>
      <form onSubmit={submit} className="flex gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@email.com"
          className="h-10 min-w-0 flex-1 rounded-full bg-surface-2 px-4 text-sm outline-none hairline"
        />
        <button type="submit" disabled={busy} className="h-10 rounded-full px-4 text-xs font-semibold hairline disabled:opacity-40">
          Link email
        </button>
      </form>
    </div>
  );
}

function SettingsSheet({ open, onClose, onDevices }) {
  const auth = useAuth();
  const { api, uid, hiddenCreators, hideCreator, allVideos } = useSpectax();
  const { toast } = useUI();
  const [form, setForm] = useState({ username: '', display_name: '', bio: '' });
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && auth.profile)
      setForm({
        username: auth.profile.username || '',
        display_name: auth.profile.display_name || '',
        bio: auth.profile.bio || '',
      });
  }, [open, auth.profile]);

  const save = async (e) => {
    e.preventDefault();
    const username = form.username.trim().toLowerCase();
    const max = auth.mode === 'cloud' ? 20 : 24;
    if (!new RegExp(`^[a-z0-9_]{3,${max}}$`).test(username)) return toast(`Username: 3–${max} lowercase letters, numbers or _`, { tone: 'error' });
    setBusy(true);
    try {
      const p = await api.updateProfile(uid, {
        username,
        display_name: form.display_name.trim().slice(0, 40) || null,
        bio: form.bio.trim().slice(0, 160) || null,
      });
      auth.setProfile(p);
      toast('Profile updated');
      onClose();
    } catch (err) {
      toast(err.code === '23505' ? 'That username is taken' : err.message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const field = 'h-11 w-full rounded-2xl bg-surface-2 px-4 text-sm outline-none hairline focus:border-white/25';

  return (
    <BottomSheet open={open} onClose={onClose} title="Settings">
      <div className="space-y-6 overflow-y-auto px-5 pt-2 pb-6">
        <ChooseSources />

        <form onSubmit={save} className="space-y-3">
          <input className={field} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="username" aria-label="Username" />
          <input className={field} value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} placeholder="Display name" aria-label="Display name" />
          <input className={field} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="Bio" aria-label="Bio" />
          <button type="submit" disabled={busy} className="h-11 w-full rounded-full bg-white text-sm font-semibold text-black disabled:opacity-40">
            Save profile
          </button>
        </form>

        {auth.mode === 'supabase' && auth.user?.email && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await auth.setPassword(password);
                setPassword('');
                toast('Password set');
              } catch (err) {
                toast(err.message, { tone: 'error' });
              }
            }}
            className="flex gap-2"
          >
            <input type="password" minLength={6} required className={field} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password" aria-label="New password" />
            <button type="submit" className="h-11 shrink-0 rounded-full px-4 text-xs font-semibold hairline">
              Set
            </button>
          </form>
        )}

        {auth.mode === 'cloud' && <AccountSettings onDevices={onDevices} />}

        <div className="space-y-1 rounded-2xl bg-surface-2 px-4 py-3 text-xs text-dim hairline">
          <p>
            <span className="text-white">Mode · </span>
            {auth.mode === 'cloud' ? 'Synced to your Spectax account' : auth.mode === 'supabase' ? 'Synced to your account' : 'Saved on this device'}
          </p>
          {auth.user?.email && (
            <p>
              <span className="text-white">Email · </span>
              {auth.user.email}
            </p>
          )}
          <p>
            <span className="text-white">Algorithm · </span>
            watch 5s +1 · Plus +3 · Save +4 · Iss +5
          </p>
        </div>

        <GetApps />

        {hiddenCreators.size > 0 && (
          <HiddenCreators keys={hiddenCreators} videos={allVideos} onShow={(name) => hideCreator(name, false)} />
        )}

        <div className="space-y-2">
          {auth.mode === 'local' && (
            <button
              type="button"
              onClick={() => {
                if (!window.confirm('Clear your Plus, Saves, Iss and watch history on this device?')) return;
                resetLocalDb();
                window.location.reload();
              }}
              className="h-11 w-full rounded-full text-sm font-medium text-white/70 hairline"
            >
              Clear history & likes
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              auth.signOut();
            }}
            className="h-11 w-full rounded-full text-sm font-semibold text-red-300 hairline"
          >
            Sign out
          </button>
          <p className="pt-2 text-center text-[11px] text-faint">
            <Link to="/" onClick={onClose}>
              Spectax · ad-free, always
            </Link>
          </p>
        </div>
      </div>
    </BottomSheet>
  );
}

/** Spectax account: devices, password, delete. */
function AccountSettings({ onDevices }) {
  const auth = useAuth();
  const { toast } = useUI();
  const [open, setOpen] = useState(null); // password | delete
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [busy, setBusy] = useState(false);
  const field = 'h-11 w-full rounded-2xl bg-surface px-4 text-sm outline-none hairline focus:border-white/25';

  const act = (fn) => async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast(err.message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">Account</p>
      <div className="divide-y divide-line rounded-2xl bg-surface-2 hairline">
        <button type="button" onClick={onDevices} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm">
          <DeviceIcon kind="tv" size={18} /> Devices and linking
        </button>
        <button type="button" onClick={() => setOpen(open === 'password' ? null : 'password')} className="w-full px-4 py-3 text-left text-sm">
          Change password
        </button>
        {open === 'password' && (
          <form
            onSubmit={act(async () => {
              if (newPass.length < 8) throw new Error('Use at least 8 characters');
              await auth.changePassword(oldPass, newPass);
              setOldPass('');
              setNewPass('');
              setOpen(null);
              toast('Password changed. Your other devices were signed out.');
            })}
            className="space-y-2 px-4 py-3"
          >
            <input type="password" className={field} value={oldPass} onChange={(e) => setOldPass(e.target.value)} placeholder="Current password" aria-label="Current password" autoComplete="current-password" />
            <input type="password" className={field} value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="New password" aria-label="New password" autoComplete="new-password" />
            <button type="submit" disabled={busy} className="h-10 w-full rounded-full bg-white text-xs font-semibold text-black disabled:opacity-50">
              Change password
            </button>
          </form>
        )}
        <button type="button" onClick={() => setOpen(open === 'delete' ? null : 'delete')} className="w-full px-4 py-3 text-left text-sm text-red-300">
          Delete account
        </button>
        {open === 'delete' && (
          <form
            onSubmit={act(async () => {
              if (!window.confirm('Delete your account, Saves, reposts and comments for good?')) return;
              await auth.deleteAccount(oldPass);
            })}
            className="space-y-2 px-4 py-3"
          >
            <p className="text-xs text-dim">This removes everything on every device. Type your password to confirm.</p>
            <input type="password" className={field} value={oldPass} onChange={(e) => setOldPass(e.target.value)} placeholder="Password" aria-label="Password to delete" autoComplete="current-password" />
            <button type="submit" disabled={busy} className="h-10 w-full rounded-full bg-red-500/90 text-xs font-semibold text-white disabled:opacity-50">
              Delete my account
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/** Creators you marked "Not interested", with a way back. */
function HiddenCreators({ keys, videos, onShow }) {
  // Show each creator's real name (the stored key is lowercased)
  const names = useMemo(() => {
    const byKey = new Map();
    for (const v of videos) {
      const k = creatorKey(v.creator);
      if (keys.has(k) && !byKey.has(k)) byKey.set(k, v.creator);
    }
    return [...keys].map((k) => byKey.get(k) || k);
  }, [keys, videos]);
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">Not interested</p>
      <ul className="divide-y divide-line rounded-2xl bg-surface-2 hairline">
        {names.map((name) => (
          <li key={name} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <span className="truncate text-sm">{name}</span>
            <button type="button" onClick={() => onShow(name)} className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold hairline">
              Show again
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

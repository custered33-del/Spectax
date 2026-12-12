import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { UIProvider, useUI } from './context/UIContext.jsx';
import { SpectaxProvider } from './context/SpectaxContext.jsx';
import ScrollFeed from './pages/ScrollFeed.jsx';
import ExploreGrid from './pages/ExploreGrid.jsx';
import FriendsFeed from './pages/FriendsFeed.jsx';
import WatchPage from './pages/WatchPage.jsx';
import ChannelPage from './pages/ChannelPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import AuthPage from './pages/AuthPage.jsx';
import BottomNav from './components/BottomNav.jsx';
import ConnuxDock from './components/ConnuxDock.jsx';
import InfoDrawer from './components/InfoDrawer.jsx';
import CommentsSheet from './components/CommentsSheet.jsx';
import Toasts from './components/Toasts.jsx';
import { Logo } from './components/icons.jsx';
import InstallGate from './components/InstallGate.jsx';
import { Backdrop, NowPanel, SideRail } from './components/BigScreen.jsx';
import { installTvNav } from './lib/tvnav.js';
import { browserAllowed, isInstalled } from './lib/install.js';

/** Spectax only runs as an installed app: in a browser tab it shows how to install it. */
function useInstalled() {
  const [ok, setOk] = useState(() => isInstalled() || browserAllowed());
  useEffect(() => {
    if (ok) return undefined;
    // Some browsers switch the open page into the app once it's installed
    const mq = window.matchMedia?.('(display-mode: standalone)');
    const on = () => isInstalled() && setOk(true);
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, [ok]);
  return ok;
}

export default function App() {
  const installed = useInstalled();
  if (!installed) return <InstallGate />;
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}>
      <AuthProvider>
        <UIProvider>
          <SpectaxProvider>
            <Shell />
          </SpectaxProvider>
        </UIProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

/**
 * Phone: a phone-shaped column (full-bleed on phones, centred on computers).
 * Big screens (TV, Windows app, wide landscape): the feed is a 9:16 column, other pages fill the space.
 */
function Frame({ children, size = 'phone' }) {
  const cls = {
    phone: 'mx-auto max-w-md sm:border-x sm:border-line',
    fill: 'w-full',
    feed: 'w-[min(56.25dvh,100%)] shrink-0 shadow-[0_0_90px_rgba(0,0,0,0.7)]',
    page: 'min-w-0 flex-1',
  }[size];
  return <div className={`relative h-dvh overflow-hidden bg-ink @container ${cls}`}>{children}</div>;
}

function Shell() {
  const { status, notice, dismissNotice } = useAuth();
  const { toast, full, wide, tv } = useUI();
  const location = useLocation();
  const navigate = useNavigate();
  const [connuxOpened, setConnuxOpened] = useState(false);
  useEffect(() => {
    if (location.pathname === '/connux') setConnuxOpened(true);
  }, [location.pathname]);

  // Big-screen and TV classes on <html> (styles in index.css)
  useEffect(() => {
    document.documentElement.classList.toggle('wide', wide);
    document.documentElement.classList.toggle('tv', tv);
  }, [wide, tv]);

  // TV remotes: arrows move between buttons, Back goes back
  useEffect(() => (tv ? installTvNav({ navigate }) : undefined), [tv, navigate]);

  useEffect(() => {
    if (notice) {
      toast(notice, { ms: 6500 });
      dismissNotice();
    }
  }, [notice, toast, dismissNotice]);

  if (status === 'loading') {
    return (
      <Frame size={wide ? 'fill' : 'phone'}>
        <div className="grid h-full place-items-center">
          <div className="animate-rise">
            <div className="relative rounded-[18px] animate-glow">
              <div className="relative overflow-hidden rounded-[18px]">
                <Logo size={60} />
                <span className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/70 to-transparent mix-blend-overlay animate-shine" />
              </div>
            </div>
          </div>
        </div>
      </Frame>
    );
  }

  if (status === 'signedOut') {
    return (
      <Frame size={wide ? 'fill' : 'phone'}>
        <AuthPage />
        <Toasts />
      </Frame>
    );
  }

  const inPlayer = location.pathname.startsWith('/watch/');
  const feedRoute = location.pathname === '/';
  const connuxRoute = location.pathname === '/connux';

  // The same tree in every layout (only classes change), so the feed never restarts
  return (
    <div className={wide ? 'relative flex h-dvh w-full overflow-hidden bg-ink' : 'contents'}>
      {wide ? <Backdrop /> : null}
      {wide && !full ? <SideRail /> : null}
      <div className={wide ? 'relative z-10 flex min-w-0 flex-1 justify-center' : 'contents'}>
    <Frame size={!wide ? 'phone' : feedRoute ? 'feed' : 'page'}>
      {/* Scroll stays mounted on every tab (hidden + paused) so its player, sound permission and place survive */}
      <ScrollFeed visible={location.pathname === '/'} />
      <main className={feedRoute || connuxRoute ? 'hidden' : 'h-full'}>
        <Routes>
          <Route path="/" element={null} />
          <Route path="/explore" element={<ExploreGrid />} />
          <Route path="/friends" element={<FriendsFeed />} />
          <Route path="/watch/:id" element={<WatchPage />} />
          <Route path="/c/:platform/:id" element={<ChannelPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/connux" element={null} />
          <Route path="/u/:username" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {/* Connux: loads the first time you open its tab, then stays (hidden) so chats keep coming in */}
      {connuxOpened && <ConnuxDock visible={connuxRoute} />}
      {!inPlayer && !wide && !(full && feedRoute) && <BottomNav />}
      <InfoDrawer />
      <CommentsSheet />
      <Toasts />
    </Frame>
      </div>
      {wide && !full && feedRoute ? <NowPanel /> : null}
    </div>
  );
}

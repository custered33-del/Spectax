import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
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
import InfoDrawer from './components/InfoDrawer.jsx';
import CommentsSheet from './components/CommentsSheet.jsx';
import Toasts from './components/Toasts.jsx';
import { Logo } from './components/icons.jsx';
import InstallGate from './components/InstallGate.jsx';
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

/** Phone-shaped column everywhere: full-bleed on mobile, centred on desktop. */
function Frame({ children }) {
  return (
    <div className="relative mx-auto h-dvh max-w-md overflow-hidden bg-ink sm:border-x sm:border-line">{children}</div>
  );
}

function Shell() {
  const { status, notice, dismissNotice } = useAuth();
  const { toast, full } = useUI();
  const location = useLocation();

  useEffect(() => {
    if (notice) {
      toast(notice, { ms: 6500 });
      dismissNotice();
    }
  }, [notice, toast, dismissNotice]);

  if (status === 'loading') {
    return (
      <Frame>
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
      <Frame>
        <AuthPage />
        <Toasts />
      </Frame>
    );
  }

  const inPlayer = location.pathname.startsWith('/watch/');

  return (
    <Frame>
      {/* Scroll stays mounted on every tab (hidden + paused) so its player, sound permission and place survive */}
      <ScrollFeed visible={location.pathname === '/'} />
      <main className={location.pathname === '/' ? 'hidden' : 'h-full'}>
        <Routes>
          <Route path="/" element={null} />
          <Route path="/explore" element={<ExploreGrid />} />
          <Route path="/friends" element={<FriendsFeed />} />
          <Route path="/watch/:id" element={<WatchPage />} />
          <Route path="/c/:platform/:id" element={<ChannelPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/u/:username" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {!inPlayer && !(full && location.pathname === '/') && <BottomNav />}
      <InfoDrawer />
      <CommentsSheet />
      <Toasts />
    </Frame>
  );
}

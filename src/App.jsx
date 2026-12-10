import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { UIProvider, useUI } from './context/UIContext.jsx';
import { SpectaxProvider } from './context/SpectaxContext.jsx';
import ScrollFeed from './pages/ScrollFeed.jsx';
import ExploreGrid from './pages/ExploreGrid.jsx';
import FriendsFeed from './pages/FriendsFeed.jsx';
import WatchPage from './pages/WatchPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import AuthPage from './pages/AuthPage.jsx';
import BottomNav from './components/BottomNav.jsx';
import InfoDrawer from './components/InfoDrawer.jsx';
import CommentsSheet from './components/CommentsSheet.jsx';
import AddLinkModal from './components/AddLinkModal.jsx';
import Toasts from './components/Toasts.jsx';
import { Logo } from './components/icons.jsx';

export default function App() {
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
  const { openAddLink, toast } = useUI();
  const location = useLocation();
  const navigate = useNavigate();

  // PWA shortcut (?add=1) and Android share target (?url= / ?text=) → Add-Link modal
  useEffect(() => {
    if (status !== 'ready') return;
    const p = new URLSearchParams(location.search);
    const shared = p.get('url') || (p.get('text') || '').match(/https?:\/\/\S+/)?.[0] || '';
    if (p.has('add') || shared) {
      openAddLink(shared);
      navigate(location.pathname, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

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
          <Logo size={56} />
        </div>
      </Frame>
    );
  }

  if (status === 'signedOut') {
    return (
      <Frame>
        <AuthPage />
      </Frame>
    );
  }

  const inPlayer = location.pathname.startsWith('/watch/');

  return (
    <Frame>
      {/* Scroll stays mounted on every tab (hidden + paused) so its player, sound permission and place survive */}
      <ScrollFeed visible={location.pathname === '/'} />
      <main className={location.pathname === "/" ? "hidden" : "h-full"}>
        <Routes>
          <Route path="/" element={null} />
          <Route path="/explore" element={<ExploreGrid />} />
          <Route path="/friends" element={<FriendsFeed />} />
          <Route path="/watch/:id" element={<WatchPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/u/:username" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {!inPlayer && <BottomNav />}
      <InfoDrawer />
      <CommentsSheet />
      <AddLinkModal />
      <Toasts />
    </Frame>
  );
}

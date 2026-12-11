import { useEffect, useState } from 'react';
import { Logo, ShareIcon, MoreIcon } from './icons.jsx';
import { canPrompt, onInstallChange, platformHint, promptInstall } from '../lib/install.js';
import { WINDOWS_URL, isWindows } from '../lib/apps.js';

const Step = ({ n, children }) => (
  <li className="flex items-start gap-3 text-left">
    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white text-[11px] font-bold text-black">{n}</span>
    <span className="pt-0.5 text-sm leading-snug text-white/85">{children}</span>
  </li>
);

/** Shown in a browser tab: Spectax is an app — install it, then open it from your home screen. */
export default function InstallGate() {
  const [promptReady, setPromptReady] = useState(canPrompt);
  const [installed, setInstalled] = useState(false);
  const hint = platformHint();

  useEffect(() => onInstallChange(() => setPromptReady(canPrompt())), []);
  useEffect(() => {
    const done = () => setInstalled(true);
    window.addEventListener('appinstalled', done);
    return () => window.removeEventListener('appinstalled', done);
  }, []);

  const install = async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') setInstalled(true);
  };

  return (
    <div className="relative mx-auto flex h-dvh max-w-md flex-col items-center justify-center gap-7 overflow-y-auto bg-ink px-8 py-10 text-center">
      <Logo size={64} />
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Get the Spectax app</h1>
        <p className="text-sm leading-relaxed text-dim">
          Spectax runs as an app on your phone: full screen, sound that just works, no browser bars. It takes a few seconds and it’s free.
        </p>
      </div>

      {installed ? (
        <p className="rounded-2xl bg-surface px-5 py-4 text-sm leading-relaxed hairline">
          <span className="font-semibold">Installed.</span> Open <span className="font-semibold">Spectax</span> from your home screen or app list.
        </p>
      ) : promptReady ? (
        <button type="button" onClick={install} className="h-12 w-full max-w-64 rounded-full bg-white text-sm font-semibold text-black active:scale-95">
          Install Spectax
        </button>
      ) : (
        <ol className="w-full max-w-72 space-y-4">
          {hint === 'ios' && (
            <>
              <Step n={1}>
                Tap <span className="inline-block align-[-3px]"><ShareIcon size={16} /></span> <span className="font-semibold">Share</span> in the browser bar (Safari: at the bottom; Chrome: at the top).
              </Step>
              <Step n={2}>
                Choose <span className="font-semibold">Add to Home Screen</span>, then <span className="font-semibold">Add</span>.
              </Step>
              <Step n={3}>Open Spectax from your home screen.</Step>
            </>
          )}
          {(hint === 'android' || hint === 'android-firefox') && (
            <>
              <Step n={1}>
                Tap the menu <span className="inline-block align-[-3px]"><MoreIcon size={16} /></span> in the browser’s top corner.
              </Step>
              <Step n={2}>
                Choose <span className="font-semibold">Install app</span> or <span className="font-semibold">Add to Home screen</span>.
              </Step>
              <Step n={3}>Open Spectax from your home screen.</Step>
            </>
          )}
          {hint === 'mac-safari' && (
            <>
              <Step n={1}>
                In the menu bar choose <span className="font-semibold">File → Add to Dock</span>.
              </Step>
              <Step n={2}>Open Spectax from your Dock.</Step>
            </>
          )}
          {hint === 'desktop' && (
            <>
              <Step n={1}>Click the install icon at the right end of the address bar (or menu → Install Spectax).</Step>
              <Step n={2}>Spectax opens in its own window.</Step>
            </>
          )}
          {hint === 'desktop' && isWindows() && (
            <li className="pt-2 text-center">
              <a href={WINDOWS_URL} download className="inline-flex h-11 items-center rounded-full bg-white px-5 text-sm font-semibold text-black">
                Or download Spectax for Windows
              </a>
            </li>
          )}
          {hint === 'desktop-firefox' && <Step n={1}>Firefox on computers can’t install apps. Open this page in Chrome, Edge or Safari to install Spectax.</Step>}
        </ol>
      )}
    </div>
  );
}

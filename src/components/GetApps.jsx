import { DeviceIcon } from './icons.jsx';
import { isDesktopApp, isTV } from '../lib/device.js';
import { TV_APK_SHORT, WINDOWS_URL } from '../lib/apps.js';

/** How to get Spectax on a TV and on Windows. */
export default function GetApps({ title = 'Spectax on your TV and computer' }) {
  const showTV = !isTV();
  const showWindows = !isDesktopApp();
  if (!showTV && !showWindows) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">{title}</p>
      <ul className="divide-y divide-line rounded-2xl bg-surface-2 text-left hairline">
        {showTV && (
          <li className="flex gap-3 px-4 py-3">
            <span className="mt-0.5 text-white/80">
              <DeviceIcon kind="tv" size={20} />
            </span>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold">TV app</p>
              <p className="text-xs leading-relaxed text-dim">
                Android TV, Google TV or Fire TV: get the free <span className="text-white">Downloader</span> app on the TV, open it and type
              </p>
              <p className="font-mono text-[13px] break-all text-white select-text">{TV_APK_SHORT}</p>
            </div>
          </li>
        )}
        {showWindows && (
          <li className="flex items-center gap-3 px-4 py-3">
            <span className="text-white/80">
              <DeviceIcon kind="computer" size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Windows app</p>
              <p className="text-xs text-dim">If Windows warns you, choose More info → Run anyway.</p>
            </div>
            <a href={WINDOWS_URL} download className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-black">
              Download
            </a>
          </li>
        )}
      </ul>
    </div>
  );
}

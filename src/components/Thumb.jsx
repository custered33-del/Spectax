import { useEffect, useState } from 'react';
import { PlatformDot } from './icons.jsx';
import { platformLabel } from '../lib/platforms.js';

const YT_HQ = /\/hqdefault\.jpg$/;

/**
 * Thumbnail with graceful fallbacks.
 * hiRes: for YouTube, try the 640px still first (sharper full-screen posters), then the 480px one.
 */
export default function Thumb({ video, className = '', showPlaceholderText = false, hiRes = false }) {
  const base = video.thumbnail_url;
  const first = hiRes && base && YT_HQ.test(base) ? base.replace(YT_HQ, '/sddefault.jpg') : base;
  const [src, setSrc] = useState(first);
  useEffect(() => setSrc(first), [first]);

  if (src) {
    return (
      <img
        src={src}
        alt=""
        loading={hiRes ? 'eager' : 'lazy'}
        decoding="async"
        draggable={false}
        onError={() => setSrc(src !== base ? base : null)}
        className={`object-cover ${className}`}
      />
    );
  }
  return (
    <div className={`overflow-hidden bg-surface ${className}`}>
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_20%_0%,rgba(255,255,255,0.10),transparent_60%)]" />
      {showPlaceholderText && (
        <div className="absolute inset-0 flex flex-col justify-end p-3">
          <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-faint">
            <PlatformDot platform={video.platform} /> {platformLabel(video.platform, video.format)}
          </span>
        </div>
      )}
    </div>
  );
}

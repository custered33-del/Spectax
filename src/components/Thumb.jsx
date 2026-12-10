import { useState } from 'react';
import { PlatformDot } from './icons.jsx';
import { platformLabel } from '../lib/platforms.js';

/** Thumbnail with a minimal typographic placeholder (TikTok rows often have none). */
export default function Thumb({ video, className = '', showPlaceholderText = false }) {
  const [broken, setBroken] = useState(false);
  if (video.thumbnail_url && !broken) {
    return (
      <img
        src={video.thumbnail_url}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setBroken(true)}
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

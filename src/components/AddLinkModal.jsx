import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUI } from '../context/UIContext.jsx';
import { useSpectax } from '../context/SpectaxContext.jsx';
import BottomSheet from './BottomSheet.jsx';
import Thumb from './Thumb.jsx';
import { PasteIcon, PlatformDot } from './icons.jsx';
import { parseVideoUrl, platformLabel, cleanTags, twitchLabel } from '../lib/platforms.js';
import { resolveMetadata } from '../lib/metadata.js';

/**
 * Paste any YouTube / TikTok / Twitch link → platform + short/long are detected
 * instantly, details are fetched, and it's added to Spectax for everyone.
 */
export default function AddLinkModal() {
  const { sheet, closeSheet, toast } = useUI();
  const { api, addVideo } = useSpectax();
  const navigate = useNavigate();
  const open = sheet.type === 'addLink';

  const [url, setUrl] = useState('');
  const [meta, setMeta] = useState(null);
  const [status, setStatus] = useState('idle'); // idle | resolving | ready | error | saving
  const [error, setError] = useState('');
  const [tagText, setTagText] = useState('');
  const reqId = useRef(0);

  const parsed = useMemo(() => parseVideoUrl(url), [url]);

  useEffect(() => {
    if (!open) return;
    setUrl(sheet.initialUrl || '');
    setMeta(null);
    setStatus('idle');
    setError('');
    setTagText('');
  }, [open, sheet.initialUrl]);

  // Auto-resolve shortly after a recognisable link appears
  useEffect(() => {
    if (!open) return undefined;
    if (!url.trim()) {
      setStatus('idle');
      setMeta(null);
      return undefined;
    }
    if (!parsed) {
      setStatus('error');
      setError('Paste a YouTube, TikTok or Twitch link.');
      setMeta(null);
      return undefined;
    }
    const id = ++reqId.current;
    setStatus('resolving');
    setError('');
    const t = setTimeout(async () => {
      try {
        const { meta: m } = await resolveMetadata(url, api);
        if (id !== reqId.current) return;
        setMeta(m);
        setTagText((m.tags || []).join(', '));
        setStatus('ready');
      } catch (err) {
        if (id !== reqId.current) return;
        setStatus('error');
        setError(err.message);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [url, parsed, open, api]);

  const paste = async () => {
    try {
      setUrl(await navigator.clipboard.readText());
    } catch {
      toast('Clipboard blocked — long-press the field to paste');
    }
  };

  const save = async (e) => {
    e.preventDefault();
    if (!meta || status === 'saving') return;
    setStatus('saving');
    try {
      const { video, existed } = await addVideo({ ...meta, tags: cleanTags(tagText.split(/[,\s]+/)) });
      toast(existed ? 'Already on Spectax — opening it' : 'Added to Spectax');
      closeSheet();
      navigate(`/watch/${video.id}`);
    } catch (err) {
      setStatus('ready');
      toast(`Couldn’t add: ${err.message}`, { tone: 'error' });
    }
  };

  const field =
    'w-full rounded-2xl bg-surface-2 px-4 text-sm outline-none placeholder:text-faint hairline focus:border-white/25';

  return (
    <BottomSheet open={open} onClose={closeSheet} title="Add a link" label="Add a link">
      <form onSubmit={save} className="space-y-4 overflow-y-auto px-5 pt-2 pb-6">
        <div className="relative">
          <input
            autoFocus
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="youtube.com/…, tiktok.com/@…, twitch.tv/…"
            aria-label="Video link"
            className={`${field} h-12 pr-12`}
          />
          <button
            type="button"
            onClick={paste}
            aria-label="Paste from clipboard"
            className="absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-dim hover:text-white"
          >
            <PasteIcon />
          </button>
        </div>

        {/* Detection chips */}
        {parsed && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 hairline">
              <PlatformDot platform={parsed.platform} />
              {platformLabel(parsed.platform, meta?.format ?? parsed.format)}
              {parsed.platform === 'twitch' && parsed.video_id && ` · ${twitchLabel(parsed.video_id)}`}
            </span>
            {meta && (
              <div className="ml-auto flex rounded-full bg-surface-2 p-0.5 hairline" role="radiogroup" aria-label="Format">
                {['short', 'long'].map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={meta.format === f}
                    onClick={() => setMeta((m) => ({ ...m, format: f }))}
                    className={`rounded-full px-3 py-1 font-medium capitalize transition-colors ${
                      meta.format === f ? 'bg-white text-black' : 'text-dim'
                    }`}
                  >
                    {f === 'short' ? 'Short · Scroll' : 'Long · Grid'}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {status === 'resolving' && <p className="text-xs text-dim">Fetching details…</p>}
        {status === 'error' && url.trim() && <p className="text-xs text-red-300/90">{error}</p>}

        {meta && (status === 'ready' || status === 'saving') && (
          <div className="space-y-3">
            <div className="relative aspect-video overflow-hidden rounded-2xl hairline">
              <Thumb video={meta} className="absolute inset-0 size-full" showPlaceholderText />
            </div>
            <input
              value={meta.title}
              onChange={(e) => setMeta((m) => ({ ...m, title: e.target.value.slice(0, 300) }))}
              placeholder="Title"
              aria-label="Title"
              className={`${field} h-11`}
            />
            <input
              value={meta.creator}
              onChange={(e) => setMeta((m) => ({ ...m, creator: e.target.value.slice(0, 100) }))}
              placeholder="Creator"
              aria-label="Creator"
              className={`${field} h-11`}
            />
            <input
              value={tagText}
              onChange={(e) => setTagText(e.target.value)}
              placeholder="Tags — comedy, music, travel"
              aria-label="Tags"
              className={`${field} h-11`}
            />
          </div>
        )}

        <button
          type="submit"
          disabled={!meta || status === 'saving' || status === 'resolving'}
          className="h-12 w-full rounded-full bg-white text-sm font-semibold text-black transition-opacity disabled:opacity-30"
        >
          {status === 'saving' ? 'Adding…' : 'Add to Spectax'}
        </button>
        <p className="text-center text-[11px] leading-relaxed text-faint">
          Plays with the official YouTube, TikTok and Twitch embeds. Spectax never re-hosts video.
        </p>
      </form>
    </BottomSheet>
  );
}

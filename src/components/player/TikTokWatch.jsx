import { useEffect, useRef, useState } from 'react';
import TikTokPlayer from './TikTokPlayer.jsx';
import Thumb from '../Thumb.jsx';
import { PlayIcon, SoundOffIcon, SoundOnIcon } from '../icons.jsx';

/**
 * A TikTok on the watch page, with Spectax's own controls instead of TikTok's.
 *
 * TikTok's player runs without its buttons. Whenever it isn't playing, the
 * video's own poster covers it, so TikTok's paused / stopped screens ("More
 * videos on TikTok") never show. Tap to pause or play, a sound button and a
 * progress line. If the browser wants a tap on the player itself, only a tap
 * in the middle (its play button) gets through.
 */
export default function TikTokWatch({ video, muted, onMutedChange, onPlayState, next, onNext }) {
  const ttRef = useRef(null);
  const [playing, setPlaying] = useState(null);
  const [paused, setPaused] = useState(false);
  const [selfMuted, setSelfMuted] = useState(false);
  const [gesture, setGesture] = useState(false);
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState({ time: 0, duration: 0 });

  useEffect(() => {
    onPlayState?.(playing);
    if (playing) setGesture(false);
  }, [playing, onPlayState]);

  // Refused even a silent start → back to TikTok's own start screen; a tap in the middle reaches its play button
  useEffect(() => {
    if (paused || failed || playing) return undefined;
    const t = setTimeout(() => {
      setGesture(true);
      ttRef.current?.fresh();
    }, 3500);
    return () => clearTimeout(t);
  }, [paused, failed, playing]);

  // Can't play here: on to the next one by itself
  useEffect(() => {
    if (!failed || !onNext) return undefined;
    const t = setTimeout(onNext, 2500);
    return () => clearTimeout(t);
  }, [failed, onNext]);

  const silent = muted || selfMuted;
  const soundOn = () => {
    onMutedChange?.(false);
    setSelfMuted(false);
    ttRef.current?.unMute();
    ttRef.current?.play();
  };
  const onTap = () => {
    if (gesture) return; // beside the play button: nothing
    if (silent && !paused) return soundOn();
    if (paused) ttRef.current?.play();
    else ttRef.current?.pause();
    setPaused((p) => !p);
  };
  const toggleSound = (e) => {
    e.stopPropagation();
    if (silent) return soundOn();
    ttRef.current?.mute();
    onMutedChange?.(true);
  };

  if (failed) {
    return (
      <div className="absolute inset-0 grid place-items-center bg-ink">
        <Thumb video={video} className="absolute inset-0 opacity-30 blur-sm" />
        <div className="relative z-10 flex max-w-64 flex-col items-center gap-3 px-6 text-center">
          <p className="text-sm font-medium">This TikTok can’t be played inside Spectax.</p>
          {next && <p className="text-xs text-dim">Playing the next one…</p>}
        </div>
      </div>
    );
  }

  const pct = progress.duration > 0 ? Math.min(100, (progress.time / progress.duration) * 100) : 0;

  return (
    <div className="absolute inset-0 bg-black">
      <TikTokPlayer
        ref={ttRef}
        video={video}
        active={!paused}
        muted={muted}
        variant="feed"
        onPlayState={setPlaying}
        onMuteChange={setSelfMuted}
        onProgress={setProgress}
        onError={() => setFailed(true)}
        onStall={() => setFailed(true)}
      />

      {playing !== true && (
        <div className="pointer-events-none absolute inset-0 z-[5] bg-ink" data-testid="tt-cover">
          <Thumb video={video} hiRes className="absolute inset-0 size-full" />
          {paused && <div className="absolute inset-0 bg-black/30" />}
        </div>
      )}

      {/* Our tap layer; with a hole in the middle when TikTok needs the tap itself */}
      {gesture ? (
        <>
          <div className="absolute inset-x-0 top-0 z-10 h-[35%]" onClick={onTap} />
          <div className="absolute inset-x-0 bottom-0 z-10 h-[38%]" onClick={onTap} />
          <div className="absolute top-[35%] left-0 z-10 h-[27%] w-[30%]" onClick={onTap} />
          <div className="absolute top-[35%] right-0 z-10 h-[27%] w-[30%]" onClick={onTap} />
        </>
      ) : (
        <div className="absolute inset-0 z-10" onClick={onTap} />
      )}

      {gesture && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
          <span className="flex flex-col items-center gap-3 animate-fade-in">
            <span className="grid size-[64px] place-items-center rounded-full bg-white/90 text-black shadow-2xl">
              <PlayIcon size={26} />
            </span>
            <span className="glass rounded-full px-3.5 py-1.5 text-xs font-semibold hairline">{muted ? 'Tap to play' : 'Tap to play with sound'}</span>
          </span>
        </div>
      )}
      {paused && !gesture && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
          <span className="grid size-[64px] place-items-center rounded-full bg-black/40 text-white backdrop-blur animate-pop">
            <PlayIcon size={26} />
          </span>
        </div>
      )}
      {playing && silent && !paused && (
        <button
          type="button"
          onClick={soundOn}
          className="glass absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold hairline animate-fade-in"
        >
          <SoundOffIcon size={15} /> Tap for sound
        </button>
      )}

      <button
        type="button"
        onClick={toggleSound}
        aria-label={silent ? 'Turn sound on' : 'Mute'}
        className="glass absolute right-3 bottom-4 z-20 grid size-9 place-items-center rounded-full hairline"
      >
        {silent ? <SoundOffIcon size={17} /> : <SoundOnIcon size={17} />}
      </button>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[3px] bg-white/15">
        <div className="h-full bg-white/90 transition-[width] duration-300 ease-linear" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUI } from '../context/UIContext.jsx';
import { cloud } from '../lib/cloud.js';
import { LINK_EVENT, askConnux } from '../lib/connux.js';
import { ConnuxIcon, ConnuxMark } from './icons.jsx';

/** Your profile: link Connux so your Spectax Friends can add you (or unlink). */
export function ConnuxLinkRow({ uid, username }) {
  const navigate = useNavigate();
  const { toast } = useUI();
  const [link, setLink] = useState(undefined);
  const load = useCallback(
    () =>
      cloud('connux')
        .then((d) => setLink(d.connux))
        .catch(() => setLink(null)),
    [],
  );
  useEffect(() => {
    load();
    window.addEventListener(LINK_EVENT, load);
    return () => window.removeEventListener(LINK_EVENT, load);
  }, [load]);

  if (link === undefined) return null;
  if (link)
    return (
      <div className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3 text-left hairline">
        <ConnuxMark size={32} />
        <span className="min-w-0 flex-1">
          <b className="block truncate text-sm">Connux · @{link.handle}</b>
          <small className="text-xs text-dim">Your Friends can add you on Connux</small>
        </span>
        <button
          type="button"
          onClick={() =>
            cloud('connux_unlink').then(
              () => {
                setLink(null);
                toast('Connux unlinked. Friends no longer see your Connux.');
              },
              () => toast('Couldn’t unlink. Try again.', { tone: 'error' }),
            )
          }
          className="text-xs font-semibold text-dim underline"
        >
          Unlink
        </button>
      </div>
    );
  return (
    <button
      type="button"
      onClick={() => {
        askConnux({ type: 'link', sid: uid, username });
        navigate('/connux');
      }}
      className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-surface text-sm font-semibold hairline"
    >
      <ConnuxIcon size={18} /> Link Connux so Friends can add you
    </button>
  );
}

/** A Friend's profile: add them on Connux (opens your chat with them in the Connux tab). */
export function AddOnConnux({ connux, name }) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => {
        askConnux({ type: 'open', handle: connux.handle, name: name || connux.name });
        navigate('/connux');
      }}
      className="flex h-10 items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-black"
    >
      <ConnuxIcon size={17} strokeWidth={2.6} /> Add on Connux
    </button>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useUI } from '../context/UIContext.jsx';
import { useSpectax } from '../context/SpectaxContext.jsx';
import BottomSheet from './BottomSheet.jsx';
import Avatar from './Avatar.jsx';
import { SendIcon } from './icons.jsx';
import { timeAgo } from '../lib/format.js';

/** Spectax-native comments — slide-up sheet with live updates (Supabase Realtime). */
export default function CommentsSheet() {
  const { sheet, closeSheet, toast } = useUI();
  const { api, uid, bumpCommentCount } = useSpectax();
  const open = sheet.type === 'comments';
  const video = sheet.video;

  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open || !video) return undefined;
    let alive = true;
    setLoading(true);
    setComments([]);
    api
      .listComments(video.id)
      .then((rows) => alive && setComments(rows))
      .catch((e) => toast(e.message, { tone: 'error' }))
      .finally(() => alive && setLoading(false));

    const unsubscribe = api.subscribeComments(video.id, {
      onInsert: (c) => setComments((list) => (list.some((x) => x.id === c.id) ? list : [c, ...list])),
      onDelete: (id) => setComments((list) => list.filter((x) => x.id !== id)),
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [open, video, api, toast]);

  const submit = async (e) => {
    e.preventDefault();
    const text = body.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const c = await api.addComment(uid, video.id, text);
      setComments((list) => (list.some((x) => x.id === c.id) ? list : [c, ...list]));
      bumpCommentCount(video.id, 1);
      setBody('');
    } catch (err) {
      toast(`Couldn’t post: ${err.message}`, { tone: 'error' });
    } finally {
      setSending(false);
    }
  };

  const remove = async (c) => {
    setComments((list) => list.filter((x) => x.id !== c.id));
    try {
      await api.deleteComment(c.id);
      bumpCommentCount(video.id, -1);
    } catch (err) {
      setComments((list) => [c, ...list]);
      toast(err.message, { tone: 'error' });
    }
  };

  return (
    <BottomSheet
      open={open && Boolean(video)}
      onClose={closeSheet}
      height="72dvh"
      title={`Comments${comments.length ? ` · ${comments.length}` : ''}`}
    >
      <div className="flex-1 overflow-y-auto px-5 pt-2 no-scrollbar">
        {loading && <p className="py-10 text-center text-xs text-dim">Loading…</p>}
        {!loading && comments.length === 0 && (
          <div className="py-12 text-center">
            <p className="text-sm font-medium">No comments yet</p>
            <p className="mt-1 text-xs text-dim">Start the conversation on Spectax.</p>
          </div>
        )}
        <ul className="space-y-5 pb-4">
          {comments.map((c) => (
            <li key={c.id} className="flex gap-3">
              <Link to={c.user?.id === uid ? '/profile' : `/u/${c.user?.username}`} onClick={closeSheet}>
                <Avatar profile={c.user} size={32} />
              </Link>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-dim">
                  <span className="font-semibold text-white/90">@{c.user?.username ?? 'someone'}</span> · {timeAgo(c.created_at)}
                </p>
                <p className="mt-0.5 break-words text-sm leading-snug">{c.body}</p>
              </div>
              {c.user?.id === uid && (
                <button type="button" onClick={() => remove(c)} className="self-start text-[11px] text-faint hover:text-white">
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <form onSubmit={submit} className="flex shrink-0 items-center gap-2 border-t border-line px-4 py-3">
        <input
          ref={inputRef}
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, 500))}
          placeholder="Add a comment…"
          aria-label="Add a comment"
          className="h-11 min-w-0 flex-1 rounded-full bg-surface-2 px-4 text-sm outline-none placeholder:text-faint hairline focus:border-white/25"
        />
        <button
          type="submit"
          aria-label="Post comment"
          disabled={!body.trim() || sending}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-black transition-opacity disabled:opacity-30"
        >
          <SendIcon />
        </button>
      </form>
    </BottomSheet>
  );
}

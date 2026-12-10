import { useEffect, useRef, useState } from 'react';

/** Slide-up bottom sheet with drag-to-dismiss. Constrained to the app column. */
export default function BottomSheet({ open, onClose, children, title, height = 'auto', label }) {
  const [drag, setDrag] = useState(0);
  const start = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => setDrag(0), [open]);

  if (!open) return null;

  const onStart = (e) => (start.current = e.touches[0].clientY);
  const onMove = (e) => start.current != null && setDrag(Math.max(0, e.touches[0].clientY - start.current));
  const onEnd = () => {
    if (drag > 110) onClose();
    else setDrag(0);
    start.current = null;
  };

  return (
    <div className="fixed inset-0 z-50 mx-auto flex max-w-md flex-col justify-end" role="dialog" aria-modal="true" aria-label={label || title}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 animate-fade-in bg-black/60" />
      <div
        className="relative flex animate-sheet-up flex-col rounded-t-3xl border-t border-line bg-surface pb-safe"
        style={{
          height,
          maxHeight: '88dvh',
          transform: drag ? `translateY(${drag}px)` : undefined,
          transition: drag ? 'none' : 'transform 0.2s ease',
        }}
      >
        <div className="shrink-0 touch-none pt-2.5 pb-1" onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd}>
          <div className="mx-auto h-1 w-9 rounded-full bg-white/20" />
          {title && <h2 className="px-5 pt-3 pb-1 text-center text-sm font-semibold">{title}</h2>}
        </div>
        {children}
      </div>
    </div>
  );
}

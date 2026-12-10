import { useUI } from '../context/UIContext.jsx';

export default function Toasts() {
  const { toasts } = useUI();
  return (
    <div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-16 z-[60] flex flex-col items-center gap-2 px-6 pt-safe">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`animate-fade-in rounded-full px-4 py-2 text-xs font-medium shadow-2xl hairline ${
            t.tone === 'error' ? 'bg-[#2a1414] text-red-100' : 'bg-surface/95 text-white backdrop-blur'
          }`}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}

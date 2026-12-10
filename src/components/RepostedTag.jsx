import { IssIcon } from './icons.jsx';
import { repostedByLabel } from '../lib/format.js';

/** Subtle "= Reposted (Iss) by @friend" tag. */
export default function RepostedTag({ users, className = '' }) {
  if (!users?.length) return null;
  return (
    <span className={`inline-flex max-w-full items-center gap-1 text-[11px] font-medium text-white/70 ${className}`}>
      <IssIcon size={13} strokeWidth={2.4} />
      <span className="truncate">Reposted (Iss) by {repostedByLabel(users)}</span>
    </span>
  );
}

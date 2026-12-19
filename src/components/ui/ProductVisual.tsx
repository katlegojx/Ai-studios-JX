import { useState } from 'react';
import { categoryTint } from '../../lib/utils';

export function ProductVisual({
  name,
  category,
  photoUrl,
  size = 'md',
}: {
  name: string;
  category: string;
  photoUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  const dims =
    size === 'sm'
      ? 'w-9 h-9 text-[11px] rounded-lg'
      : size === 'lg'
        ? 'w-16 h-16 text-lg rounded-xl'
        : 'w-11 h-11 text-xs rounded-lg';

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'SP';

  if (photoUrl && !failed) {
    return (
      <img
        src={photoUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dims} object-cover shrink-0 border border-neutral-200 dark:border-neutral-800`}
      />
    );
  }

  return (
    <div
      className={`${dims} ${categoryTint(category)} shrink-0 flex items-center justify-center font-display font-semibold tracking-tight select-none`}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}

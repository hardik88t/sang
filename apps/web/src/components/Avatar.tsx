import { avatarDataUri, roomAvatarDataUri } from '@sang/core';
import { cn } from '@/lib/utils';

export function Avatar({
  name,
  kind = 'user',
  size = 'md',
  shape,
  className,
}: {
  name: string;
  kind?: 'user' | 'room';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  shape?: 'circle' | 'rounded';
  className?: string;
}) {
  const sizes = {
    xs: 'h-5 w-5',
    sm: 'h-7 w-7',
    md: 'h-9 w-9',
    lg: 'h-12 w-12',
  }[size];
  const effectiveShape = shape ?? (kind === 'room' ? 'rounded' : 'circle');
  const radius = effectiveShape === 'rounded' ? 'rounded-xl' : 'rounded-full';
  const src = kind === 'room' ? roomAvatarDataUri(name) : avatarDataUri(name);

  return (
    <img
      src={src}
      alt={name}
      title={name}
      decoding="async"
      className={cn(
        'inline-block shrink-0 object-cover bg-[var(--chip)] ring-1 ring-inset ring-[var(--line)] select-none',
        sizes,
        radius,
        className,
      )}
    />
  );
}

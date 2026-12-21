import { avatarDataUri } from '@sang/core';
import { cn } from '@/lib/utils';

export function Avatar({ name, size = 'md', className }: { name: string; size?: 'xs' | 'sm' | 'md' | 'lg'; className?: string }) {
  const sizes = {
    xs: 'h-5 w-5',
    sm: 'h-7 w-7',
    md: 'h-9 w-9',
    lg: 'h-12 w-12',
  }[size];
  return (
    <img
      src={avatarDataUri(name)}
      alt={name}
      title={name}
      decoding="async"
      className={cn('inline-block shrink-0 rounded-full object-cover bg-[var(--chip)] select-none', sizes, className)}
    />
  );
}

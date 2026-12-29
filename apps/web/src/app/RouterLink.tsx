import { type NavigateOptions, useRouter } from '@tanstack/react-router';
import type { LinkProps } from '@/ui';

const to = (href: string) => ({ href }) as unknown as NavigateOptions;

/** `ui` writes plain addresses. Ours open without loading the page again, and their code is fetched as a finger comes near. */
export function RouterLink({ href, onClick, onPointerEnter, onFocus, target, ...rest }: LinkProps) {
  const router = useRouter();
  const ours = href.startsWith('/') && !href.startsWith('//') && !target;
  const ready = () => {
    if (ours) void router.preloadRoute(to(href)).catch(() => {});
  };
  return (
    <a
      href={href}
      target={target}
      onPointerEnter={(event) => {
        ready();
        onPointerEnter?.(event);
      }}
      onFocus={(event) => {
        ready();
        onFocus?.(event);
      }}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || !ours || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        void router.navigate(to(href));
      }}
      {...rest}
    />
  );
}

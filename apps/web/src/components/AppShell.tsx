import * as React from 'react';
import { Link, useRouterState, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderHeart, HardDriveDownload, Home, LogOut, Settings, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from './Avatar';
import { InstallButton } from './InstallButton';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: () => api.me(),
    staleTime: 30_000,
  });

  const isWatch = pathname.startsWith('/r/');
  const isAuth = pathname === '/login' || pathname.startsWith('/invite/');

  if (isAuth || isWatch) {
    return <>{children}</>;
  }

  const navItems = [
    { to: '/', label: 'Home', icon: Home },
    { to: '/libraries', label: 'Libraries', icon: FolderHeart },
    { to: '/saved', label: 'Saved', icon: HardDriveDownload },
    ...(me?.user?.admin ? [{ to: '/admin', label: 'Admin', icon: ShieldCheck }] : []),
    { to: '/settings', label: 'Settings', icon: Settings },
  ] as const;

  const logout = async () => {
    await api.logout().catch(() => {});
    qc.clear();
    void navigate({ to: '/login', search: {} });
  };

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      {/* Unified Desktop + Mobile Top Header */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-5">
            <Link to="/" className="flex items-center gap-2 font-bold tracking-tight text-foreground">
              <img src="/icons/icon.svg" alt="" className="h-7 w-7 rounded-lg" />
              <span className="text-base">Sang</span>
            </Link>

            <nav className="hidden md:flex items-center gap-1 rounded-xl bg-secondary/70 p-1" aria-label="Main">
              {navItems.map(({ to, label, icon: Icon }) => {
                const active = to === '/' ? pathname === '/' : pathname.startsWith(to);
                return (
                  <Link
                    key={to}
                    to={to}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                      active ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <InstallButton />
            {me?.user && (
              <div className="flex items-center gap-2">
                <Avatar name={me.user.name} size="sm" />
                <span className="hidden sm:inline text-xs font-medium text-muted-foreground">{me.user.name}</span>
                <Button variant="ghost" size="icon" onClick={logout} title="Sign out" aria-label="Sign out">
                  <LogOut className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-4 pb-24 md:pb-10">{children}</main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="grid h-14" style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}>
          {navItems.map(({ to, label, icon: Icon }) => {
            const active = to === '/' ? pathname === '/' : pathname.startsWith(to);
            return (
              <Link
                key={to}
                to={to}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors',
                  active ? 'text-primary font-semibold' : 'text-muted-foreground',
                )}
              >
                <Icon className="h-5 w-5" />
                <span>{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

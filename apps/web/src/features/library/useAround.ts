import { useRouteContext } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useGo } from '@/app/go.ts';
import { useSheets } from '@/shell/sheets.ts';
import type { Around } from './menus.ts';

/** What the menus on this page need to do their work. */
export function useAround(): Around {
  const { viewer } = useRouteContext({ from: '/inside' });
  const sheets = useSheets();
  const go = useGo();
  const admin = viewer.role === 'admin';
  return useMemo(() => ({ sheets, go, admin }), [sheets, go, admin]);
}

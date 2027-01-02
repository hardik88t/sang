import { t } from '@sang/words';
import { useQuery } from '@tanstack/react-query';
import { installable } from '@/app/install.ts';
import { native } from '@/app/native.ts';
import { useStore } from '@/app/useStore.ts';
import type { AppOffer } from '@/screens/you/You.tsx';
import { bytes } from '@/ui';

function install() {
  const event = installable.get();
  installable.set(null); // it can be used once; the browser sends a new one after a no
  void event?.prompt();
}

/** How this device gets Sang as an app. On an Android phone that is the Android app once there is one,
    elsewhere what the browser itself offers. null: nothing to offer, or it is the app already. */
export function useAppOffer(): AppOffer | null {
  const android = !native().app && /Android/.test(navigator.userAgent);
  const newest = useQuery({
    queryKey: ['android-app'],
    queryFn: async () => {
      const answer = await fetch('/app/latest.json');
      // Read in every case: an answer nobody reads keeps its connection busy.
      const app = (await answer.json()) as { version: string; bytes: number };
      return answer.ok ? app : null;
    },
    enabled: android,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const can = useStore(installable) !== null;
  if (android && newest.isPending) return null; // one offer, and not first another
  if (newest.data)
    return {
      label: t('Get Sang for Android'),
      note: t('Calls and films go on with the screen off, and saved films play without internet'),
      size: bytes(newest.data.bytes),
      onPress: () => window.location.assign('/app/sang.apk'),
    };
  return can
    ? { label: t('Install Sang'), note: t('As an app on this device, with its own icon'), onPress: install }
    : null;
}

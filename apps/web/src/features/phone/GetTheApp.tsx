import { useQuery } from '@tanstack/react-query';
import { Smartphone } from 'lucide-react';
import { LinkRow, Rows } from '@/ui';

/** In the browser of an Android phone: where to get the app, once there is one. */
export function GetTheApp() {
  const newest = useQuery({
    queryKey: ['android-app'],
    queryFn: async () => {
      const answer = await fetch('/app/latest.json');
      // Read in every case: an answer nobody reads keeps its connection busy.
      const app = (await answer.json()) as { version: string; bytes: number };
      return answer.ok ? app : null;
    },
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  if (!newest.data) return null;
  return (
    <Rows title="The app">
      <LinkRow
        icon={Smartphone}
        label="Get Sang for Android"
        note="Calls and films go on with the screen off, and saved films play without internet"
        value={`${(newest.data.bytes / 1e6).toFixed(1)} MB`}
        onClick={() => window.location.assign('/app/sang.apk')}
      />
    </Rows>
  );
}

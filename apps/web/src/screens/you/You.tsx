import { Download, HardDrive, KeyRound, LogOut, Settings2, ShieldCheck, Smartphone } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, bytes, count, Face, LinkRow, Notice, Page, PageTitle, Rows, Tag } from '@/ui';

/** What makes Sang an app on this device. */
export interface AppOffer {
  label: string;
  note: string;
  size?: string;
  onPress: () => void;
}

export interface YouProps {
  me: { name: string; admin: boolean };
  downloads: { videos: number; bytes: number; running: number };
  app: AppOffer | null;
  version: string;
  /** Signing out has its own states: it isn't done until the server has heard it. */
  leaving: 'no' | 'busy' | 'later';
  onSignOut: () => void;
  /** Bringing their Library over from the first Sang, or anything else that waits for them. */
  children?: ReactNode;
}

export function You({ me, downloads: d, app, version, leaving, onSignOut, children }: YouProps) {
  return (
    <Page title="You" hero width="list">
      <div className="mb-8 flex items-center gap-4 side:-mt-2">
        <Face name={me.name} size={72} />
        <div className="min-w-0">
          <PageTitle>{me.name}</PageTitle>
          {me.admin && <Tag>Admin</Tag>}
        </div>
      </div>
      {children}
      <Rows>
        <LinkRow
          icon={Download}
          label="Downloads"
          note={
            d.running
              ? `${count(d.running, 'video')} downloading`
              : d.videos
                ? `${count(d.videos, 'video')} on this device, ${bytes(d.bytes)}`
                : 'Films to watch without internet'
          }
          href="/you/downloads"
        />
        <LinkRow icon={Settings2} label="Settings" note="Look, sound, reactions, on this device" href="/you/settings" />
        <LinkRow icon={KeyRound} label="Account" note="Password, and where you’re signed in" href="/you/account" />
      </Rows>
      {me.admin && (
        <Rows title="Sang">
          <LinkRow icon={ShieldCheck} label="Admin" note="People, invites, rooms, what rooms can do" href="/admin" />
          <LinkRow icon={HardDrive} label="Storage" note="The copies Sang keeps" href="/admin/storage" />
        </Rows>
      )}
      {leaving === 'later' && (
        <Notice tone="warn" className="mb-4">
          You’re offline, so you aren’t signed out yet. It happens as soon as you’re back.
        </Notice>
      )}
      <Button icon={LogOut} busy={leaving === 'busy'} onClick={onSignOut}>
        {leaving === 'busy' ? 'Signing out' : 'Sign out'}
      </Button>
      {/* It is known a moment after the page is there. Nothing one is about to press lies under it. */}
      {app && (
        <div className="mt-8">
          <Rows title="The app">
            <LinkRow icon={Smartphone} label={app.label} note={app.note} value={app.size} onClick={app.onPress} />
          </Rows>
        </div>
      )}
      <p className="mt-6 flex flex-wrap items-center gap-x-4 text-faint text-small">
        Version {version}
        <a href="/licences.txt" className="flex min-h-11 items-center underline">
          Open source in Sang
        </a>
      </p>
    </Page>
  );
}

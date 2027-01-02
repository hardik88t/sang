import { t } from '@sang/words';
import { Download, HardDrive, KeyRound, LogOut, Settings, ShieldCheck, Smartphone } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, bytes, count, Face, LinkRow, Notice, Page, Rows, Tag } from '@/ui';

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
  /** In the Android app: its version, its updates and what keeps it going, from features/phone. */
  about?: ReactNode;
  version: string;
  /** Signing out has its own states: it isn't done until the server has heard it. */
  leaving: 'no' | 'busy' | 'later';
  onSignOut: () => void;
  /** Bringing their Library over from the first Sang, or anything else that waits for them. */
  children?: ReactNode;
}

export function You({ me, downloads: d, app, about, version, leaving, onSignOut, children }: YouProps) {
  return (
    <Page title={t('You')} width="list">
      <div className="mb-6 flex items-center gap-4">
        <Face name={me.name} size={64} />
        <div className="min-w-0">
          <h2 className="font-voice text-title">{me.name}</h2>
          {me.admin && <Tag>{t('Admin')}</Tag>}
        </div>
      </div>
      {children}
      <Rows>
        <LinkRow
          icon={Download}
          label={t('Downloads')}
          note={
            d.running
              ? t('{videos} downloading', { videos: count(d.running, 'video') })
              : d.videos
                ? t('{videos} on this device, {size}', { videos: count(d.videos, 'video'), size: bytes(d.bytes) })
                : t('Films to watch without internet')
          }
          href="/you/downloads"
        />
        <LinkRow
          icon={Settings}
          label={t('Settings')}
          note={t('Look, language, sound and reactions, on this device')}
          href="/you/settings"
        />
        <LinkRow
          icon={KeyRound}
          label={t('Account')}
          note={t('Password, and where you’re signed in')}
          href="/you/account"
        />
      </Rows>
      {me.admin && (
        <Rows title="Sang">
          <LinkRow
            icon={ShieldCheck}
            label={t('Admin')}
            note={t('People, invites, rooms, what rooms can do')}
            href="/admin"
          />
          <LinkRow icon={HardDrive} label={t('Storage')} note={t('The copies Sang keeps')} href="/admin/storage" />
        </Rows>
      )}
      {leaving === 'later' && (
        <Notice tone="warn" className="mb-4">
          {t('You’re offline, so you aren’t signed out yet. It happens as soon as you’re back.')}
        </Notice>
      )}
      <Button icon={LogOut} busy={leaving === 'busy'} onClick={onSignOut}>
        {leaving === 'busy' ? t('Signing out') : t('Sign out')}
      </Button>
      {/* It is known a moment after the page is there. Nothing one is about to press lies under it. */}
      {about && <div className="mt-8">{about}</div>}
      {app && (
        <div className="mt-8">
          <Rows title={t('The app')}>
            <LinkRow icon={Smartphone} label={app.label} note={app.note} value={app.size} onClick={app.onPress} />
          </Rows>
        </div>
      )}
      <p className="mt-6 flex flex-wrap items-center gap-x-4 text-faint text-small">
        {t('Version {version}', { version })}
        <a href="/licences.txt" className="flex min-h-11 items-center underline">
          {t('Open source in Sang')}
        </a>
      </p>
    </Page>
  );
}

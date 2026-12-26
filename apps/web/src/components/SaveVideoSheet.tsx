// The Save button on the watch page, and what it opens: the ways to keep what's
// playing. "In Sang" is Sang's own storage (worker/src/copies.js), "on this
// device" is a download, and a playlist only remembers where the video is.
// Nothing is saved until someone picks one.
import type { ReactNode } from 'react';
import { Archive, CircleCheck, Download, FileDown, ListPlus, type LucideIcon } from 'lucide-react';
import { formatBytes, type FilmCopy } from '@sang/core';
import { copySaid, isMaking } from '@/lib/copies';
import { Sheet } from '@/components/ui/primitives';

export function SaveButton({ copy, onClick }: { copy?: FilmCopy; onClick: () => void }) {
  const making = isMaking(copy);
  const saved = copy?.state === 'ready';
  return (
    <button type="button" onClick={onClick} aria-label={making ? `Saving in Sang, ${copy!.pct}%` : saved ? 'Saved in Sang' : 'Save this video'} className="sang-chip-btn !h-8 shrink-0 !text-xs tabular-nums">
      {saved ? <CircleCheck className="h-3.5 w-3.5 text-[var(--ok)]" /> : <Archive className="h-3.5 w-3.5" />}
      {making ? `Saving ${copy!.pct}%` : saved ? 'Saved' : 'Save'}
    </button>
  );
}

function Row({ icon: Icon, name, sub, onClick }: { icon: LucideIcon; name: string; sub: ReactNode; onClick?: () => void }) {
  return (
    <button type="button" disabled={!onClick} onClick={onClick} className="flex w-full items-center gap-4 px-5 py-3 text-left enabled:cursor-pointer enabled:hover:bg-[var(--hover)]">
      <Icon className={`h-5 w-5 shrink-0 ${onClick ? '' : 'opacity-60'}`} />
      <span className="min-w-0">
        <b className="block text-[15px] font-medium">{name}</b>
        <small className="block text-xs text-muted-foreground">{sub}</small>
      </span>
    </button>
  );
}

export function SaveVideoSheet({ open, onClose, title, storage, copy, youtube, stream, saved, onSaveInSang, onDownload, onSaveFile, onPlaylist }: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** This Sang has storage of its own. */
  storage: boolean;
  copy?: FilmCopy;
  youtube: boolean;
  /** Plays in pieces (HLS): a device can only download it once Sang has it. */
  stream: boolean;
  /** It's on this device already. */
  saved: boolean;
  onSaveInSang?: () => void;
  onDownload?: () => void;
  onSaveFile?: () => void;
  onPlaylist?: () => void;
}) {
  const pick = (go?: () => void) => go && (() => { onClose(); go(); });
  const can = !copy || copy.state === 'failed';
  return (
    <Sheet open={open} onClose={onClose} title="Save this video" subtitle={title}>
      <div className="pb-3">
        {storage && (youtube ? (
          <Row icon={Archive} name="Save in Sang" sub="YouTube doesn’t let its videos be saved" />
        ) : onSaveInSang && (
          <Row
            icon={copy?.state === 'ready' ? CircleCheck : Archive}
            name={copy?.state === 'ready' ? 'Saved in Sang' : 'Save in Sang'}
            sub={copy?.state === 'failed' ? `${copy.error || 'That didn’t work'}. Tap to try again` : copy ? copySaid(copy) : 'Sang keeps its own copy for a while, so it plays even if the link stops'}
            onClick={can ? pick(onSaveInSang) : undefined}
          />
        ))}
        {saved ? <Row icon={CircleCheck} name="Downloaded to this device" sub="Plays here without the internet" />
          : onDownload ? <Row icon={Download} name="Download to this device" sub="To watch here without the internet" onClick={pick(onDownload)} />
            : stream && storage && <Row icon={Download} name="Download to this device" sub="Save it in Sang first. Then you can download it" />}
        {onSaveFile && <Row icon={FileDown} name="Save to device as a file" sub={`From Sang’s copy${copy?.size ? ` · ${formatBytes(copy.size)}` : ''}`} onClick={pick(onSaveFile)} />}
        {onPlaylist && <Row icon={ListPlus} name="Save to playlist" sub="Easy to find later. The video stays where it is" onClick={pick(onPlaylist)} />}
      </div>
    </Sheet>
  );
}

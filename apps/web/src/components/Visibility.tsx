// Public, unlisted or private: the choice, its icon, and the sheet that
// changes it and copies the link. Only the hosted Sang has it (the PC's Sang
// has no accounts, so nothing there belongs to anyone).
import { useEffect, useState } from 'react';
import { Check, Copy, Globe, Link2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import type { Visibility } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';

export type VisibilityKind = 'room' | 'library' | 'media';   // library: a playlist

export const LEVELS: readonly Visibility[] = ['private', 'unlisted', 'public'];
export const LEVEL_LABEL: Record<Visibility, string> = { private: 'Private', unlisted: 'Unlisted', public: 'Public' };
const LEVEL_ICON = { private: Lock, unlisted: Link2, public: Globe };

export const LEVEL_TEXT: Record<VisibilityKind, Record<Visibility, string>> = {
  room: {
    private: 'Only you, and anyone you add by username.',
    unlisted: 'Anyone with the link and an account can join. It’s listed only for people who have joined.',
    public: 'On everyone’s Home. Anyone with an account can join.',
  },
  library: {
    private: 'Only you see it, and people in a room of yours that you share it with.',
    unlisted: 'Anyone with the link and an account can open it. It isn’t listed for anyone else.',
    public: 'Everyone with an account sees it.',
  },
  media: {
    private: 'Only you see it.',
    unlisted: 'Anyone with the link and an account can open it. It isn’t listed for anyone else.',
    public: 'Everyone with an account sees it.',
  },
};

export const roomLink = (id: string) => `${location.origin}/r/${encodeURIComponent(id)}`;
export const shareLink = (key: string) => `${location.origin}/l/${encodeURIComponent(key)}`;

export function VisibilityIcon({ level, className = 'h-4 w-4' }: { level: Visibility; className?: string }) {
  const Icon = LEVEL_ICON[level];
  return <Icon className={className} aria-hidden />;
}

// The three levels as rows, each saying what it means here.
export function VisibilityPicker({
  kind,
  value,
  onChange,
  disabled,
}: {
  kind: VisibilityKind;
  value: Visibility;
  onChange: (level: Visibility) => void;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="Who can see it" className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
      {LEVELS.map((level) => {
        const on = level === value;
        return (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => !on && onChange(level)}
            className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left cursor-pointer disabled:opacity-60 ${on ? 'bg-[var(--chip)]' : 'hover:bg-[var(--hover)]'}`}
          >
            <VisibilityIcon level={level} className="h-[18px] w-[18px] shrink-0" />
            <span className="min-w-0 flex-1">
              <b className="block text-sm font-medium">{LEVEL_LABEL[level]}</b>
              <small className="block text-xs text-muted-foreground">{LEVEL_TEXT[kind][level]}</small>
            </span>
            {on && <Check className="h-4 w-4 shrink-0" />}
          </button>
        );
      })}
    </div>
  );
}

export function VisibilitySheet({
  open,
  onClose,
  kind,
  name,
  value,
  link,
  note,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  kind: VisibilityKind;
  name?: string;
  value: Visibility;
  link?: string;
  note?: string;
  onChange: (level: Visibility) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [showLink, setShowLink] = useState(false);
  useEffect(() => { if (!open) setShowLink(false); }, [open]);

  const change = async (level: Visibility) => {
    setBusy(true);
    try {
      await onChange(level);
      toast.success(`${LEVEL_LABEL[level]} now`);
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'That didn’t work');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={kind === 'room' ? 'Who can open this room' : 'Who can see this'} subtitle={name}>
      <div className="space-y-3 px-5 pb-4">
        <VisibilityPicker kind={kind} value={value} onChange={(level) => void change(level)} disabled={busy} />
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
        {link && value !== 'private' && (
          <>
            <Button
              className="w-full"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  toast.success('Link copied');
                } catch {
                  setShowLink(true);
                }
              }}
            >
              <Copy className="h-4 w-4" /> Copy link
            </Button>
            {showLink && <Input readOnly value={link} aria-label="Link" onFocus={(e) => e.currentTarget.select()} />}
          </>
        )}
      </div>
    </Sheet>
  );
}

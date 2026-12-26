// The + in the bottom bar: play a pasted link, make a room, or add something
// to the Library.
import { useEffect, useState } from 'react';
import { ChevronRight, ListPlus, Play, Users } from 'lucide-react';
import { toast } from 'sonner';
import { linkIn, usePlayLink } from '@/lib/playLink';
import { linkKind, LINK_KIND_LABEL } from './library/linkKind';
import { Button } from './ui/button';
import { Input, Sheet } from './ui/primitives';

const ONE_VIDEO = ['youtube', 'drive_file', 'link'];

export function PlusSheet({ open, onClose, onNewRoom, onAdd }: { open: boolean; onClose: () => void; onNewRoom: () => void; onAdd: () => void }) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const playLink = usePlayLink();
  useEffect(() => { if (open) { setText(''); setName(''); } }, [open]);

  const link = linkIn(text);
  const kind = link ? linkKind(link) : null;
  const one = Boolean(kind && ONE_VIDEO.includes(kind));

  const row = 'flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer';
  return (
    <Sheet open={open} onClose={onClose} title="Play or add">
      <form
        className="space-y-2 px-5 pb-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!link || !one || busy) return;
          setBusy(true);
          await playLink(link, name.trim());
          setBusy(false);
          onClose();
        }}
      >
        <div className="flex gap-2">
          <Input value={text} onChange={(e) => setText(e.target.value)} inputMode="url" placeholder="Paste a video link" aria-label="Video link" autoComplete="off" />
          {text ? (
            <Button type="submit" className="h-10 shrink-0" disabled={!one || busy}><Play className="h-4 w-4" /> Play</Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              className="h-10 shrink-0"
              onClick={async () => {
                try {
                  const copied = (await navigator.clipboard.readText()).trim();
                  if (copied) setText(copied);
                  else toast.info('Nothing copied yet');
                } catch {
                  toast.info('Hold the box to paste the link');
                }
              }}
            >
              Paste
            </Button>
          )}
        </div>
        {one && <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Name (optional)" aria-label="Name" autoComplete="off" />}
        <p className="min-h-4 text-xs text-muted-foreground">
          {!text ? 'YouTube, Google Drive or any video link' : !link ? 'That isn’t a link' : one ? LINK_KIND_LABEL[kind!] : 'That’s more than one video: add it to your Library'}
        </p>
      </form>
      <div className="border-t border-border pt-1">
        <button type="button" onClick={onNewRoom} className={row}>
          <Users className="h-5 w-5 shrink-0" />
          <span className="flex-1"><b className="block text-[15px] font-medium">New room</b><small className="block text-xs text-muted-foreground">Watch with others</small></span>
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        </button>
        <button type="button" onClick={onAdd} className={row}>
          <ListPlus className="h-5 w-5 shrink-0" />
          <span className="flex-1"><b className="block text-[15px] font-medium">Add to Library</b><small className="block text-xs text-muted-foreground">A video, a YouTube playlist or a Drive folder</small></span>
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        </button>
      </div>
    </Sheet>
  );
}

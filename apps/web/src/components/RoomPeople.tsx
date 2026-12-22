// The people a room's owner added by username: they can open it at any level.
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';

export function RoomPeopleSheet({ open, onClose, roomId, name, added, isPrivate, onChanged }: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  name: string;
  added: string[];
  isPrivate: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setTyped(''); setProblem(''); } }, [open]);

  const change = async (input: { add: string } | { remove: string }, done: string) => {
    setBusy(true);
    setProblem('');
    try {
      await api.changeRoomPeople(roomId, input);
      await onChanged();
      toast.success(done);
      return true;
    } catch (e) {
      setProblem(e instanceof Error && e.message ? e.message : 'That didn’t work');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="People added" subtitle={`They can open ${name} even when it’s private, and it’s on their Home.`}>
      <div className="px-5 pb-4 pt-1">
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const who = typed.trim().replace(/^@/, '');
            if (who && !busy && await change({ add: who }, `Added ${who.toLowerCase()}`)) setTyped('');
          }}
        >
          <Input
            value={typed}
            onChange={(e) => { setTyped(e.target.value); setProblem(''); }}
            placeholder="Their Sang username"
            aria-label="Username to add"
            aria-invalid={Boolean(problem)}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            maxLength={25}
          />
          <Button type="submit" className="h-10 shrink-0" disabled={busy || !typed.trim()}>Add</Button>
        </form>
        <p role="status" className="min-h-5 pt-1 text-xs text-[var(--bad)]">{problem}</p>
        {added.length > 0 && (
          <ul className="m-0 list-none p-0">
            {added.map((who) => (
              <li key={who} className="flex items-center gap-3 py-1.5">
                <Avatar name={who} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{who}</span>
                <button type="button" disabled={busy} onClick={() => void change({ remove: who }, `Removed ${who}`)} aria-label={`Remove ${who}`} title="Remove" className="sang-icon-btn !h-9 !w-9 text-muted-foreground">
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="pt-2 text-xs text-muted-foreground">
          {isPrivate ? 'Removing someone sends them out at once.' : 'Anyone you remove can still use the room’s link while it isn’t private.'}
        </p>
      </div>
    </Sheet>
  );
}

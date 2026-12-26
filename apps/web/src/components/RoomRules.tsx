// "What this room can do", for whoever may change the room: the admin's switches,
// for one room. A room can only do less than the site lets every room do.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, MessageSquare, Users, Video } from 'lucide-react';
import { toast } from 'sonner';
import type { RoomSummary } from '@sang/core';
import { api } from '@/lib/api';
import { createSwitchSaver, type Switches } from '@/lib/switchSaver';
import { NumberControl, SettingsRow } from '@/components/SettingRows';
import { Switch } from '@/components/ui/primitives';

const NAME: Record<string, string> = { videoCalls: 'Calls', chat: 'Live chat', maxPeople: 'People', callMax: 'Cameras per call' };
const NOT_ALLOWED = 'Off for every room in this Sang';

export function RoomRules({ room, site }: { room: RoomSummary; site: NonNullable<RoomSummary['site']> }) {
  const qc = useQueryClient();
  const key = ['room', room.id];
  // Tapped, and not saved yet: shown in place of what the server last said.
  const [draft, setDraft] = useState<Switches>({});
  const [set] = useState(() => createSwitchSaver({
    save: async ({ maxPeople, ...rules }) => {
      const res = await api.updateRoom(room.id, {
        ...(maxPeople !== undefined ? { maxPeople: maxPeople as number | null } : {}),
        ...(Object.keys(rules).length ? { rules } : {}),
      });
      return { maxPeople: res.maxPeople, rules: res.rules, over: res.over ? res.people : 0 };
    },
    onDraft: setDraft,
    onSaved: ({ maxPeople, rules, over }) => {
      // An answer asked for before the save would bring the old ones back.
      void qc.cancelQueries({ queryKey: key });
      qc.setQueryData<RoomSummary>(key, (old) => old && { ...old, maxPeople: maxPeople as number | null, rules: rules as RoomSummary['rules'] });
      void qc.invalidateQueries({ queryKey: ['rooms'] });
      if (over) toast.info(`${String(over)} people are in it now. Nobody is sent out, but no one else can come in until there’s space.`, { id: 'rules' });
      else toast.success('Saved', { id: 'rules' });
    },
    onFailed: (err, keys) => toast.error(
      `${keys.map((k) => NAME[k] || k).join(', ')} didn’t save, so it’s back to what it was. ${err instanceof Error && err.message ? err.message : 'Check your connection and try again.'}`,
      { id: 'rules' },
    ),
  }));

  const on = (k: 'videoCalls' | 'chat') => site[k] && Boolean(draft[k] ?? room.rules?.[k] !== false);
  // A limit as shown: the site's when the room has none of its own.
  const limit = (k: 'maxPeople' | 'callMax', own: number | null | undefined) => Math.min((k in draft ? draft[k] as number | null : own) ?? site[k], site[k]);
  const setLimit = (k: 'maxPeople' | 'callMax', n: number) => set(k, n >= site[k] ? null : n);

  return (
    <section className="mt-6">
      <h2 className="px-1 text-base font-bold">What this room can do</h2>
      <p className="mb-1 px-1 text-[13px] leading-[18px] text-muted-foreground">For everyone in it, and at once.</p>
      <div className="-mx-2 sm:-mx-1">
        <SettingsRow icon={Video} name="Calls" sub={site.videoCalls ? 'Video and voice calls. Turning this off ends one that’s on' : NOT_ALLOWED}>
          <Switch aria-label="Calls" checked={on('videoCalls')} disabled={!site.videoCalls} onCheckedChange={(v) => set('videoCalls', v)} />
        </SettingsRow>
        <SettingsRow icon={MessageSquare} name="Live chat" sub={site.chat ? 'Messages in the room. Reactions stay' : NOT_ALLOWED}>
          <Switch aria-label="Live chat" checked={on('chat')} disabled={!site.chat} onCheckedChange={(v) => set('chat', v)} />
        </SettingsRow>
        <SettingsRow icon={Users} name="People" sub={`The most in it at once, up to ${site.maxPeople}`}>
          <NumberControl name="People" value={limit('maxPeople', room.maxPeople)} min={2} max={site.maxPeople} onChange={(n) => setLimit('maxPeople', n)} />
        </SettingsRow>
        {on('videoCalls') && (
          <SettingsRow icon={Camera} name="Cameras per call" sub={`The most on one call, up to ${site.callMax}`}>
            <NumberControl name="Cameras per call" value={limit('callMax', room.rules?.callMax)} min={2} max={site.callMax} onChange={(n) => setLimit('callMax', n)} />
          </SettingsRow>
        )}
      </div>
    </section>
  );
}

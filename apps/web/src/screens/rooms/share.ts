import { shareLink } from '@/app/share.ts';

export const shareRoom = ({ id, name }: { id: string; name: string }) =>
  shareLink(name, `/r/${id}`, 'Room link copied');

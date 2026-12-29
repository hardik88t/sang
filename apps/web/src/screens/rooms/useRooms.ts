import { routes } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { ask } from '@/app/api.ts';
import { byLife } from './view.ts';

export const roomsQuery = { ...ask(routes.rooms.list, {}), refetchInterval: 15_000 };

/** The rooms someone sees, busiest first. */
export const useRooms = () =>
  useQuery({ ...roomsQuery, select: (data: { rooms: Parameters<typeof byLife>[0][] }) => data.rooms.toSorted(byLife) });

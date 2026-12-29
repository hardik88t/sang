import { useQuery } from '@tanstack/react-query';
import { roomsQuery } from '@/app/queries.ts';
import { byLife } from './view.ts';

/** The rooms someone sees, busiest first. */
export const useRooms = () =>
  useQuery({ ...roomsQuery, select: (data: { rooms: Parameters<typeof byLife>[0][] }) => data.rooms.toSorted(byLife) });

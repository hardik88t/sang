import React, { createContext, useCallback, useContext, useState } from 'react';
import { roomSocket } from '@/lib/roomSocket';

export interface ActiveWatchRoom {
  roomId: string;
  play?: string;
  link?: string;
  title?: string;
  t?: number;
  launchNonce: number;
}

export interface MiniPlayerState {
  roomId: string;
  roomName: string;
  userName: string;
  title: string;
  src?: string;
  currentTime?: number;
  playing: boolean;
  peopleCount: number;
  inCall?: boolean;
}

interface ShellContextValue {
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  newRoomOpen: boolean;
  setNewRoomOpen: (open: boolean) => void;
  activeWatch: ActiveWatchRoom | null;
  /** `again`: play it even if it's what this room was last opened with. */
  openWatch: (room: { roomId: string; play?: string; link?: string; title?: string; t?: number; again?: boolean }) => void;
  leaveWatch: () => void;
  mini: MiniPlayerState | null;
  setMini: (m: MiniPlayerState | null) => void;
  closeMini: () => void;
  activeShow: string;
  setActiveShow: (s: string) => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

export function ShellProvider({ children }: { children: React.ReactNode }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [newRoomOpen, setNewRoomOpen] = useState(false);
  const [activeWatch, setActiveWatch] = useState<ActiveWatchRoom | null>(null);
  const [mini, setMini] = useState<MiniPlayerState | null>(null);
  const [activeShow, setActiveShow] = useState('all');

  const openWatch = useCallback(
    (room: { roomId: string; play?: string; link?: string; title?: string; t?: number; again?: boolean }) => {
      setActiveWatch((prev) => {
        const hasLaunch = Boolean(room.play || room.link || (room.t !== undefined && room.t > 0));
        if (prev && prev.roomId === room.roomId) {
          if (!hasLaunch) return prev;
          if (!room.again && prev.play === room.play && prev.link === room.link && prev.t === room.t) return prev;
          return {
            roomId: room.roomId,
            play: room.play,
            link: room.link,
            title: room.title,
            t: room.t,
            launchNonce: prev.launchNonce + 1,
          };
        }
        return {
          roomId: room.roomId,
          play: room.play,
          link: room.link,
          title: room.title,
          t: room.t,
          launchNonce: 1,
        };
      });
    },
    [],
  );

  // Explicitly leaves the active watch session (closes call + socket + PiP).
  const leaveWatch = useCallback(() => {
    setActiveWatch(null);
    setMini(null);
    roomSocket.disconnect();
  }, []);

  const closeMini = useCallback(() => {
    leaveWatch();
  }, [leaveWatch]);

  return (
    <ShellContext.Provider
      value={{
        searchQuery,
        setSearchQuery,
        newRoomOpen,
        setNewRoomOpen,
        activeWatch,
        openWatch,
        leaveWatch,
        mini,
        setMini,
        closeMini,
        activeShow,
        setActiveShow,
      }}
    >
      {children}
    </ShellContext.Provider>
  );
}

export function useShell() {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error('useShell must be used inside ShellProvider');
  return ctx;
}

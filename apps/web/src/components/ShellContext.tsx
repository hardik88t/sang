import React, { createContext, useContext, useState } from 'react';
import { roomSocket } from '@/lib/roomSocket';

export interface MiniPlayerState {
  roomId: string;
  roomName: string;
  userName: string;
  title: string;
  src: string;
  currentTime: number;
  playing: boolean;
  peopleCount: number;
}

interface ShellContextValue {
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  newRoomOpen: boolean;
  setNewRoomOpen: (open: boolean) => void;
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
  const [mini, setMini] = useState<MiniPlayerState | null>(null);
  const [activeShow, setActiveShow] = useState('all');

  // Closing the Mini Player explicitly leaves the Watch and closes the shared single WS!
  const closeMini = () => {
    setMini(null);
    roomSocket.disconnect();
  };

  return (
    <ShellContext.Provider
      value={{
        searchQuery,
        setSearchQuery,
        newRoomOpen,
        setNewRoomOpen,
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

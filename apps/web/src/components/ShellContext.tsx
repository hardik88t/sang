import React, { createContext, useContext, useState } from 'react';

export interface MiniPlayerState {
  roomId: string;
  roomName: string;
  title: string;
  src: string;
  currentTime: number;
  playing: boolean;
}

interface ShellContextValue {
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  newRoomOpen: boolean;
  setNewRoomOpen: (open: boolean) => void;
  mini: MiniPlayerState | null;
  setMini: (m: MiniPlayerState | null) => void;
  activeShow: string;
  setActiveShow: (s: string) => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

export function ShellProvider({ children }: { children: React.ReactNode }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [newRoomOpen, setNewRoomOpen] = useState(false);
  const [mini, setMini] = useState<MiniPlayerState | null>(null);
  const [activeShow, setActiveShow] = useState('all');

  return (
    <ShellContext.Provider
      value={{
        searchQuery,
        setSearchQuery,
        newRoomOpen,
        setNewRoomOpen,
        mini,
        setMini,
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

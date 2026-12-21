import React, { createContext, useContext, useEffect, useState } from 'react';

export interface MiniPlayerState {
  roomId: string;
  roomName: string;
  userName: string;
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

  // Keep room WebSocket presence alive while user browses Home/Libraries in Mini Player!
  useEffect(() => {
    if (!mini?.roomId || !mini.userName) return;
    let closed = false;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws?room=${encodeURIComponent(mini.roomId)}`);
    let pingTimer = 0;
    ws.onopen = () => {
      if (closed) return;
      ws.send(JSON.stringify({ type: 'hello', name: mini.userName }));
      pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
      }, 5000);
    };
    return () => {
      closed = true;
      clearInterval(pingTimer);
      try { ws.close(1001, 'Leaving mini player'); } catch {}
    };
  }, [mini?.roomId, mini?.userName]);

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

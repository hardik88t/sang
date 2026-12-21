import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ear,
  EarOff,
  Eye,
  EyeOff,
  Mic,
  MicOff,
  MoveDiagonal2,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RoomUser } from '@sang/core';
import type { CallStatus } from '@/lib/call';
import { Avatar } from '@/components/Avatar';

const MIN_DIAMETER = 48;
const MAX_DIAMETER = 180;

function defaultDiameter(): number {
  if (typeof window === 'undefined') return 68;
  return Math.round(Math.min(96, Math.max(60, 0.14 * Math.min(window.innerWidth, window.innerHeight))));
}

interface SavedBubbleGeom {
  x?: number; // fraction of window.innerWidth (center)
  y?: number; // fraction of window.innerHeight (center)
  d?: number; // diameter in px
}

function loadGeom(key: string): SavedBubbleGeom {
  try {
    const raw = JSON.parse(localStorage.getItem(`wp-bubble:${key}`) || '{}');
    const out: SavedBubbleGeom = {};
    if (typeof raw.x === 'number' && Number.isFinite(raw.x)) out.x = raw.x;
    if (typeof raw.y === 'number' && Number.isFinite(raw.y)) out.y = raw.y;
    if (typeof raw.d === 'number' && Number.isFinite(raw.d)) {
      out.d = Math.max(MIN_DIAMETER, Math.min(MAX_DIAMETER, raw.d));
    }
    return out;
  } catch {
    return {};
  }
}

function saveGeom(key: string, geom: SavedBubbleGeom): void {
  try {
    localStorage.setItem(`wp-bubble:${key}`, JSON.stringify(geom));
  } catch { /* ignore */ }
}

interface BubbleItem {
  id: string;
  uid: number;
  storageKey: string;
  name: string;
  isMe: boolean;
  stream: MediaStream | null;
  camOn: boolean;
  micOn: boolean;
  speaking: boolean;
  connecting: boolean;
}

interface CallBubblesLayerProps {
  callState: CallStatus;
  users: RoomUser[];
  myId: number | null;
  myName: string;
  playerRef: React.RefObject<HTMLElement | null>;
  minimized: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleFocus: () => void;
  onLeave: () => void;
}

function BubbleVideo({
  stream,
  muted,
  isMe,
  camOff,
}: {
  stream: MediaStream | null;
  muted: boolean;
  isMe: boolean;
  camOff: boolean;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream) void el.play().catch(() => {});
  }, [stream]);

  useEffect(() => {
    const el = ref.current;
    if (el) el.muted = muted;
  }, [muted]);

  if (!stream) return null;
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${isMe ? '-scale-x-100' : ''} ${
        camOff ? 'opacity-0' : ''
      }`}
    />
  );
}

export function CallBubblesLayer({
  callState,
  users,
  myId,
  myName,
  playerRef,
  minimized,
  onToggleMic,
  onToggleCam,
  onToggleFocus,
  onLeave,
}: CallBubblesLayerProps) {
  const [geoms, setGeoms] = useState<Record<string, SavedBubbleGeom>>({});
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [resizingKey, setResizingKey] = useState<string | null>(null);
  const [peerMuted, setPeerMuted] = useState<Record<number, boolean>>({});
  const [peerHidden, setPeerHidden] = useState<Record<number, boolean>>({});
  const [, setLayoutTick] = useState(0);

  const dragRef = useRef<{
    key: string;
    pointerId: number;
    x0: number;
    y0: number;
    dx: number;
    dy: number;
    moved: boolean;
  } | null>(null);

  const resizeRef = useRef<{
    key: string;
    pointerId: number;
    cx: number;
    cy: number;
  } | null>(null);

  // Recompute positions on resize / fullscreen / player resize / scroll
  useEffect(() => {
    const bump = () => setLayoutTick((n) => n + 1);
    window.addEventListener('resize', bump);
    document.addEventListener('fullscreenchange', bump);
    window.addEventListener('scroll', bump, { passive: true, capture: true });
    let ro: ResizeObserver | null = null;
    if (playerRef.current && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(bump);
      ro.observe(playerRef.current);
    }
    return () => {
      window.removeEventListener('resize', bump);
      document.removeEventListener('fullscreenchange', bump);
      window.removeEventListener('scroll', bump, true);
      ro?.disconnect();
    };
  }, [playerRef, callState.joined, minimized]);

  // Dismiss open bubble menu on outside pointerdown or Escape
  useEffect(() => {
    if (!selectedKey) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-call-bubble], [data-call-bubble-menu]')) return;
      setSelectedKey(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedKey(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [selectedKey]);

  // Close menu if call ends or minimizes
  useEffect(() => {
    if (!callState.joined || minimized) setSelectedKey(null);
  }, [callState.joined, minimized]);

  const items = useMemo<BubbleItem[]>(() => {
    if (!callState.joined) return [];
    const list: BubbleItem[] = [];
    for (const [uid, peer] of callState.remote.entries()) {
      const u = users.find((x) => x.id === uid);
      const name = u?.name || 'Friend';
      const hasLiveVideo = Boolean(peer.stream?.getVideoTracks().some((t) => t.readyState === 'live'));
      list.push({
        id: `peer-${uid}`,
        uid,
        storageKey: `u:${name}`,
        name,
        isMe: false,
        stream: peer.stream,
        camOn: Boolean(u?.call?.cam && hasLiveVideo),
        micOn: u?.call?.mic !== false,
        speaking: peer.speaking,
        connecting: peer.state !== 'connected',
      });
    }
    list.push({
      id: 'me',
      uid: myId ?? -1,
      storageKey: 'me',
      name: myName || 'You',
      isMe: true,
      stream: callState.local,
      camOn: callState.cam,
      micOn: callState.mic && !callState.focus,
      speaking: false,
      connecting: false,
    });
    return list;
  }, [callState, users, myId, myName]);

  // Hydrate saved geometries for active bubbles
  useEffect(() => {
    if (!items.length) return;
    setGeoms((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const it of items) {
        if (!next[it.storageKey]) {
          next[it.storageKey] = loadGeom(it.storageKey);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items]);

  const getPlayerRect = useCallback(() => {
    const el = playerRef.current;
    if (!el || minimized) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  }, [playerRef, minimized]);

  if (!callState.joined) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 400;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const pr = getPlayerRect();
  const baseD = defaultDiameter();

  // Compute screen coordinates for each bubble
  const placed = items.map((item, idx) => {
    const g = geoms[item.storageKey] || {};
    const d = g.d ?? baseD;
    let cx: number;
    let cy: number;
    if (g.x !== undefined && g.y !== undefined) {
      cx = g.x * vw;
      cy = g.y * vh;
    } else {
      const fromRight = items.slice(idx + 1).reduce((acc, o) => {
        const og = geoms[o.storageKey];
        return acc + (og?.d ?? baseD) + 10;
      }, 0);
      const anchorRight = pr ? pr.right - 12 : vw - 12;
      const anchorTop = pr ? pr.top + 12 : 12;
      cx = anchorRight - fromRight - d / 2;
      cy = anchorTop + d / 2;
    }
    cx = Math.max(d / 2 + 6, Math.min(vw - d / 2 - 6, cx));
    cy = Math.max(d / 2 + 6, Math.min(vh - d / 2 - 6, cy));
    const overVideo = Boolean(pr && cx > pr.left && cx < pr.right && cy > pr.top && cy < pr.bottom);
    return { item, cx, cy, d, left: cx - d / 2, top: cy - d / 2, overVideo };
  });

  const selectedEntry = selectedKey ? placed.find((p) => p.item.storageKey === selectedKey) || null : null;

  // Menu position clamped inside viewport
  const menuStyle = (() => {
    if (!selectedEntry) return undefined;
    const menuW = selectedEntry.item.isMe ? 216 : 168;
    const menuH = 92;
    let left = selectedEntry.cx - menuW / 2;
    let top = selectedEntry.top + selectedEntry.d + 12;
    if (top + menuH > vh - 10) top = selectedEntry.top - menuH - 12;
    left = Math.max(8, Math.min(vw - menuW - 8, left));
    top = Math.max(8, Math.min(vh - menuH - 8, top));
    return { left, top };
  })();

  return (
    <div
      className={`fixed inset-0 z-45 pointer-events-none ${minimized ? 'invisible' : ''}`}
      aria-label="Call bubbles"
    >
      {placed.map(({ item, cx, cy, d, left, top, overVideo }) => {
        const isSelected = selectedKey === item.storageKey;
        const isDragging = draggingKey === item.storageKey;
        const isResizing = resizingKey === item.storageKey;
        const localHidden = !item.isMe && Boolean(peerHidden[item.uid]);
        const localMuted = !item.isMe && Boolean(peerMuted[item.uid]);
        const effectiveCamOff = !item.camOn || localHidden;
        const effectiveMicOff = !item.micOn || localMuted || (!item.isMe && callState.focus);
        const videoMuted = item.isMe || localMuted || callState.focus;
        const dimmed = overVideo && !isDragging && !isResizing && !isSelected;

        return (
          <div
            key={item.id}
            data-call-bubble
            style={{ left, top, width: d, height: d }}
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('[data-resize-handle]')) return;
              e.stopPropagation();
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              dragRef.current = {
                key: item.storageKey,
                pointerId: e.pointerId,
                x0: e.clientX,
                y0: e.clientY,
                dx: e.clientX - cx,
                dy: e.clientY - cy,
                moved: false,
              };
            }}
            onPointerMove={(e) => {
              e.stopPropagation();
              const dr = dragRef.current;
              if (!dr || dr.pointerId !== e.pointerId || dr.key !== item.storageKey) return;
              if (!dr.moved && Math.hypot(e.clientX - dr.x0, e.clientY - dr.y0) < 7) return;
              dr.moved = true;
              if (draggingKey !== item.storageKey) setDraggingKey(item.storageKey);
              const nx = Math.max(0.02, Math.min(0.98, (e.clientX - dr.dx) / Math.max(1, window.innerWidth)));
              const ny = Math.max(0.02, Math.min(0.98, (e.clientY - dr.dy) / Math.max(1, window.innerHeight)));
              setGeoms((prev) => ({
                ...prev,
                [item.storageKey]: { ...prev[item.storageKey], x: nx, y: ny, d },
              }));
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              const dr = dragRef.current;
              if (!dr || dr.pointerId !== e.pointerId || dr.key !== item.storageKey) return;
              dragRef.current = null;
              setDraggingKey(null);
              if (dr.moved) {
                const nx = Math.max(0.02, Math.min(0.98, (e.clientX - dr.dx) / Math.max(1, window.innerWidth)));
                const ny = Math.max(0.02, Math.min(0.98, (e.clientY - dr.dy) / Math.max(1, window.innerHeight)));
                saveGeom(item.storageKey, { x: nx, y: ny, d });
              } else {
                setSelectedKey((cur) => (cur === item.storageKey ? null : item.storageKey));
              }
            }}
            onPointerCancel={(e) => {
              e.stopPropagation();
              if (dragRef.current?.pointerId === e.pointerId) {
                dragRef.current = null;
                setDraggingKey(null);
              }
            }}
            onWheel={(e) => {
              e.stopPropagation();
              const delta = e.deltaY < 0 ? 10 : -10;
              const nextD = Math.max(MIN_DIAMETER, Math.min(MAX_DIAMETER, d + delta));
              const nextGeom = { x: cx / vw, y: cy / vh, d: nextD };
              setGeoms((prev) => ({ ...prev, [item.storageKey]: nextGeom }));
              saveGeom(item.storageKey, nextGeom);
            }}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            title={`${item.isMe ? 'You' : item.name} · Drag to move · Tap for controls & resize`}
            className={`pointer-events-auto fixed select-none touch-none rounded-full ${
              isDragging ? 'cursor-grabbing scale-[1.03]' : 'cursor-grab'
            } ${dimmed ? 'opacity-55 hover:opacity-100' : 'opacity-100'} ${
              isDragging || isResizing
                ? 'transition-opacity duration-150'
                : 'transition-[opacity,transform,box-shadow] duration-200'
            }`}
          >
            {/* Circular video / avatar clipping container */}
            <div
              className={`relative h-full w-full overflow-hidden rounded-full bg-zinc-900 shadow-[0_4px_16px_rgba(0,0,0,0.55)] ${
                isSelected
                  ? 'ring-[2.5px] ring-[var(--coral)]'
                  : item.speaking
                    ? 'ring-[2.5px] ring-[#2ba640]'
                    : 'ring-2 ring-white/25'
              } ${item.connecting && !item.isMe ? 'grayscale-[0.5] brightness-90' : ''}`}
            >
              <BubbleVideo
                stream={item.stream}
                muted={videoMuted}
                isMe={item.isMe}
                camOff={effectiveCamOff}
              />
              {effectiveCamOff && (
                <div className="pointer-events-none absolute inset-0 grid place-items-center">
                  <Avatar name={item.name} size="lg" className="h-full w-full" />
                </div>
              )}
              {effectiveMicOff && (
                <span
                  className="pointer-events-none absolute bottom-[6%] left-1/2 -translate-x-1/2 grid place-items-center rounded-full bg-[#c62828] text-white shadow"
                  style={{ width: Math.max(18, Math.round(d * 0.27)), height: Math.max(18, Math.round(d * 0.27)) }}
                >
                  <MicOff className="h-[60%] w-[60%]" />
                </span>
              )}
            </div>

            {/* Smart 1-finger drag-to-resize rim handle (shown when bubble is tapped/selected — works on any size!) */}
            {isSelected && (
              <button
                type="button"
                data-resize-handle
                aria-label={`Resize ${item.isMe ? 'your' : item.name} bubble`}
                title="Drag to resize bubble"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  resizeRef.current = { key: item.storageKey, pointerId: e.pointerId, cx, cy };
                  setResizingKey(item.storageKey);
                }}
                onPointerMove={(e) => {
                  e.stopPropagation();
                  const rs = resizeRef.current;
                  if (!rs || rs.pointerId !== e.pointerId || rs.key !== item.storageKey) return;
                  const dist = Math.hypot(e.clientX - rs.cx, e.clientY - rs.cy);
                  const nextD = Math.round(Math.max(MIN_DIAMETER, Math.min(MAX_DIAMETER, dist * 2)));
                  setGeoms((prev) => ({
                    ...prev,
                    [item.storageKey]: { ...prev[item.storageKey], x: rs.cx / vw, y: rs.cy / vh, d: nextD },
                  }));
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  const rs = resizeRef.current;
                  if (!rs || rs.pointerId !== e.pointerId) return;
                  resizeRef.current = null;
                  setResizingKey(null);
                  const dist = Math.hypot(e.clientX - rs.cx, e.clientY - rs.cy);
                  const nextD = Math.round(Math.max(MIN_DIAMETER, Math.min(MAX_DIAMETER, dist * 2)));
                  saveGeom(item.storageKey, { x: rs.cx / vw, y: rs.cy / vh, d: nextD });
                }}
                onPointerCancel={(e) => {
                  e.stopPropagation();
                  resizeRef.current = null;
                  setResizingKey(null);
                }}
                className="absolute -bottom-2 -right-2 grid h-7 w-7 place-items-center rounded-full bg-[var(--coral)] text-white shadow-lg ring-2 ring-black/60 cursor-nwse-resize touch-none"
              >
                <MoveDiagonal2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        );
      })}

      {/* Floating Per-Bubble Action Card */}
      {selectedEntry && menuStyle && (
        <div
          data-call-bubble-menu
          style={menuStyle}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerMove={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto fixed z-50 rounded-2xl border border-white/10 bg-[#181818]/95 px-2.5 py-2 text-white shadow-[0_8px_28px_rgba(0,0,0,0.6)] backdrop-blur-md"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
            <span className="max-w-[140px] truncate text-xs font-semibold">
              {selectedEntry.item.isMe ? 'You' : selectedEntry.item.name}
            </span>
            <span className="text-[10px] text-white/55">Drag corner to resize</span>
          </div>

          <div className="flex items-center justify-center gap-1.5">
            {selectedEntry.item.isMe ? (
              <>
                <button
                  type="button"
                  onClick={onToggleMic}
                  aria-label={callState.mic && !callState.focus ? 'Mute microphone' : 'Unmute microphone'}
                  title={callState.mic && !callState.focus ? 'Mute mic' : 'Unmute mic'}
                  className={`grid h-10 w-10 place-items-center rounded-full transition-colors cursor-pointer ${
                    callState.mic && !callState.focus
                      ? 'bg-white/12 text-white hover:bg-white/20'
                      : 'bg-white text-[#c62828] hover:bg-zinc-200'
                  }`}
                >
                  {callState.mic && !callState.focus ? <Mic className="h-4.5 w-4.5" /> : <MicOff className="h-4.5 w-4.5" />}
                </button>
                <button
                  type="button"
                  onClick={onToggleCam}
                  aria-label={callState.cam ? 'Turn camera off' : 'Turn camera on'}
                  title={callState.cam ? 'Camera off' : 'Camera on'}
                  className={`grid h-10 w-10 place-items-center rounded-full transition-colors cursor-pointer ${
                    callState.cam
                      ? 'bg-white/12 text-white hover:bg-white/20'
                      : 'bg-white text-[#c62828] hover:bg-zinc-200'
                  }`}
                >
                  {callState.cam ? <Video className="h-4.5 w-4.5" /> : <VideoOff className="h-4.5 w-4.5" />}
                </button>
                <button
                  type="button"
                  onClick={onToggleFocus}
                  aria-label={callState.focus ? 'Unmute call audio' : 'Focus on movie (mute call audio)'}
                  title={callState.focus ? 'Unmute call audio' : 'Mute incoming call audio'}
                  className={`grid h-10 w-10 place-items-center rounded-full transition-colors cursor-pointer ${
                    callState.focus
                      ? 'bg-[var(--coral)] text-white hover:opacity-90'
                      : 'bg-white/12 text-white hover:bg-white/20'
                  }`}
                >
                  {callState.focus ? <EarOff className="h-4.5 w-4.5" /> : <Ear className="h-4.5 w-4.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedKey(null);
                    onLeave();
                  }}
                  aria-label="Leave call"
                  title="Leave call"
                  className="grid h-10 w-10 place-items-center rounded-full bg-[#d93025] text-white hover:bg-[#e8483d] cursor-pointer"
                >
                  <PhoneOff className="h-4.5 w-4.5" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setPeerMuted((prev) => ({
                      ...prev,
                      [selectedEntry.item.uid]: !prev[selectedEntry.item.uid],
                    }))
                  }
                  aria-label={
                    peerMuted[selectedEntry.item.uid]
                      ? `Unmute ${selectedEntry.item.name} for you`
                      : `Mute ${selectedEntry.item.name} for you`
                  }
                  title={
                    peerMuted[selectedEntry.item.uid]
                      ? `Unmute ${selectedEntry.item.name}`
                      : `Mute ${selectedEntry.item.name} for you`
                  }
                  className={`grid h-10 w-10 place-items-center rounded-full transition-colors cursor-pointer ${
                    peerMuted[selectedEntry.item.uid] || !selectedEntry.item.micOn
                      ? 'bg-white text-[#c62828] hover:bg-zinc-200'
                      : 'bg-white/12 text-white hover:bg-white/20'
                  }`}
                >
                  {peerMuted[selectedEntry.item.uid] ? (
                    <VolumeX className="h-4.5 w-4.5" />
                  ) : !selectedEntry.item.micOn ? (
                    <MicOff className="h-4.5 w-4.5" />
                  ) : (
                    <Volume2 className="h-4.5 w-4.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPeerHidden((prev) => ({
                      ...prev,
                      [selectedEntry.item.uid]: !prev[selectedEntry.item.uid],
                    }))
                  }
                  aria-label={
                    peerHidden[selectedEntry.item.uid]
                      ? `Show ${selectedEntry.item.name}'s video`
                      : `Hide ${selectedEntry.item.name}'s video for you`
                  }
                  title={
                    peerHidden[selectedEntry.item.uid]
                      ? `Show ${selectedEntry.item.name}'s video`
                      : `Hide ${selectedEntry.item.name}'s video`
                  }
                  className={`grid h-10 w-10 place-items-center rounded-full transition-colors cursor-pointer ${
                    peerHidden[selectedEntry.item.uid] || !selectedEntry.item.camOn
                      ? 'bg-white text-[#c62828] hover:bg-zinc-200'
                      : 'bg-white/12 text-white hover:bg-white/20'
                  }`}
                >
                  {peerHidden[selectedEntry.item.uid] || !selectedEntry.item.camOn ? (
                    <EyeOff className="h-4.5 w-4.5" />
                  ) : (
                    <Eye className="h-4.5 w-4.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedKey(null);
                    onLeave();
                  }}
                  aria-label="Leave call"
                  title="Leave call"
                  className="grid h-10 w-10 place-items-center rounded-full bg-[#d93025] text-white hover:bg-[#e8483d] cursor-pointer"
                >
                  <PhoneOff className="h-4.5 w-4.5" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, MoveDiagonal2, Video, VideoOff } from 'lucide-react';
import type { RoomUser } from '@sang/core';
import type { CallStatus } from '@/lib/call';
import { Avatar } from '@/components/Avatar';

const MIN_DIAMETER = 48;
const MAX_DIAMETER = 180;
// Hold to talk: a finger still for this long. Once live, a small wiggle is still a hold.
const TALK_AFTER_MS = 300;
const TALK_WIGGLE = 24;

function defaultDiameter(): number {
  if (typeof window === 'undefined') return 68;
  return Math.round(Math.min(96, Math.max(60, 0.14 * Math.min(window.innerWidth, window.innerHeight))));
}

interface SavedBubbleGeom {
  x?: number;
  y?: number;
  d?: number;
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
  muted: boolean;
  connecting: boolean;
}

interface CallBubblesLayerProps {
  callState: CallStatus;
  users: RoomUser[];
  myId: number | null;
  myName: string;
  playerRef: React.RefObject<HTMLElement | null>;
  minimized: boolean;
  /** Turn someone's mic off, for everyone. */
  onMute: (uid: number) => void;
  /** Their own mic, on or off. */
  onOwnMic: () => void;
  /** Turn someone's camera off, for everyone. */
  onCamOff: (uid: number) => void;
  /** Their own camera, on or off. */
  onOwnCam: () => void;
  /** Holding their own circle while muted: the mic is on until they let go. */
  onTalk: (on: boolean) => void;
  /** They chose not to hear the call: nobody's sound plays here. */
  deaf: boolean;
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

/**
 * Pure floating call circles (no action buttons card!).
 * - Voice-only shows PFP circle; Video-only shows live video circle; Both shows full video + voice.
 * - Movable anywhere on screen, semi-transparent when placed over the video.
 * - Tap a circle to reveal a sleek 1-finger corner resize handle (or scroll wheel on desktop),
 *   and the mic and camera buttons in two other corners. On someone else's, they turn theirs off for everyone.
 * - Hold your own while muted to talk; let go and the mic is off again.
 * - They stay where they are over the rest of the app while the video is in the mini player.
 */
export function CallBubblesLayer({
  callState,
  users,
  myId,
  myName,
  playerRef,
  minimized,
  onMute,
  onOwnMic,
  onCamOff,
  onOwnCam,
  onTalk,
  deaf,
}: CallBubblesLayerProps) {
  const [geoms, setGeoms] = useState<Record<string, SavedBubbleGeom>>({});
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [resizingKey, setResizingKey] = useState<string | null>(null);
  const [, setLayoutTick] = useState(0);

  const dragRef = useRef<{
    key: string;
    pointerId: number;
    x0: number;
    y0: number;
    dx: number;
    dy: number;
    moved: boolean;
    hold: number;
    talking: boolean;
  } | null>(null);

  const resizeRef = useRef<{
    key: string;
    pointerId: number;
    cx: number;
    cy: number;
  } | null>(null);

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

  // Dismiss resize handle on outside tap or Escape
  useEffect(() => {
    if (!selectedKey) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-call-bubble]')) return;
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

  useEffect(() => {
    setSelectedKey(null);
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
        muted: Boolean(u?.call?.muted),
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
      micOn: callState.mic,
      speaking: false,
      muted: false,
      connecting: false,
    });
    return list;
  }, [callState, users, myId, myName]);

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

  // Circles nobody has moved hang from the video's corner. In the mini player they
  // keep the corner the video last had, so shrinking it doesn't move them.
  const lastRectRef = useRef<DOMRect | null>(null);
  const getPlayerRect = useCallback(() => {
    const el = playerRef.current;
    if (!el || minimized) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    lastRectRef.current = r;
    return r;
  }, [playerRef, minimized]);

  if (!callState.joined) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 400;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const pr = getPlayerRect();
  const baseD = defaultDiameter();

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
      const at = pr || lastRectRef.current;
      const anchorRight = at ? at.right - 12 : vw - 12;
      const anchorTop = at ? at.top + 12 : 12;
      cx = anchorRight - fromRight - d / 2;
      cy = anchorTop + d / 2;
    }
    cx = Math.max(d / 2 + 6, Math.min(vw - d / 2 - 6, cx));
    cy = Math.max(d / 2 + 6, Math.min(vh - d / 2 - 6, cy));
    const overVideo = Boolean(pr && cx > pr.left && cx < pr.right && cy > pr.top && cy < pr.bottom);
    return { item, cx, cy, d, left: cx - d / 2, top: cy - d / 2, overVideo };
  });

  return (
    <div
      className={`fixed inset-0 pointer-events-none ${minimized ? 'z-[60]' : 'z-45'}`}
      aria-label="Call bubbles"
    >
      {placed.map(({ item, cx, cy, d, left, top, overVideo }) => {
        const isSelected = selectedKey === item.storageKey;
        const isDragging = draggingKey === item.storageKey;
        const isResizing = resizingKey === item.storageKey;
        const effectiveCamOff = !item.camOn;
        // Someone's mic off: nothing of theirs plays here.
        const muteIncoming = !item.isMe && (deaf || !item.micOn);
        const live = item.isMe && callState.talking;
        const videoMuted = item.isMe || muteIncoming;
        const dimmed = overVideo && !isDragging && !isResizing && !isSelected && !live;

        return (
          <div
            key={item.id}
            data-call-bubble
            style={{ left, top, width: d, height: d }}
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('[data-resize-handle], [data-mute-button], [data-cam-button]')) return;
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
                talking: false,
                hold: item.isMe && !item.micOn
                  ? window.setTimeout(() => {
                      if (!dragRef.current) return;
                      dragRef.current.talking = true;
                      onTalk(true);
                    }, TALK_AFTER_MS)
                  : 0,
              };
            }}
            onPointerMove={(e) => {
              e.stopPropagation();
              const dr = dragRef.current;
              if (!dr || dr.pointerId !== e.pointerId || dr.key !== item.storageKey) return;
              if (!dr.moved && Math.hypot(e.clientX - dr.x0, e.clientY - dr.y0) < (dr.talking ? TALK_WIGGLE : 7)) return;
              dr.moved = true;
              window.clearTimeout(dr.hold);
              if (dr.talking) {
                dr.talking = false;
                onTalk(false);
              }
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
              window.clearTimeout(dr.hold);
              if (dr.talking) {
                onTalk(false);
              } else if (dr.moved) {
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
                window.clearTimeout(dragRef.current.hold);
                if (dragRef.current.talking) onTalk(false);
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
            title={`${item.isMe ? 'You' : item.name} · Drag to move · Tap for its buttons${item.isMe && !callState.mic ? ' · Hold to talk' : ''}`}
            className={`pointer-events-auto fixed select-none touch-none rounded-full ${
              isDragging ? 'cursor-grabbing scale-[1.03]' : 'cursor-grab'
            } ${dimmed ? 'opacity-55 hover:opacity-100' : 'opacity-100'} ${
              isDragging || isResizing
                ? 'transition-opacity duration-150'
                : 'transition-[opacity,transform,box-shadow] duration-200'
            }`}
          >
            <div
              data-live={live || undefined}
              className={`relative h-full w-full overflow-hidden rounded-full bg-zinc-900 ${
                live ? 'shadow-[0_0_0_4px_rgba(43,166,64,0.45),0_0_24px_8px_rgba(43,166,64,0.7)]' : 'shadow-[0_4px_16px_rgba(0,0,0,0.55)]'
              } ${
                live
                  ? 'ring-[2.5px] ring-[#2ba640]'
                  : isSelected
                  ? 'ring-[2.5px] ring-[var(--coral)]'
                  : item.speaking && !muteIncoming
                    ? 'ring-[2.5px] ring-[#2ba640]'
                    : item.muted
                      ? 'ring-2 ring-[#c98a5e]/55'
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
            </div>

            {/* Sleek 1-finger drag-to-resize corner handle (shown on tap; NO action buttons card!) */}
            {isSelected && (
              <button
                type="button"
                data-resize-handle
                aria-label={`Resize ${item.isMe ? 'your' : item.name} bubble`}
                title="Drag to resize"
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
            {isSelected && (
              <button
                type="button"
                data-mute-button
                disabled={!item.isMe && !item.micOn}
                aria-label={item.isMe ? (item.micOn ? 'Mute yourself' : 'Turn your mic on') : item.micOn ? `Mute ${item.name} for everyone` : `${item.name}’s mic is off`}
                title={item.isMe ? (item.micOn ? 'Mute yourself' : 'Turn your mic on') : item.micOn ? 'Mute for everyone' : 'Only they can turn it back on'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (item.isMe) onOwnMic();
                  else onMute(item.uid);
                }}
                className="absolute -bottom-2 -left-2 grid h-7 w-7 place-items-center rounded-full bg-[var(--coral)] text-white shadow-lg ring-2 ring-black/60 cursor-pointer touch-none disabled:cursor-default"
              >
                {item.micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
              </button>
            )}
            {isSelected && (
              <button
                type="button"
                data-cam-button
                disabled={!item.isMe && !item.camOn}
                aria-label={item.isMe ? (item.camOn ? 'Turn your camera off' : 'Turn your camera on') : item.camOn ? `Turn off ${item.name}’s camera for everyone` : `${item.name}’s camera is off`}
                title={item.isMe ? (item.camOn ? 'Turn your camera off' : 'Turn your camera on') : item.camOn ? 'Turn their camera off for everyone' : 'Only they can turn it back on'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (item.isMe) onOwnCam();
                  else onCamOff(item.uid);
                }}
                className="absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full bg-[var(--coral)] text-white shadow-lg ring-2 ring-black/60 cursor-pointer touch-none disabled:cursor-default"
              >
                {item.camOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

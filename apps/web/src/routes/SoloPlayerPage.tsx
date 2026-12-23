// 100% Offline & Solo Video Player — ZERO WebSocket required!
// Plays directly from local Cache Storage (via SW) or direct URL with full gestures,
// speed, captions (.srt upload), sleep timer, fit/fill, screen lock & offline progress sync.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  ArrowLeft,
  Captions,
  Check,
  ChevronRight,
  Lock,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatClock } from '@sang/core';
import { api } from '@/lib/api';
import { usePrefs, type CaptionSize } from '@/lib/prefs';
import { getPreparedFilm } from '@/lib/prepare';
import { holdFilm, watchFilm } from '@/lib/saver';
import { useUnlockHint } from '@/lib/useUnlockHint';
import { subtitleFileToVttUrl } from '@/lib/subtitles';
import { Sheet } from '@/components/ui/primitives';
import { Button } from '@/components/ui/button';

const TRANSPARENT_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export function SoloPlayerPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { src?: string; movie?: string; title?: string; t?: number };
  const [prefs, setPref] = usePrefs();
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const subFileRef = useRef<HTMLInputElement>(null);
  const hideTimer = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [curTime, setCurTime] = useState(search.t || 0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [fillMode, setFillMode] = useState(false);
  const [locked, setLocked] = useState(false);
  const unlockHint = useUnlockHint();
  const [controlsShown, setControlsShown] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customSub, setCustomSub] = useState<{ label: string; url: string } | null>(null);
  const [ccOn, setCcOn] = useState(false);
  const [sleepAt, setSleepAt] = useState<number | null>(null);
  const [videoErr, setVideoErr] = useState('');
  const [offline, setOffline] = useState(() => !navigator.onLine);

  const title = search.title || 'Downloaded video';
  const from = search.src || '';
  // A film converted on this device goes by a key, not an address: it plays from its file.
  const converted = Boolean(from) && !/^(\/|https?:|blob:)/.test(from);
  const [src, setSrc] = useState(converted ? '' : from);
  useEffect(() => {
    if (!converted) { setSrc(from); return undefined; }
    let url = '';
    let gone = false;
    const letGo = holdFilm(from);
    void getPreparedFilm(from).then((file) => {
      if (gone) return;
      if (!file) { setVideoErr('That film isn’t on this device any more.'); return; }
      url = URL.createObjectURL(file);
      setSrc(url);
    });
    return () => { gone = true; letGo(); if (url) URL.revokeObjectURL(url); };
  }, [from, converted]);

  useEffect(() => {
    const onNet = () => setOffline(!navigator.onLine);
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);
    return () => {
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
    };
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Sleep timer
  useEffect(() => {
    if (!sleepAt) return;
    const ms = sleepAt - Date.now();
    if (ms <= 0) {
      videoRef.current?.pause();
      setSleepAt(null);
      return;
    }
    const id = window.setTimeout(() => {
      videoRef.current?.pause();
      setSleepAt(null);
      toast.info('Sleep timer paused playback');
    }, ms);
    return () => clearTimeout(id);
  }, [sleepAt]);

  // It counts as watched, and the 7-day cleanup leaves it while it's open.
  useEffect(() => (from && !converted ? watchFilm(from) : undefined), [from, converted]);

  // Save resume position periodically + on unmount (queues cleanly offline!)
  useEffect(() => {
    // Only a film Continue watching could open again: not one known by its file alone.
    const key = search.movie && search.movie !== from ? search.movie : converted || from.startsWith('/copies/') ? '' : from;
    if (!key) return;
    api.watching(key);
    const persist = () => {
      const v = videoRef.current;
      if (!v || !Number.isFinite(v.currentTime) || v.currentTime < 5) return;
      void api.saveProgress({
        movie: key,
        title,
        pos: Math.floor(v.currentTime),
        duration: Number.isFinite(v.duration) ? Math.floor(v.duration) : undefined,
      });
    };
    const iv = window.setInterval(persist, 25_000);
    return () => {
      clearInterval(iv);
      persist();
    };
  }, [search.movie, from, converted, title]);

  const wake = () => {
    setControlsShown(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setControlsShown(false);
    }, 2400);
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
    wake();
  };

  const skip = (delta: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + delta));
    setCurTime(v.currentTime);
    wake();
  };

  const toggleFs = async () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else {
      await el.requestFullscreen?.().catch(() => {});
      const orient = screen.orientation as ScreenOrientation & { lock?: (m: string) => Promise<void> };
      orient?.lock?.('landscape').catch(() => {});
    }
  };

  const ccCls =
    prefs.ccSize === 'small' ? 'cc-small'
    : prefs.ccSize === 'large' ? 'cc-large'
    : prefs.ccSize === 'huge' ? 'cc-huge'
    : '';

  if (!from) {
    return (
      <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">No video selected for solo playback.</p>
        <Button onClick={() => void navigate({ to: '/saved' })}>Back to Downloads</Button>
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      className="relative flex min-h-dvh flex-col bg-black text-white select-none"
      onMouseMove={wake}
      onClick={() => {
        if (locked) {
          unlockHint.show();
          return;
        }
        setControlsShown((v) => !v);
      }}
    >
      <input
        ref={subFileRef}
        type="file"
        accept=".srt,.vtt,text/vtt"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const loaded = await subtitleFileToVttUrl(f);
          setCustomSub(loaded);
          setCcOn(true);
          toast.success(`Loaded subtitles: ${loaded.label}`);
          e.target.value = '';
        }}
      />

      <div className="relative flex-1 flex items-center justify-center overflow-hidden">
        <video
          ref={videoRef}
          src={src || undefined}
          poster={TRANSPARENT_POSTER}
          playsInline
          autoPlay
          muted={muted}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            setDuration(v.duration || 0);
            if (search.t && search.t > 0 && search.t < (v.duration || Infinity)) {
              v.currentTime = search.t;
            }
          }}
          onTimeUpdate={(e) => setCurTime(e.currentTarget.currentTime)}
          onPlay={() => { setPlaying(true); wake(); }}
          onPause={() => { setPlaying(false); setControlsShown(true); }}
          onError={() => setVideoErr('This browser could not play this video format offline.')}
          className={`h-full w-full max-h-dvh ${fillMode ? 'object-cover' : 'object-contain'} ${ccCls}`}
        >
          {customSub && ccOn && <track kind="subtitles" label={customSub.label} src={customSub.url} default />}
        </video>

        {videoErr && (
          <div data-theme="dark" className="absolute inset-0 z-20 grid place-items-center bg-black/85 p-6 text-center">
            <div className="max-w-sm space-y-3">
              <p className="text-sm font-medium">{videoErr}</p>
              <Button variant="secondary" onClick={() => void navigate({ to: '/saved' })}>Back to Downloads</Button>
            </div>
          </div>
        )}

        {locked && unlockHint.shown && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setLocked(false); unlockHint.hide(); wake(); }}
            className="sang-over sang-over-btn sang-over-pill absolute bottom-28 left-1/2 z-30 -translate-x-1/2"
          >
            <Unlock className="h-5 w-5" /> Tap to unlock
          </button>
        )}

        {!locked && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`sang-controls absolute inset-0 z-20 flex flex-col justify-between bg-gradient-to-t from-black/80 via-transparent to-black/60 ${
              controlsShown ? '' : 'is-hidden'
            }`}
          >
            {/* Top row — YT Android mobile style: Back + title left, CC + Settings right */}
            <div
              className="flex items-center gap-2 px-3 pt-2"
              style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}
            >
              <button
                type="button"
                onClick={() => void navigate({ to: offline ? '/saved' : '/' })}
                aria-label="Back"
                className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/15 cursor-pointer"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{title}</div>
                <div className="flex items-center gap-1.5 text-[11px] text-white/75">
                  {offline ? <><WifiOff className="h-3 w-3" /> Offline solo playback</> : 'Solo playback'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (customSub) setCcOn((v) => !v);
                  else subFileRef.current?.click();
                }}
                aria-label="Captions"
                className={`grid h-10 w-10 place-items-center rounded-full hover:bg-white/15 cursor-pointer ${ccOn ? 'text-[var(--coral)]' : ''}`}
              >
                <Captions className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Video settings"
                className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/15 cursor-pointer"
              >
                <Settings className="h-5 w-5" />
              </button>
            </div>

            {/* Center playback controls */}
            <div className="flex items-center justify-center gap-8">
              <button type="button" onClick={() => skip(-10)} aria-label="Back 10s" className="grid h-12 w-12 place-items-center rounded-full bg-black/45 hover:bg-black/65 cursor-pointer">
                <RotateCcw className="h-6 w-6" />
              </button>
              <button type="button" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} className="grid h-16 w-16 place-items-center rounded-full bg-black/55 hover:bg-black/75 cursor-pointer">
                {playing ? <Pause className="h-8 w-8" fill="currentColor" /> : <Play className="h-8 w-8 ml-1" fill="currentColor" />}
              </button>
              <button type="button" onClick={() => skip(10)} aria-label="Forward 10s" className="grid h-12 w-12 place-items-center rounded-full bg-black/45 hover:bg-black/65 cursor-pointer">
                <RotateCw className="h-6 w-6" />
              </button>
            </div>

            {/* Bottom bar + flush seek */}
            <div className="px-3 pb-3 space-y-1" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
              <div className="flex items-center justify-between text-xs tabular-nums">
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/15 cursor-pointer">
                    {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                  </button>
                  <span>{formatClock(curTime)} / {formatClock(duration)}</span>
                </div>
                <button type="button" onClick={() => void toggleFs()} aria-label="Fullscreen" className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/15 cursor-pointer">
                  {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={duration || 100}
                step={0.5}
                value={curTime}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  if (videoRef.current) videoRef.current.currentTime = t;
                  setCurTime(t);
                }}
                style={{ ['--pct' as string]: `${duration ? (curTime / duration) * 100 : 0}%` }}
                className="sang-seek"
                aria-label="Seek"
              />
            </div>
          </div>
        )}
      </div>

      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Video settings">
        <div className="space-y-4 px-5 pb-4 text-sm">
          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Playback speed</div>
            <div className="grid grid-cols-4 gap-1.5">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setRate(s);
                    if (videoRef.current) videoRef.current.playbackRate = s;
                  }}
                  className={`h-9 rounded-lg border text-xs font-medium cursor-pointer ${
                    rate === s ? 'border-foreground bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'border-border hover:bg-[var(--hover)]'
                  }`}
                >
                  {s === 1 ? 'Normal' : `${s}×`}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Captions &amp; Size</div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => subFileRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> Load .srt / .vtt file
              </Button>
              {customSub && (
                <Button size="sm" variant={ccOn ? 'default' : 'secondary'} onClick={() => setCcOn((v) => !v)}>
                  <Check className="h-3.5 w-3.5" /> {customSub.label}
                </Button>
              )}
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['small', 'normal', 'large', 'huge'] as CaptionSize[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setPref('ccSize', sz)}
                  className={`h-8 rounded-lg border text-xs font-medium capitalize cursor-pointer ${
                    prefs.ccSize === sz ? 'border-foreground bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'border-border hover:bg-[var(--hover)]'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Sleep timer</div>
            <div className="grid grid-cols-4 gap-1.5">
              {([0, 15, 30, 60] as const).map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    setSleepAt(mins ? Date.now() + mins * 60_000 : null);
                    toast.info(mins ? `Sleep timer set for ${mins} min` : 'Sleep timer off');
                  }}
                  className="h-8 rounded-lg border border-border text-xs font-medium hover:bg-[var(--hover)] cursor-pointer flex items-center justify-center gap-1"
                >
                  {mins > 0 && <Moon className="h-3 w-3" />}
                  {mins === 0 ? 'Off' : `${mins}m`}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setFillMode((v) => !v)}
              className="flex flex-1 items-center justify-between rounded-xl border border-border px-3.5 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
            >
              <span>Picture: {fillMode ? 'Fill screen' : 'Fit'}</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>

          <Button
            variant="secondary"
            className="w-full"
            onClick={() => { setSettingsOpen(false); setLocked(true); unlockHint.show(); }}
          >
            <Lock className="h-4 w-4" /> Lock screen
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

// Dedicated Video details & management page (/video/$id), for both hosted Sang and PC Sang.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  Headphones,
  ListMinus,
  ListPlus,
  Pencil,
  Play,
  Trash2,
  Upload,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBytes, formatClock, tidyTitle, type LibrarySource, type LibrarySummary, type VideoAudioTrack } from '@sang/core';
import { api, ApiError } from '@/lib/api';
import { copySaid, isMaking, saveCopyAsFile } from '@/lib/copies';
import { cancelDownload, downloadJobFor, downloadsSupported, enqueueDownload, useDownloads } from '@/lib/downloads';
import { sourceOf, useLibrary } from '@/lib/media';
import { usePlayLauncher } from '@/components/library/usePlayLauncher';
import { CoverThumb } from '@/components/library/CoverThumb';
import { coverIcon, failingNote } from '@/components/library/items';
import { RenameSheet } from '@/components/library/RenameSheet';
import { SaveToPlaylistSheet } from '@/components/library/SaveToPlaylistSheet';
import { LEVEL_LABEL, LEVEL_TEXT, shareLink, VisibilityIcon, VisibilitySheet } from '@/components/Visibility';
import { WatchTogetherSheet } from '@/components/WatchTogetherSheet';
import { Button } from '@/components/ui/button';
import { Input, Sheet, Switch } from '@/components/ui/primitives';

const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'That didn’t work');

const SOURCE_LABEL: Record<string, string> = {
  youtube: 'YouTube',
  driveFile: 'Google Drive',
  link: 'Video link',
  film: 'On the PC',
};

const AUDIO_ACCEPT = '.m4a,.mp3,.wav,.ogg,.opus,.aac,.flac,audio/*';
const AUDIO_EXT_RE = /\.(m4a|mp3|wav|ogg|opus|aac|flac)$/i;
const MAX_HOSTED_AUDIO_BYTES = 100 * 1024 * 1024;
const MAX_PC_AUDIO_BYTES = 250 * 1024 * 1024;

function Row({ icon, title, sub, right, onClick, danger }: {
  icon: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
}) {
  const body = (
    <>
      <span className={`shrink-0 ${danger ? 'text-[var(--bad)]' : ''}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <b className={`block break-words text-[15px] font-medium ${danger ? 'text-[var(--bad)]' : ''}`}>{title}</b>
        {sub && <small className="block text-xs text-muted-foreground">{sub}</small>}
      </span>
      {right !== undefined ? right : onClick && !danger ? <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /> : null}
    </>
  );
  const cls = 'flex w-full items-center gap-4 px-4 py-3 text-left';
  return onClick
    ? <button type="button" onClick={onClick} className={`${cls} cursor-pointer hover:bg-[var(--hover)]`}>{body}</button>
    : <div className={cls}>{body}</div>;
}

export function VideoPage({ id }: { id: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const lib = useLibrary();
  const { launch, sheet: playSheet, saved } = usePlayLauncher();
  const downloads = useDownloads();

  const { data: video, error, isLoading } = useQuery({
    queryKey: ['video', id],
    queryFn: () => api.video(id),
    refetchInterval: (q) => (isMaking(q.state.data?.copy) ? 5000 : false),
    retry: (n, e) => !(e instanceof ApiError) && n < 2,
  });

  const [renaming, setRenaming] = useState(false);
  const [levelOpen, setLevelOpen] = useState(false);
  const [savingToPlaylist, setSavingToPlaylist] = useState(false);
  const [togetherOpen, setTogetherOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [audioBusy, setAudioBusy] = useState(false);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [audioLabel, setAudioLabel] = useState('');
  const [showLink, setShowLink] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPickedFile(null);
    setAudioLabel('');
    setShowLink(false);
  }, [id]);

  const reload = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['video', id] }),
      qc.invalidateQueries({ queryKey: ['libraries'] }),
      qc.invalidateQueries({ queryKey: ['movies'] }),
    ]);
  };

  const attempt = async (go: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await go();
      if (done) toast.success(done);
      return true;
    } catch (e) {
      toast.error(errText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const back = (
    <Link to="/library" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Library
    </Link>
  );

  if (!video) {
    return (
      <div className="mx-auto max-w-2xl px-3 pt-3 md:px-6 md:pt-5">
        {back}
        <p className="py-10 text-center text-sm text-muted-foreground">
          {isLoading ? 'Loading…' : error ? errText(error) : 'There’s no video here, or it’s private.'}
        </p>
      </div>
    );
  }

  // Merge PC localStorage custom title fallback if present.
  const localItem = !lib.hosted ? lib.videos.find((v) => v.type === video.type && (v.key === video.key || `yt:${v.id}` === video.key || `drive:${v.id}` === video.key || `url:${v.id}` === video.key || v.id === video.key)) : undefined;
  const rawName = (!video.inPlaylist && localItem?.name) || video.name || 'Video';
  const displayTitle = tidyTitle(rawName) || rawName;
  const sourceText = video.isZip ? 'Zip film' : SOURCE_LABEL[video.type] || 'Video';
  const playPath = video.type === 'film' && video.playable === false ? video.convertedTo || null : video.key;
  const resumePos = video.duration > 0 && video.pos >= video.duration - 5 ? undefined : video.pos > 30 ? video.pos : undefined;
  const pct = video.duration > 0 ? Math.min(1, Math.max(0, video.pos / video.duration)) : video.watched ? 1 : 0;

  const sourceItem: LibrarySource = {
    ...(video.mediaId ? { mediaId: video.mediaId } : {}),
    key: video.mediaId || video.key,
    type: video.type,
    id: video.type === 'youtube' ? video.key.slice(3)
      : video.type === 'driveFile' ? video.key.slice(6)
        : video.type === 'link' ? video.key.slice(4)
          : video.key,
    name: rawName,
    ...(video.url ? { url: video.url } : {}),
    ...(video.thumb !== undefined ? { thumb: video.thumb } : {}),
    ...(video.visibility ? { visibility: video.visibility } : {}),
    owned: video.owned,
    ...(video.share ? { share: video.share } : {}),
    ...(video.copy ? { copy: video.copy } : {}),
  };

  const memberPlaylists = video.lists.flatMap((lid) => {
    const p = lib.playlists.find((x) => x.id === lid);
    return p ? [p] : [];
  });

  const copy = video.copy;
  const canCopyInSang = Boolean(lib.hosted && video.copiesEnabled && (video.type === 'driveFile' || video.type === 'link'));
  const maxAudioBytes = lib.hosted ? MAX_HOSTED_AUDIO_BYTES : MAX_PC_AUDIO_BYTES;
  const dlMovie = {
    path: video.key,
    name: displayTitle,
    playable: video.playable !== false,
    ...(video.type === 'driveFile' ? { drive: true } : {}),
    ...(video.type === 'youtube' ? { yt: true } : {}),
    ...(video.type === 'link' ? { link: video.key.slice(4) } : {}),
    ...(video.convertedTo ? { convertedTo: video.convertedTo } : {}),
  };
  const dlJob = downloadJobFor(dlMovie, displayTitle)
    || (copy?.state === 'ready' && copy.src ? { movie: video.key, title: displayTitle } : null);
  const dlState = dlJob ? downloads.items.get(dlJob.movie) : undefined;
  const dlBusy = dlState?.state === 'downloading' || dlState?.state === 'queued';
  const savedPct = dlJob ? saved.find((x) => x.movie === dlJob.movie || x.path === dlJob.movie)?.pct ?? 0 : 0;

  const toggleWatched = async (next: boolean) => {
    await attempt(async () => {
      await api.markWatched([{ movie: video.key, title: rawName }], next);
      await reload();
    }, next ? 'Marked as watched' : 'Marked as not watched');
  };

  const requestCopy = async () => {
    await attempt(async () => {
      await api.saveCopy({ movie: video.key, title: rawName, why: 'asked' });
      await reload();
    }, 'Sang is saving it');
  };

  const copyLink = async () => {
    if (!video.url) return;
    try {
      await navigator.clipboard.writeText(video.url);
      toast.success('Link copied');
    } catch {
      setShowLink(true);
    }
  };

  const handlePickAudio = (file: File | null) => {
    if (!file) {
      setPickedFile(null);
      return;
    }
    if (!AUDIO_EXT_RE.test(file.name)) {
      toast.error('Upload an .m4a, .mp3, .wav, .ogg, .opus, .aac, or .flac audio file');
      return;
    }
    if (file.size <= 0) {
      toast.error('That audio file is empty');
      return;
    }
    if (file.size > maxAudioBytes) {
      toast.error(`That audio file is too large (max ${lib.hosted ? '100' : '250'} MB)`);
      return;
    }
    setPickedFile(file);
    if (!audioLabel.trim()) {
      setAudioLabel(file.name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim().slice(0, 60));
    }
  };

  const handleUploadAudio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickedFile || audioBusy) return;
    setAudioBusy(true);
    try {
      const res = await api.uploadVideoAudio({
        hosted: lib.hosted,
        mediaId: video.mediaId,
        videoId: video.id,
        file: pickedFile,
        label: audioLabel.trim() || undefined,
      });
      setPickedFile(null);
      setAudioLabel('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      toast.success('Audio track uploaded');
      if (lib.hosted && res.mediaId && res.mediaId !== id) {
        await reload();
        void navigate({ to: '/video/$id', params: { id: res.mediaId }, replace: true });
      } else {
        await reload();
      }
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setAudioBusy(false);
    }
  };

  const handleDeleteAudio = async (track: VideoAudioTrack) => {
    setAudioBusy(true);
    try {
      await api.deleteVideoAudio({
        hosted: lib.hosted,
        mediaId: track.mediaId || video.mediaId,
        trackId: track.id,
      });
      toast.success(`Removed ${track.label}`);
      await reload();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setAudioBusy(false);
    }
  };

  const handleRemoveFromPlaylist = async (playlist: LibrarySummary) => {
    await attempt(async () => {
      await lib.takeOut(playlist, sourceItem);
      await reload();
    }, `Removed from ${playlist.name}`);
  };

  const handleRemoveFromLibrary = async () => {
    await attempt(async () => {
      await lib.remove(sourceItem);
      setRemoving(false);
      void navigate({ to: '/library' });
    }, 'Removed from your Library');
  };

  const handleForgetShared = async () => {
    if (!video.mediaId) return;
    await attempt(async () => {
      lib.refresh(await api.forgetShared('media', video.mediaId!));
      void navigate({ to: '/library' });
    }, 'Taken off your list');
  };

  const needsConvert = video.type === 'film' && !playPath && !video.missing;
  const convertWorking = video.convertJob?.state === 'running'
    ? `Converting ${Math.floor(video.convertJob.pct || 0)}%`
    : video.convertJob?.state === 'queued'
      ? 'Waiting to convert'
      : '';

  return (
    <div className="mx-auto max-w-2xl px-3 pb-10 pt-3 md:px-6 md:pt-5">
      {back}

      {/* Header */}
      <header className="flex flex-col gap-3 px-1 sm:flex-row sm:items-start sm:gap-4">
        <div className="w-full max-w-[260px] shrink-0 sm:w-[220px]">
          <CoverThumb
            srcs={video.thumb ? [video.thumb] : []}
            name={displayTitle}
            icon={coverIcon(video.type)}
            badge={video.duration ? formatClock(video.duration) : undefined}
            pct={pct}
            small
            className="!rounded-xl"
          />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-[22px] font-bold leading-tight sm:text-[24px]">{displayTitle}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {sourceText}
            {video.by ? ` · by ${video.by}` : ''}
            {video.duration > 0 ? ` · ${formatClock(video.duration)}` : ''}
          </p>
          {video.failing && (
            <p className="mt-1 text-xs font-medium text-[var(--warn)]">{failingNote(sourceItem)}</p>
          )}
          {needsConvert && (
            <p className="mt-1 text-xs font-medium text-[var(--warn)]">{convertWorking || 'Needs converting to play in browsers'}</p>
          )}
          {!video.watched && video.pos > 5 && video.duration > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">Paused at {formatClock(video.pos)}</p>
          )}
        </div>
      </header>

      {/* Primary actions */}
      <div className="my-4 flex gap-2">
        {needsConvert && !convertWorking ? (
          <Button
            className="flex-1"
            disabled={busy}
            onClick={() => void attempt(async () => { await api.convertMovie(video.key); await reload(); }, 'It’s in the queue to convert')}
          >
            <Wand2 className="h-4 w-4" /> Convert it to play
          </Button>
        ) : (
          <Button
            className="flex-1"
            disabled={!playPath}
            onClick={() => playPath && launch(playPath, displayTitle, resumePos)}
          >
            <Play className="h-4 w-4" /> Play
          </Button>
        )}
        <Button
          className="flex-1"
          variant="secondary"
          disabled={!playPath}
          onClick={() => setTogetherOpen(true)}
        >
          <Users className="h-4 w-4" /> Watch in room
        </Button>
      </div>

      {/* Details & management */}
      <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
        {video.canRename && (
          <Row
            icon={<Pencil className="h-5 w-5" />}
            title="Rename"
            sub="Only its name in Sang changes. Leave empty to restore its original title"
            onClick={() => setRenaming(true)}
          />
        )}

        <Row
          icon={<Eye className="h-5 w-5" />}
          title="Watched"
          sub="Just for you. Marking it never adds it to your history"
          right={(
            <Switch
              checked={video.watched}
              disabled={busy}
              aria-label="Watched"
              onCheckedChange={(next) => void toggleWatched(next)}
            />
          )}
        />

        <Row
          icon={video.url ? <ExternalLink className="h-5 w-5" /> : <Archive className="h-5 w-5" />}
          title={`Source: ${sourceText}`}
          sub={video.isZip ? 'Plays directly from its zip playlist' : video.url || 'Stored on the PC'}
          right={video.url ? (
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => void copyLink()}
                aria-label="Copy link"
                title="Copy link"
                className="sang-icon-btn !h-9 !w-9"
              >
                <Copy className="h-4 w-4" />
              </button>
              <a
                href={video.url}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open ${sourceText} link`}
                title="Open link"
                className="sang-icon-btn !h-9 !w-9"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            </span>
          ) : null}
        />

        {showLink && video.url && (
          <div className="px-4 py-3">
            <Input readOnly value={video.url} aria-label="Video link" onFocus={(e) => e.currentTarget.select()} />
          </div>
        )}

        {lib.hosted && video.visibility && (
          <Row
            icon={<VisibilityIcon level={video.visibility} className="h-5 w-5" />}
            title={video.owned && !video.inPlaylist ? `Who can see it: ${LEVEL_LABEL[video.visibility]}` : LEVEL_LABEL[video.visibility]}
            sub={video.inPlaylist
              ? 'In a playlist, so whoever sees that playlist sees it'
              : LEVEL_TEXT.media[video.visibility]}
            onClick={video.owned && !video.inPlaylist && video.mediaId ? () => setLevelOpen(true) : undefined}
          />
        )}
      </div>

      {/* Playlists */}
      <section className="mt-6">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <h2 className="text-base font-bold">Playlists</h2>
          {lib.canManage && (
            <button type="button" onClick={() => setSavingToPlaylist(true)} className="sang-chip-btn !h-8 !text-[13px]">
              <ListPlus className="h-4 w-4" /> <span>Save to playlist</span>
            </button>
          )}
        </div>
        {memberPlaylists.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-4 text-sm text-muted-foreground">
            Not in any playlist yet.
          </p>
        ) : (
          <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
            {memberPlaylists.map((pl) => {
              const follows = Boolean(sourceOf(pl));
              const canTakeOut = Boolean(pl.mine && !follows);
              return (
                <div key={pl.id} className="flex items-center gap-3 px-4 py-3">
                  <Link to="/playlist/$id" params={{ id: pl.id }} className="min-w-0 flex-1 hover:underline">
                    <span className="block truncate text-[15px] font-medium">{pl.name}</span>
                    <small className="block text-xs text-muted-foreground">
                      {follows ? 'Follows its source' : pl.by ? `by ${pl.by}` : 'Playlist'}
                    </small>
                  </Link>
                  {canTakeOut && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemoveFromPlaylist(pl)}
                      aria-label={`Remove from ${pl.name}`}
                      title={`Remove from ${pl.name}`}
                      className="sang-chip-btn !h-8 !text-xs"
                    >
                      <ListMinus className="h-3.5 w-3.5" /> Remove
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Save in Sang & Offline downloads */}
      {(video.copiesEnabled || (dlJob && downloadsSupported())) && (
        <section className="mt-6">
          <h2 className="mb-2 px-1 text-base font-bold">Storage &amp; downloads</h2>
          <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
            {lib.hosted && video.copiesEnabled && video.type === 'youtube' && (
              <Row
                icon={<Archive className="h-5 w-5" />}
                title="Save in Sang"
                sub="YouTube doesn’t let its videos be copied to Sang’s storage. Uploaded audio tracks below still work"
              />
            )}
            {canCopyInSang && (
              <Row
                icon={<Archive className="h-5 w-5" />}
                title={copy?.state === 'ready' ? 'Saved in Sang' : 'Save in Sang'}
                sub={copy
                  ? copy.state === 'failed'
                    ? `${copy.error || 'That didn’t work'}. Tap to try again`
                    : copySaid(copy)
                  : 'Sang keeps its own copy so it plays even if the link stops'}
                onClick={!copy || copy.state === 'failed' ? () => void requestCopy() : undefined}
              />
            )}
            {canCopyInSang && copy?.state === 'ready' && copy.src && (
              <Row
                icon={<FileDown className="h-5 w-5" />}
                title="Save to device as a file"
                sub={`From Sang’s copy${copy.size ? ` · ${formatBytes(copy.size)}` : ''}`}
                onClick={() => void attempt(() => saveCopyAsFile(copy), 'Saving it to your device')}
              />
            )}
            {dlJob && downloadsSupported() && (
              <Row
                icon={dlBusy ? <X className="h-5 w-5" /> : <Download className="h-5 w-5" />}
                title={dlBusy
                  ? `Stop downloading (${dlState?.pct || 0}%)`
                  : savedPct >= 100
                    ? 'Downloaded on this device'
                    : dlState?.state === 'paused'
                      ? `Carry on downloading (${dlState.pct}%)`
                      : 'Download to this device'}
                sub={savedPct >= 100 ? 'Plays here without the internet' : 'Watch offline on this device'}
                onClick={dlBusy
                  ? () => cancelDownload(dlJob.movie)
                  : savedPct < 100
                    ? () => enqueueDownload(dlJob)
                    : undefined}
              />
            )}
          </div>
        </section>
      )}

      {/* Audio tracks */}
      <section className="mt-6">
        <div className="mb-2 px-1">
          <h2 className="text-base font-bold">Audio tracks</h2>
          <p className="text-xs text-muted-foreground">
            Attached tracks play in 1:1 sync with this video (including YouTube). Picking a track stays on your device.
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-border">
          {video.audioTracks.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">No extra audio tracks yet.</p>
          ) : (
            <div className="divide-y divide-border/60">
              {video.audioTracks.map((tr) => (
                <div key={tr.id} className="flex items-center gap-3 px-4 py-3">
                  <Headphones className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-medium">{tr.label}</div>
                    <small className="block text-xs text-muted-foreground">
                      {tr.source === 'sidecar' ? 'Sidecar file' : 'Uploaded'}
                      {tr.size ? ` · ${formatBytes(tr.size)}` : ''}
                    </small>
                  </div>
                  {tr.canDelete && (
                    <button
                      type="button"
                      disabled={audioBusy}
                      onClick={() => void handleDeleteAudio(tr)}
                      aria-label={`Remove ${tr.label}`}
                      title={`Remove ${tr.label}`}
                      className="sang-icon-btn !h-9 !w-9 text-[var(--bad)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {video.canManageAudio && (
            <div className="border-t border-border/60 bg-[var(--chip)]/40 p-4">
              {!video.audioStorage ? (
                <p className="text-xs text-muted-foreground">
                  Audio track uploads need storage configured on this Sang. You can still load a local audio file right inside the player.
                </p>
              ) : (
                <form onSubmit={(e) => void handleUploadAudio(e)} className="space-y-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={AUDIO_ACCEPT}
                    className="hidden"
                    onChange={(e) => handlePickAudio(e.target.files?.[0] || null)}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
                      <Upload className="h-3.5 w-3.5" /> {pickedFile ? 'Change file' : 'Choose audio file'}
                    </Button>
                    {pickedFile && (
                      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                        {pickedFile.name} · {formatBytes(pickedFile.size)}
                      </span>
                    )}
                  </div>
                  {pickedFile && (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        value={audioLabel}
                        maxLength={60}
                        placeholder="Track label (e.g. Hindi dub)"
                        aria-label="Track label"
                        onChange={(e) => setAudioLabel(e.target.value)}
                      />
                      <Button type="submit" disabled={audioBusy}>
                        {audioBusy ? 'Uploading…' : 'Upload track'}
                      </Button>
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    Supports .m4a, .mp3, .wav, .ogg, .opus, .aac, .flac (up to {lib.hosted ? '100' : '250'} MB).
                  </p>
                </form>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Removal / Forget */}
      {((video.owned && video.type !== 'film' && (video.mediaId || !lib.hosted)) || (!video.owned && video.visibility === 'unlisted' && video.mediaId)) && (
        <div className="mt-6 overflow-hidden rounded-xl border border-border">
          {video.owned && video.type !== 'film' ? (
            <Row
              danger
              icon={<Trash2 className="h-5 w-5" />}
              title="Remove from Library"
              sub="Takes it out of your playlists and history too"
              onClick={() => setRemoving(true)}
            />
          ) : (
            <Row
              icon={<X className="h-5 w-5" />}
              title="Take off my list"
              sub="Its link puts it back"
              onClick={() => void handleForgetShared()}
            />
          )}
        </div>
      )}

      {/* Sheets */}
      <SaveToPlaylistSheet items={savingToPlaylist ? [sourceItem] : null} onClose={() => { setSavingToPlaylist(false); void reload(); }} />
      <RenameSheet
        item={renaming ? sourceItem : null}
        onClose={() => setRenaming(false)}
        onRename={async (it, title) => {
          await lib.rename(it, title);
          await reload();
        }}
      />
      {lib.hosted && video.visibility && video.mediaId && (
        <VisibilitySheet
          open={levelOpen}
          onClose={() => setLevelOpen(false)}
          kind="media"
          name={displayTitle}
          value={video.visibility}
          {...(video.share ? { link: shareLink(video.share) } : {})}
          onChange={async (visibility) => {
            lib.refresh(await api.setMediaVisibility(video.mediaId!, visibility));
            await reload();
          }}
        />
      )}
      {playPath && (
        <WatchTogetherSheet
          open={togetherOpen}
          onClose={() => setTogetherOpen(false)}
          video={{ path: playPath, title: displayTitle, pos: resumePos }}
        />
      )}
      <Sheet open={removing} onClose={() => setRemoving(false)} title={`Remove ${displayTitle}?`}>
        <div className="space-y-4 px-5 pb-4">
          <p className="text-sm text-muted-foreground">
            It leaves your Library, your playlists, and your history.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRemoving(false)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void handleRemoveFromLibrary()}>
              <Trash2 className="h-4 w-4" /> Remove
            </Button>
          </div>
        </div>
      </Sheet>
      {playSheet}
    </div>
  );
}

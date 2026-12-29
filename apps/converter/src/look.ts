// What's in a film, going by ffprobe.
import type { Look } from '@sang/film-jobs/converter';
import { FROM_HERE, Hopeless, run, words } from './run.ts';

interface Stream {
  index: number;
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  channels?: number;
  bit_rate?: string;
  avg_frame_rate?: string;
  color_transfer?: string;
  start_time?: string;
  disposition?: Record<string, number>;
  tags?: Record<string, string>;
  side_data_list?: { dv_profile?: number }[];
}
interface Probed {
  streams: Stream[];
  chapters: { start_time?: string; tags?: { title?: string } }[];
  format: { format_name?: string; duration?: string; start_time?: string; bit_rate?: string };
}

export interface Picture {
  /** Which of the file's streams it is. */
  index: number;
  /** How its HDR is written, or null when it isn't HDR. */
  transfer: string | null;
  about: NonNullable<Look['picture']>;
}

export interface Seen {
  look: Look;
  /** When the film starts, by its file's own clock. */
  start: number;
  /** When the first thing in the file comes: then too, or a little before. See `startAt`. */
  first: number;
  picture: Picture | null;
}

const HDR = new Set(['smpte2084', 'arib-std-b67']);
/** Captions that are text. The rest are pictures of text, or teletext. */
const TEXT = new Set(
  words(
    'subrip srt ass ssa webvtt mov_text text microdvd subviewer subviewer1 sami realtext stl jacosub mpl2 pjs vplayer eia_608 hdmv_text_subtitle ttml',
  ),
);

const num = (s: string | undefined) => {
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

/**
 * What goes before `-i`, so that ffmpeg counts from the film's start, or from `at` seconds into it.
 *
 * Left alone, it counts from the first thing in the file. In an MKV that's often sound from before the start: an AAC
 * encoder needs 0.02 s to get going, which players leave out. Counting from there would make the captions and the
 * picture of every such film come that much later than they did.
 */
export function startAt({ start, first }: Seen, at = 0): string[] {
  if (at > 0) return ['-seek_timestamp', '1', '-ss', (start + at).toFixed(6)];
  return first < start ? ['-itsoffset', (first - start).toFixed(6)] : [];
}

export const pictureOf = ({ picture }: Seen): Picture => {
  if (!picture) throw new Hopeless('no_picture');
  return picture;
};

export async function probe(source: string, signal: AbortSignal): Promise<Seen> {
  const said = await run(
    'ffprobe',
    [
      ...words('-v error -show_streams -show_format -show_chapters -of json'),
      ...(source.startsWith('http:') ? FROM_HERE : []),
      source,
    ],
    signal,
  );
  const { streams = [], chapters = [], format = {} } = JSON.parse(said) as Partial<Probed>;
  // A cover isn't the picture.
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && s.codec_name);
  const first = num(format.start_time);
  const start = Math.max(first, Math.min(0, num(video?.start_time)));
  const picture = video ? pictureFrom(video, format) : null;
  return {
    start,
    first,
    picture,
    look: {
      seconds: Math.max(0, num(format.duration) - (start - first)),
      container: format.format_name ?? '',
      picture: picture?.about ?? null,
      audio: tracks(streams, 'audio')
        .filter(({ codec }) => codec !== 'unknown')
        .map(({ s, ...track }) => ({ ...track, channels: s.channels ?? 2 })),
      captions: tracks(streams, 'subtitle').map(({ s, ...track }) => ({
        ...track,
        forced: Boolean(s.disposition?.forced),
        isText: TEXT.has(track.codec),
      })),
      chapters: chapters.slice(0, 500).map((c, i) => ({
        at: Math.max(0, num(c.start_time) - start),
        title: c.tags?.title?.slice(0, 200) ?? `Chapter ${i + 1}`,
      })),
    },
  };
}

function pictureFrom(video: Stream, format: Probed['format']): Picture {
  const [top = 0, under = 0] = (video.avg_frame_rate ?? '').split('/').map(Number);
  const fps = top / under;
  const transfer = video.color_transfer && HDR.has(video.color_transfer) ? video.color_transfer : null;
  return {
    index: video.index,
    transfer,
    about: {
      codec: video.codec_name ?? '',
      width: video.width ?? 0,
      height: video.height ?? 0,
      fps: fps > 1 && fps <= 240 ? fps : 25,
      hdr: transfer !== null,
      profile5: Boolean(video.side_data_list?.some((d) => d.dv_profile === 5)),
      bitrate: Math.round((num(video.bit_rate) || num(format.bit_rate)) / 1000),
    },
  };
}

/** The tracks of a kind, numbered as ffmpeg does: `0:a:<n>`. */
const tracks = (streams: Stream[], kind: 'audio' | 'subtitle') =>
  streams
    .filter((s) => s.codec_type === kind)
    .map((s, n) => ({
      s,
      n,
      codec: s.codec_name ?? 'unknown',
      language: s.tags?.language && s.tags.language !== 'und' ? s.tags.language : null,
      title: s.tags?.title ?? null,
      isDefault: Boolean(s.disposition?.default),
    }));

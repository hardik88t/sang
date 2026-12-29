// What a film's file has in it. Browsers play what they can and keep quiet about the rest: a film with AC-3
// sound plays mute, one with an HEVC picture plays black. So its header is read here before anyone sees that.
import type { AudioCodec, VideoCodec } from 'mediabunny';
import { type FileSource, type MediaTools, openMedia } from '../sound/tools.ts';

export interface PictureInside {
  codec: VideoCodec | null;
  /** As the browser wants to be asked about it: avc1.64001f. Empty when the file doesn't say. */
  exact: string;
}
export interface SoundInside {
  /** 1 for the file's first sound track. */
  number: number;
  codec: AudioCodec | null;
  exact: string;
  /** Three letters, or 'und'. */
  language: string;
  name: string;
  /** The file says this is the one to play. */
  first: boolean;
}
export interface Inside {
  /** The kind of file, as the browser wants to be asked about it. */
  type: string;
  picture: PictureInside | null;
  sounds: SoundInside[];
}

/** Reads only the file's header. */
export async function lookInside(source: FileSource, tools: MediaTools): Promise<Inside> {
  const { input } = openMedia(await tools.media(), source);
  try {
    const [format, picture, sounds] = await Promise.all([
      input.getFormat(),
      input.getPrimaryVideoTrack(),
      input.getAudioTracks(),
    ]);
    const exactly = (track: { getCodecParameterString(): Promise<string | null> }) =>
      track.getCodecParameterString().then(
        (exact) => exact ?? '',
        () => '',
      );
    return {
      type: format.mimeType.replace('video/quicktime', 'video/mp4'),
      picture: picture && { codec: await picture.getCodec(), exact: await exactly(picture) },
      sounds: await Promise.all(
        sounds.map(async (track) => ({
          number: track.number,
          codec: await track.getCodec(),
          exact: await exactly(track),
          language: (await track.getLanguageCode()) || 'und',
          name: (await track.getName())?.trim() ?? '',
          first: (await track.getDisposition()).default,
        })),
      ),
    };
  } finally {
    input.dispose();
  }
}

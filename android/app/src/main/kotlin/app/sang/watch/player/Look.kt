package app.sang.watch.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.ColorInfo
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import app.sang.core.bridge.CaptionKind
import app.sang.core.bridge.CaptionTrack
import app.sang.core.bridge.PictureTrack
import app.sang.core.bridge.PlayerLook
import app.sang.core.bridge.SoundTrack
import kotlin.math.roundToInt

/** The tracks of one kind, in the order of the file. Android has them by which decoder takes them; their names are numbers. */
@OptIn(UnstableApi::class)
fun Tracks.of(kind: Int): List<Tracks.Group> =
    groups.filter { it.type == kind }.sortedBy { it.mediaTrackGroup.id.toIntOrNull() ?: 0 }

private val PICTURES = setOf(
    MimeTypes.APPLICATION_PGS, MimeTypes.APPLICATION_VOBSUB, MimeTypes.APPLICATION_DVBSUBS,
)

/** What's in a film, in the bridge's words. */
@OptIn(UnstableApi::class)
fun lookOf(tracks: Tracks, length: Double?): PlayerLook {
    fun Format.language() = language?.takeIf { it != C.LANGUAGE_UNDETERMINED }
    return PlayerLook(
        length = length,
        picture = tracks.of(C.TRACK_TYPE_VIDEO).firstOrNull()?.let {
            val format = it.getTrackFormat(0)
            PictureTrack(
                codec = format.sampleMimeType.orEmpty(),
                w = (format.width.coerceAtLeast(0) * format.pixelWidthHeightRatio).roundToInt(),
                h = format.height.coerceAtLeast(0),
                hdr = ColorInfo.isTransferHdr(format.colorInfo),
                plays = it.isTrackSupported(0),
            )
        },
        sounds = tracks.of(C.TRACK_TYPE_AUDIO).mapIndexed { i, it ->
            val format = it.getTrackFormat(0)
            SoundTrack(
                n = i + 1,
                codec = format.sampleMimeType.orEmpty(),
                language = format.language(),
                title = format.label,
                channels = format.channelCount.coerceAtLeast(0),
                plays = it.isTrackSupported(0),
                usual = it.isSelected,
            )
        },
        captions = tracks.of(C.TRACK_TYPE_TEXT).mapIndexed { i, it ->
            val format = it.getTrackFormat(0)
            // They're turned into one kind while they're read; what they were is kept here.
            val codec = if (format.sampleMimeType == MimeTypes.APPLICATION_MEDIA3_CUES) format.codecs else format.sampleMimeType
            CaptionTrack(
                n = i + 1,
                codec = codec.orEmpty(),
                language = format.language(),
                title = format.label,
                kind = if (codec in PICTURES) CaptionKind.PICTURES else CaptionKind.WORDS,
                plays = it.isTrackSupported(0),
                usual = format.selectionFlags and C.SELECTION_FLAG_DEFAULT != 0,
                forced = format.selectionFlags and C.SELECTION_FLAG_FORCED != 0,
            )
        },
    )
}

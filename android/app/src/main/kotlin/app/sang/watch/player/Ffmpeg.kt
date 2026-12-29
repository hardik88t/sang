package app.sang.watch.player

import android.view.Surface
import androidx.annotation.OptIn
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer

/** The decoders that come with the app, for what a phone lacks: android/decoders. `at` is what [open] gave. */
@OptIn(UnstableApi::class)
internal object Ffmpeg {
    init {
        System.loadLibrary("decoders")
    }

    const val BROKEN_PIECE = -1
    const val FAILED = -2
    /** So many pictures can wait to be shown. */
    const val PLACES = 4

    private val NAMES = mapOf(
        MimeTypes.AUDIO_AC3 to "ac3",
        MimeTypes.AUDIO_E_AC3 to "eac3",
        MimeTypes.AUDIO_E_AC3_JOC to "eac3",
        MimeTypes.AUDIO_DTS to "dca",
        MimeTypes.AUDIO_DTS_HD to "dca",
        MimeTypes.AUDIO_DTS_EXPRESS to "dca",
        MimeTypes.AUDIO_TRUEHD to "truehd",
        MimeTypes.AUDIO_MPEG_L1 to "mp2float",
        MimeTypes.AUDIO_MPEG_L2 to "mp2float",
        MimeTypes.AUDIO_MPEG to "mp3float",
        MimeTypes.AUDIO_AAC to "aac",
        MimeTypes.VIDEO_H264 to "h264",
        MimeTypes.VIDEO_H265 to "hevc",
        MimeTypes.VIDEO_AV1 to "libdav1d",
        MimeTypes.VIDEO_MPEG to "mpeg1video",
        MimeTypes.VIDEO_MPEG2 to "mpeg2video",
        MimeTypes.VIDEO_MP4V to "mpeg4",
        MimeTypes.VIDEO_DIVX to "mpeg4",
        MimeTypes.VIDEO_H263 to "h263",
        MimeTypes.VIDEO_MP42 to "msmpeg4v2",
        MimeTypes.VIDEO_MP43 to "msmpeg4v3",
        MimeTypes.VIDEO_VC1 to "vc1",
    )

    /** Null: it can't. */
    fun nameOf(format: Format): String? = NAMES[format.sampleMimeType]

    external fun open(name: String, extra: ByteArray?, rate: Int, channels: Int, threads: Int): Long
    external fun close(at: Long)
    external fun flush(at: Long)

    /** How many bytes of plain sound are ready, for [takeSound], or below 0. */
    external fun decodeSound(at: Long, data: ByteBuffer, size: Int): Int
    external fun takeSound(at: Long, into: ByteBuffer)
    external fun soundRate(at: Long): Int
    external fun soundChannels(at: Long): Int

    /** 1: a picture lies in `place`, and `about` holds its moment, width and height. 0: it comes with a later piece. */
    external fun decodePicture(at: Long, data: ByteBuffer, size: Int, time: Long, place: Int, about: LongArray): Int
    external fun letGo(at: Long, place: Int)
    external fun show(at: Long, place: Int, surface: Surface): Boolean
}

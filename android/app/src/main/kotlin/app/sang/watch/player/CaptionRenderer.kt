package app.sang.watch.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.text.Cue
import androidx.media3.common.util.UnstableApi
import androidx.media3.decoder.DecoderInputBuffer
import androidx.media3.exoplayer.BaseRenderer
import androidx.media3.exoplayer.RendererCapabilities
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.extractor.text.CueDecoder
import androidx.media3.extractor.text.CuesWithTiming

/**
 * Reads the caption track that's on. Words go to the page as soon as they're read, with their times: it draws them,
 * like the captions of every other film. Pictures of words are drawn here, when it's their time.
 * Everything but the constructor and [delay] runs on the player's own thread.
 */
@OptIn(UnstableApi::class)
class CaptionRenderer(
    private val words: (track: String?, from: Double, to: Double?, text: String) -> Unit,
    private val draw: (List<Cue>) -> Unit,
) : BaseRenderer(C.TRACK_TYPE_TEXT) {
    /** Seconds later than the file says. */
    @Volatile var delay = 0.0

    private val decoder = CueDecoder()
    private val buffer = DecoderInputBuffer(DecoderInputBuffer.BUFFER_REPLACEMENT_MODE_NORMAL)
    private val pictures = ArrayDeque<CuesWithTiming>()
    private var drawn: CuesWithTiming? = null
    private var allRead = false
    private var track: String? = null

    override fun getName() = "SangCaptions"

    override fun supportsFormat(format: Format): Int = RendererCapabilities.create(
        when {
            format.sampleMimeType == MimeTypes.APPLICATION_MEDIA3_CUES -> C.FORMAT_HANDLED
            MimeTypes.isText(format.sampleMimeType) -> C.FORMAT_UNSUPPORTED_SUBTYPE
            else -> C.FORMAT_UNSUPPORTED_TYPE
        },
    )

    override fun onStreamChanged(formats: Array<Format>, startPositionUs: Long, offsetUs: Long, mediaPeriodId: MediaSource.MediaPeriodId) {
        track = formats.first().id
        forget()
    }

    override fun onPositionReset(positionUs: Long, joining: Boolean, sampleStreamIsResetToKeyFrame: Boolean) = forget()

    override fun onDisabled() = forget()

    private fun forget() {
        pictures.clear()
        allRead = false
        show(null)
    }

    override fun render(positionUs: Long, elapsedRealtimeUs: Long) {
        while (!allRead && pictures.size < PICTURES_AHEAD) {
            buffer.clear()
            when (readSource(formatHolder, buffer, 0)) {
                C.RESULT_NOTHING_READ -> break
                C.RESULT_BUFFER_READ -> if (buffer.isEndOfStream) allRead = true else take()
            }
        }
        val now = positionUs - streamOffsetUs - (delay * C.MICROS_PER_SECOND).toLong()
        while (pictures.size > 1 && pictures[1].startTimeUs <= now) pictures.removeFirst()
        show(pictures.firstOrNull()?.takeIf { it.startTimeUs <= now && (it.durationUs == C.TIME_UNSET || now < it.endTimeUs) })
    }

    private fun take() {
        buffer.flip()
        val data = checkNotNull(buffer.data)
        val read = decoder.decode(buffer.timeUs - streamOffsetUs, data.array(), data.arrayOffset(), data.limit())
        // An empty one ends the picture before it.
        if (read.cues.isEmpty() || read.cues.any { it.bitmap != null }) pictures += read
        val text = read.cues.mapNotNull { it.text?.toString()?.trim() }.filter(String::isNotEmpty).joinToString("\n")
        val to = if (read.durationUs == C.TIME_UNSET) null else read.endTimeUs / SECOND
        if (text.isNotEmpty()) words(track, read.startTimeUs / SECOND, to, text)
    }

    private fun show(next: CuesWithTiming?) {
        if (next === drawn) return
        drawn = next
        draw(next?.cues.orEmpty())
    }

    override fun isReady() = true

    /** Captions never keep a film from ending. */
    override fun isEnded() = true

    private companion object {
        const val SECOND = 1_000_000.0

        /** A picture of words can take 2 MB, and a film has thousands. */
        const val PICTURES_AHEAD = 8
    }
}

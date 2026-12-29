package app.sang.watch.player

import android.view.Surface
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.decoder.DecoderException
import androidx.media3.decoder.DecoderInputBuffer
import androidx.media3.decoder.DecoderOutputBuffer
import androidx.media3.decoder.SimpleDecoder
import androidx.media3.decoder.SimpleDecoderOutputBuffer
import androidx.media3.decoder.VideoDecoderOutputBuffer

// Media3's way of running a decoder on a thread of its own, around FFmpeg.

@OptIn(UnstableApi::class)
internal abstract class FfmpegDecoder<O : DecoderOutputBuffer>(private val format: Format, inputs: Int, outputs: Array<O?>) :
    SimpleDecoder<DecoderInputBuffer, O, DecoderException>(empty(arrayOfNulls(inputs)), empty(outputs)) {
    private val name = Ffmpeg.nameOf(format) ?: throw DecoderException("No decoder for ${format.sampleMimeType}")
    protected var at = open()
        private set

    init {
        setInitialInputBufferSize(if (format.maxInputSize != Format.NO_VALUE) format.maxInputSize else FIRST_SIZE)
    }

    private fun open(): Long {
        val extra = format.initializationData.takeIf { it.isNotEmpty() }?.reduce(ByteArray::plus)
        val threads = Runtime.getRuntime().availableProcessors().coerceIn(1, 8)
        return Ffmpeg.open(name, extra, format.sampleRate.coerceAtLeast(0), format.channelCount.coerceAtLeast(0), threads)
            .also { if (it == 0L) throw DecoderException("FFmpeg can't open $name") }
    }

    override fun getName() = "FFmpeg $name"
    override fun createInputBuffer() = DecoderInputBuffer(DecoderInputBuffer.BUFFER_REPLACEMENT_MODE_DIRECT)
    override fun createUnexpectedDecodeException(error: Throwable) = DecoderException("FFmpeg $name", error)

    override fun decode(inputBuffer: DecoderInputBuffer, outputBuffer: O, reset: Boolean): DecoderException? {
        if (reset) {
            // What TrueHD remembers from before a jump isn't all let go by a flush.
            if (format.sampleMimeType == MimeTypes.AUDIO_TRUEHD) {
                release(at)
                at = open()
            } else {
                Ffmpeg.flush(at)
            }
        }
        val data = checkNotNull(inputBuffer.data)
        val done = decode(inputBuffer, outputBuffer, data.limit())
        if (done > 0) return null
        // A broken piece makes a click or a missing picture, not the end of the film.
        outputBuffer.shouldBeSkipped = true
        return if (done == 0 || done == Ffmpeg.BROKEN_PIECE) null else DecoderException("FFmpeg $name failed")
    }

    /** Above 0 when `output` is filled. */
    protected abstract fun decode(input: DecoderInputBuffer, output: O, size: Int): Int

    override fun release() {
        super.release()
        release(at)
    }

    private fun release(one: Long) {
        at = 0
        if (one != 0L) Ffmpeg.close(one)
    }

    private companion object {
        const val FIRST_SIZE = 64 * 1024

        /** Media3 fills them itself. */
        @Suppress("UNCHECKED_CAST")
        fun <T> empty(places: Array<T?>) = places as Array<T>
    }
}

@OptIn(UnstableApi::class)
internal class SoundDecoder(format: Format) : FfmpegDecoder<SimpleDecoderOutputBuffer>(format, 16, arrayOfNulls(16)) {
    /** Known once the first piece is decoded. */
    @Volatile var rate = 0
        private set
    @Volatile var channels = 0
        private set

    override fun createOutputBuffer() = SimpleDecoderOutputBuffer(::releaseOutputBuffer)

    override fun decode(input: DecoderInputBuffer, output: SimpleDecoderOutputBuffer, size: Int): Int {
        val bytes = Ffmpeg.decodeSound(at, checkNotNull(input.data), size)
        if (bytes <= 0) return bytes
        Ffmpeg.takeSound(at, output.init(input.timeUs, bytes))
        rate = Ffmpeg.soundRate(at)
        channels = Ffmpeg.soundChannels(at)
        return bytes
    }
}

/** A picture stays where FFmpeg put it until its moment comes. Here is only which one it is. */
@OptIn(UnstableApi::class)
internal class Picture(val place: Int, owner: Owner<VideoDecoderOutputBuffer>, private val gone: (Int) -> Unit) : VideoDecoderOutputBuffer(owner) {
    override fun clear() {
        super.clear()
        gone(place)
    }
}

@OptIn(UnstableApi::class)
internal class PictureDecoder(format: Format) : FfmpegDecoder<VideoDecoderOutputBuffer>(format, 8, arrayOfNulls(Ffmpeg.PLACES)) {
    private val about = LongArray(3)
    private var places = 0

    // Called for each place, by the class above this one, before anything here has its value.
    override fun createOutputBuffer() = Picture(places++, ::releaseOutputBuffer) { if (at != 0L) Ffmpeg.letGo(at, it) }

    override fun decode(input: DecoderInputBuffer, output: VideoDecoderOutputBuffer, size: Int): Int {
        val done = Ffmpeg.decodePicture(at, checkNotNull(input.data), size, input.timeUs, (output as Picture).place, about)
        if (done <= 0) return done
        val (time, width, height) = about
        output.init(time, C.VIDEO_OUTPUT_MODE_SURFACE_YUV, null)
        output.width = width.toInt()
        output.height = height.toInt()
        output.format = input.format
        // After a jump: Media3 looks at what went in, but this is an earlier picture that was still inside.
        if (!isAtLeastOutputStartTimeUs(time)) output.shouldBeSkipped = true
        return done
    }

    fun show(picture: VideoDecoderOutputBuffer, surface: Surface) {
        if (!Ffmpeg.show(at, (picture as Picture).place, surface)) throw DecoderException("The picture can't be shown")
    }
}

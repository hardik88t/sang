package app.sang.watch.player

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.Parcel
import android.view.Surface
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.decoder.CryptoConfig
import androidx.media3.decoder.VideoDecoderOutputBuffer
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.RendererCapabilities
import androidx.media3.exoplayer.audio.AudioRendererEventListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DecoderAudioRenderer
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.text.TextOutput
import androidx.media3.exoplayer.video.DecoderVideoRenderer
import androidx.media3.exoplayer.video.VideoRendererEventListener

/**
 * The phone's own decoders first, then those that come with the app: AC-3, DTS and TrueHD aren't on every phone.
 * `byItself`: the app's own first, because the phone's gave up on this film.
 */
@OptIn(UnstableApi::class)
internal class Renderers(context: Context, private val byItself: Boolean, private val captions: Renderer) : DefaultRenderersFactory(context) {
    init {
        setEnableDecoderFallback(true)
        // The page changes the speed a little all the time to stay with the room: that has to work at once.
        setEnableAudioOutputPlaybackParameters(true)
    }

    override fun buildVideoRenderers(
        context: Context, extensionRendererMode: Int, mediaCodecSelector: MediaCodecSelector, enableDecoderFallback: Boolean,
        eventHandler: Handler, eventListener: VideoRendererEventListener, allowedVideoJoiningTimeMs: Long, out: ArrayList<Renderer>,
    ) {
        super.buildVideoRenderers(context, extensionRendererMode, mediaCodecSelector, enableDecoderFallback, eventHandler, eventListener, allowedVideoJoiningTimeMs, out)
        out.add(if (byItself) 0 else out.size, PictureRenderer(allowedVideoJoiningTimeMs, eventHandler, eventListener))
    }

    override fun buildAudioRenderers(
        context: Context, extensionRendererMode: Int, mediaCodecSelector: MediaCodecSelector, enableDecoderFallback: Boolean,
        audioSink: AudioSink, eventHandler: Handler, eventListener: AudioRendererEventListener, out: ArrayList<Renderer>,
    ) {
        // The list already has the pictures.
        val first = out.size
        super.buildAudioRenderers(context, extensionRendererMode, mediaCodecSelector, enableDecoderFallback, audioSink, eventHandler, eventListener, out)
        out.add(if (byItself) first else out.size, SoundRenderer(eventHandler, eventListener, audioSink))
    }

    /** Always as plain sound: what a TV or a headset decodes by itself can't change its speed or be turned down. */
    @Suppress("DEPRECATION") // Only without a context does it leave those out.
    override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParameters: Boolean): AudioSink =
        DefaultAudioSink.Builder().setEnableAudioOutputPlaybackParameters(enableAudioOutputPlaybackParameters).build()

    override fun buildTextRenderers(context: Context, output: TextOutput, outputLooper: Looper, extensionRendererMode: Int, out: ArrayList<Renderer>) {
        out += captions
    }
}

@OptIn(UnstableApi::class)
private class SoundRenderer(handler: Handler, listener: AudioRendererEventListener, sink: AudioSink) : DecoderAudioRenderer<SoundDecoder>(handler, listener, sink) {
    override fun getName() = "FFmpeg sound"

    override fun supportsFormatInternal(format: Format): Int = when {
        !MimeTypes.isAudio(format.sampleMimeType) -> C.FORMAT_UNSUPPORTED_TYPE
        Ffmpeg.nameOf(format) == null -> C.FORMAT_UNSUPPORTED_SUBTYPE
        format.cryptoType != C.CRYPTO_TYPE_NONE -> C.FORMAT_UNSUPPORTED_DRM
        else -> C.FORMAT_HANDLED
    }

    override fun createDecoder(format: Format, cryptoConfig: CryptoConfig?) = SoundDecoder(format)

    override fun getOutputFormat(decoder: SoundDecoder): Format = Util.getPcmFormat(C.ENCODING_PCM_16BIT, decoder.channels, decoder.rate)
}

/** The same surface, with a life of its own. */
private fun Surface.again(): Surface {
    val parcel = Parcel.obtain()
    try {
        writeToParcel(parcel, 0)
        parcel.setDataPosition(0)
        return Surface.CREATOR.createFromParcel(parcel)
    } finally {
        parcel.recycle()
    }
}

@OptIn(UnstableApi::class)
private class PictureRenderer(joiningMs: Long, handler: Handler, listener: VideoRendererEventListener) : DecoderVideoRenderer(joiningMs, handler, listener, DROPPED) {
    private var decoder: PictureDecoder? = null
    /** The player's surface, and our own hold on it. */
    private var held: Pair<Surface, Surface>? = null

    override fun getName() = "FFmpeg pictures"

    override fun supportsFormat(format: Format): Int = RendererCapabilities.create(
        when {
            !MimeTypes.isVideo(format.sampleMimeType) -> C.FORMAT_UNSUPPORTED_TYPE
            Ffmpeg.nameOf(format) == null -> C.FORMAT_UNSUPPORTED_SUBTYPE
            format.cryptoType != C.CRYPTO_TYPE_NONE -> C.FORMAT_UNSUPPORTED_DRM
            else -> C.FORMAT_HANDLED
        },
    )

    override fun createDecoder(format: Format, cryptoConfig: CryptoConfig?) = PictureDecoder(format).also { decoder = it }

    override fun renderOutputBufferToSurface(outputBuffer: VideoDecoderOutputBuffer, surface: Surface) {
        if (held?.first !== surface) {
            letGo()
            held = surface to surface.again()
        }
        checkNotNull(decoder).show(outputBuffer, checkNotNull(held).second)
        outputBuffer.release()
    }

    /** Who puts pictures on a surface as we do keeps it until its hold is gone. The next film's decoder has to have it. */
    private fun letGo() {
        held?.second?.release()
        held = null
    }

    override fun onDisabled() {
        super.onDisabled()
        letGo()
    }

    override fun setDecoderOutputMode(outputMode: Int) = Unit // There is one way: onto the surface.

    private companion object {
        /** So many pictures too late, and it says so once. */
        const val DROPPED = 50
    }
}

package app.sang.watch.player

import android.content.Context
import android.webkit.WebSettings
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.text.TextOutput
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import app.sang.core.bridge.BridgeFailure
import app.sang.core.bridge.ErrorCode
import app.sang.core.bridge.PlayerCaptions
import app.sang.core.bridge.PlayerFilm
import app.sang.core.bridge.PlayerGlance
import app.sang.core.bridge.PlayerLook
import app.sang.core.bridge.PlayerOpen
import app.sang.core.bridge.PlayerPhase
import app.sang.core.bridge.PlayerPicture
import app.sang.core.bridge.PlayerSound
import app.sang.core.bridge.PlayerState
import app.sang.core.bridge.PlayerWords
import app.sang.core.films.mayAsk
import app.sang.watch.BuildConfig
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Android's own player, for films the page can't play. The page decides everything: when it plays, where, how fast.
 * Here is only the doing, and saying at which moment the picture is where. One film at a time.
 */
@OptIn(UnstableApi::class)
class FilmPlayer(
    private val context: Context,
    private val under: Under,
    private val scope: CoroutineScope,
    private val tell: (PlayerState) -> Unit,
    private val words: (PlayerWords) -> Unit,
) {
    /** One film in the phone's player, from the moment it's asked for until it's let go. */
    private inner class Loaded(val film: PlayerFilm, at: Double, val byItself: Boolean, val tracks: CompletableDeferred<Unit>) : Player.Listener {
        val captions = CaptionRenderer(
            words = { track, from, to, text -> scope.launch { heard(this@Loaded, track, from, to, text) } },
            draw = { cues -> scope.launch { if (loaded === this@Loaded) under.draw(cues) } },
        )
        val player: ExoPlayer = ExoPlayer.Builder(context, Renderers(context, byItself, captions), DefaultMediaSourceFactory(source(film), KINDS))
            // Or the comments in stereo would win from the film's own sound in 5.1.
            .setTrackSelector(DefaultTrackSelector(context, DefaultTrackSelector.Parameters.Builder().setConstrainAudioChannelCountToDeviceCapabilities(false).build()))
            // Who else makes a sound is the page's business: it hears of it from MediaControls.
            .setAudioAttributes(MOVIE, false)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        /** How many pictures there were, and when the last one was to be on the screen. Null: the film was let go. */
        val pictures = MutableStateFlow<Pair<Int, Long>?>(0 to 0L)
        var seeking = true
        private var drawn = false
        var failed: ErrorCode? = null
        /** Where it stands, until it goes on from there. */
        private var from: Long? = at.ms

        /**
         * The sound of some phones starts half a second after it's told to, and the film stands still until then. The page
         * counts on by itself from what it hears, so it isn't told that it plays before it does. Where a film has no sound
         * for a while nothing says that it started, but its place does.
         */
        val moves get() = player.isPlaying && (from?.let { player.currentPosition - it > SURELY || !player.currentTracks.isTypeSelected(C.TRACK_TYPE_AUDIO) } ?: true)

        init {
            player.addListener(this)
            player.addAnalyticsListener(object : AnalyticsListener {
                override fun onAudioPositionAdvancing(eventTime: AnalyticsListener.EventTime, playoutStartSystemTimeMs: Long) {
                    from = null
                    if (loaded === this@Loaded) say()
                }
            })
            player.setVideoSurfaceView(under.picture)
            player.setVideoFrameMetadataListener { from, due, _, _ ->
                pictures.update { now -> now?.let { it.first + 1 to due } }
                onPicture?.invoke(from, due)
            }
            player.setMediaItem(MediaItem.fromUri(film.url), at.ms)
            player.prepare()
        }

        fun seek(to: Double) {
            // Less than a picture away is where it is already, and no other picture would come.
            if (abs(to.ms - player.currentPosition) < 20) return
            seeking = true
            drawn = false
            from = to.ms
            player.seekTo(to.ms)
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (!isPlaying) from = player.currentPosition
        }

        override fun onTracksChanged(tracks: Tracks) {
            if (loaded !== this || tracks.isEmpty) return
            this.tracks.complete(Unit)
            // What was asked for before the file was read.
            setUp()
        }

        override fun onRenderedFirstFrame() {
            drawn = true
        }

        override fun onPlayerError(error: PlaybackException) {
            if (loaded !== this) return
            // What this phone's own decoder can't take, the one that came with the app often can.
            if (error.errorCode in DECODER_ERRORS && !byItself) return again(this)
            failed = whyOf(error)
            tracks.completeExceptionally(BridgeFailure(whyOf(error), error.errorCodeName))
        }

        override fun onEvents(player: Player, events: Player.Events) {
            if (loaded !== this) return
            // In its last moment a film may have no picture left to wait for, and nothing says so.
            val atEnd = player.duration != C.TIME_UNSET && player.duration - player.currentPosition < LAST
            val still = player.playbackState == Player.STATE_READY && (drawn || !shows || atEnd)
            if (still || player.playbackState == Player.STATE_ENDED) seeking = false
            say()
        }

        /** With the screen off there's no picture to wait for. */
        private val shows get() = player.currentTracks.isTypeSelected(C.TRACK_TYPE_VIDEO) && under.picture.holder.surface.isValid
    }

    private var loaded: Loaded? = null
    private var turn: Int? = null
    private var rate = 1.0
    private var sound = PlayerSound(volume = 1.0, muted = false)
    private var captions = PlayerCaptions(delay = 0.0)
    private var clock: Job? = null

    /** For tests, which look at what it really decodes and shows. */
    internal val inside: ExoPlayer? get() = loaded?.player

    /** For tests: the moment in the film (microseconds) of each picture, and when it's to be on the screen (nanoseconds). */
    internal var onPicture: ((from: Long, due: Long) -> Unit)? = null

    /** For tests: as if the phone had no decoder that works. */
    internal var alwaysByItself = false

    suspend fun look(film: PlayerFilm): PlayerLook {
        val here = load(film, 0.0)
        here.tracks.await()
        val length = here.player.duration
        return lookOf(here.player.currentTracks, if (length == C.TIME_UNSET) null else length / 1000.0)
    }

    fun open(ask: PlayerOpen) {
        val here = loaded
        // `look` has it half open.
        if (here != null && turn == null && here.film == ask.film && here.failed == null) here.seek(ask.at) else load(ask.film, ask.at)
        turn = ask.turn
        rate = ask.rate
        sound = PlayerSound(volume = 1.0, muted = false)
        captions = PlayerCaptions(delay = 0.0)
        setUp()
        // The place moves by itself while it plays. Said once a second, and at once when anything changes.
        clock?.cancel()
        clock = scope.launch {
            while (true) {
                delay(1_000)
                if (loaded?.player?.run { isPlaying || isLoading } == true) say()
            }
        }
        say()
    }

    fun play() = with { play() }

    fun pause() = with { pause() }

    fun seek(to: Double) {
        loaded?.seek(to)
        say()
    }

    fun rate(to: Double) {
        rate = to
        setUp()
    }

    fun sound(to: PlayerSound) {
        sound = to
        setUp()
    }

    fun captions(to: PlayerCaptions) {
        captions = to
        setUp()
    }

    fun close() {
        // Whoever still waits to hear what's in it.
        loaded?.tracks?.completeExceptionally(BridgeFailure(ErrorCode.FAILED, "closed"))
        clock?.cancel()
        turn = null
        letGo()
    }

    /** The next one that comes on, small. It is asked for again each time, so a page that is busy just gets fewer. */
    suspend fun picture(ask: PlayerGlance): PlayerPicture {
        var after = ask.after ?: 0
        while (true) {
            val gone = BridgeFailure(ErrorCode.GONE, "no film")
            val (n, due) = (loaded ?: throw gone).pictures.first { it == null || it.first != after } ?: throw gone
            delay(((due - System.nanoTime()) / 1_000_000).coerceIn(0, 100))
            under.copy(ask.w.coerceIn(16, 1280), ask.h.coerceIn(16, 1280))?.let { return PlayerPicture(n, it) }
            after = n
        }
    }

    private fun letGo() {
        loaded?.pictures?.value = null
        loaded?.player?.release()
        loaded = null
        under.draw(emptyList())
    }

    private fun with(what: ExoPlayer.() -> Unit) {
        loaded?.player?.what()
    }

    private fun load(film: PlayerFilm, at: Double): Loaded {
        close()
        return Loaded(film, at, alwaysByItself, CompletableDeferred()).also { loaded = it }
    }

    /** The same film at the same place, decoded by the app itself. */
    private fun again(old: Loaded) {
        val (playing, at) = old.player.playWhenReady to old.player.currentPosition / 1000.0
        letGo()
        val next = Loaded(old.film, at, byItself = true, old.tracks).also { loaded = it }
        setUp()
        next.player.playWhenReady = playing
    }

    /** Everything that was asked for, on whichever player is on now. */
    private fun setUp() = with {
        setPlaybackSpeed(rate.toFloat())
        volume = if (sound.muted) 0f else sound.volume.toFloat()
        loaded?.captions?.delay = captions.delay
        val wanted = trackSelectionParameters.buildUpon().clearOverrides().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, captions.track == null)
        for ((kind, n) in listOf(C.TRACK_TYPE_AUDIO to sound.track, C.TRACK_TYPE_TEXT to captions.track)) {
            val track = n?.let { currentTracks.of(kind).getOrNull(it - 1) } ?: continue
            wanted.setOverrideForType(TrackSelectionOverride(track.mediaTrackGroup, 0))
        }
        trackSelectionParameters = wanted.build()
    }

    /** `track`: its name in the file. The one that's asked for can be another by now. */
    private fun heard(from: Loaded, track: String?, start: Double, end: Double?, text: String) {
        if (loaded !== from) return
        val n = from.player.currentTracks.of(C.TRACK_TYPE_TEXT).indexOfFirst { it.getTrackFormat(0).id == track } + 1
        words(PlayerWords(turn ?: return, n, start, end, text))
    }

    private fun say() {
        val here = loaded ?: return
        val now = here.player
        // Read together: the page counts on from here by itself.
        val (at, wall) = now.currentPosition / 1000.0 to System.currentTimeMillis()
        tell(
            PlayerState(
                turn = turn ?: return,
                state = when {
                    here.failed != null -> PlayerPhase.FAILED
                    now.playbackState == Player.STATE_ENDED -> PlayerPhase.ENDED
                    now.playbackState == Player.STATE_READY -> PlayerPhase.READY
                    else -> PlayerPhase.LOADING
                },
                playing = here.moves,
                seeking = here.seeking && here.failed == null,
                at = at,
                atWall = wall,
                rate = now.playbackParameters.speed.toDouble(),
                length = now.duration.takeIf { it != C.TIME_UNSET }?.let { it / 1000.0 },
                loaded = listOf(listOf(at, maxOf(at, now.bufferedPosition / 1000.0))),
                // As it's shown: old films can have pixels that aren't square.
                w = (now.videoSize.width * dots(now)).roundToInt(),
                h = now.videoSize.height,
                why = here.failed,
            ),
        )
    }

    /** Their width for their height. The phone's decoders say it, the app's own leave it to the file. */
    private fun dots(now: ExoPlayer) = now.videoSize.pixelWidthHeightRatio.takeIf { it != 1f } ?: now.videoFormat?.pixelWidthHeightRatio ?: 1f

    private fun source(film: PlayerFilm): DefaultHttpDataSource.Factory {
        // A saved film comes from the app itself.
        if (!film.url.startsWith("http://127.0.0.1:") && !mayAsk(film.url, BuildConfig.ORIGIN)) throw BridgeFailure(ErrorCode.BAD_REQUEST, "url")
        return DefaultHttpDataSource.Factory()
            .setUserAgent(WebSettings.getDefaultUserAgent(context))
            .setDefaultRequestProperties(film.referer?.let { mapOf("Referer" to it) }.orEmpty())
    }

    private companion object {
        /** In .ts files DTS and some captions of broadcasts have the same mark. Films have DTS. */
        val KINDS = DefaultExtractorsFactory().setTsExtractorFlags(DefaultTsPayloadReaderFactory.FLAG_ENABLE_HDMV_DTS_AUDIO_STREAMS)
        val MOVIE: AudioAttributes = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build()
        val DECODER_ERRORS = PlaybackException.ERROR_CODE_DECODER_INIT_FAILED..PlaybackException.ERROR_CODE_DECODING_RESOURCES_RECLAIMED

        /** Further than this from where it stood, in milliseconds: it moves. */
        const val SURELY = 300

        /** The end of a film, in milliseconds: longer than any picture stays. */
        const val LAST = 500

        val Double.ms get() = (this * 1000).toLong().coerceAtLeast(0)

        fun whyOf(error: PlaybackException): ErrorCode = when (error.errorCode) {
            PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS -> when ((error.cause as? HttpDataSource.InvalidResponseCodeException)?.responseCode) {
                401, 403 -> ErrorCode.EXPIRED
                404, 410 -> ErrorCode.GONE
                else -> ErrorCode.NETWORK
            }
            in PlaybackException.ERROR_CODE_IO_UNSPECIFIED..<PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED -> ErrorCode.NETWORK
            in PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED..<PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED -> ErrorCode.UNSUPPORTED
            else -> ErrorCode.FAILED
        }
    }
}

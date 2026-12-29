package app.sang.watch.media

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.SystemClock
import app.sang.watch.Session
import app.sang.core.bridge.MediaAction
import app.sang.core.bridge.MediaButton
import app.sang.core.bridge.MediaInfo
import app.sang.core.bridge.MediaState
import java.io.IOException
import java.net.URI
import java.net.URISyntaxException
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The film on the lock screen and on headphone buttons. WebView has no `mediaSession` of its own. */
class MediaControls(private val context: Context, private val scope: CoroutineScope) {
    private var session: MediaSession? = null
    private var art: Bitmap? = null
    private var artFrom: String? = null
    private var artJob: Job? = null

    private val unplugged = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (Session.playing) press(MediaAction.HUSH)
        }
    }

    fun set(info: MediaInfo) {
        val session = session ?: open()
        Session.media.value = info
        describe(session, info)
        if (info.art != artFrom) loadArt(info)
        Session.play.value?.let(::play)
    }

    fun play(state: MediaState) {
        Session.play.value = state
        val session = session ?: return
        val info = Session.media.value ?: return
        var can = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE
        if (info.canSeek) {
            can = can or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_REWIND or PlaybackState.ACTION_FAST_FORWARD
        }
        // The page's clock is the wall; the system counts from when the phone was started.
        val since = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - state.atWall).coerceIn(0, 60_000)
        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(can)
                .setState(
                    if (state.playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
                    (state.at * 1000).toLong(),
                    if (state.playing) state.rate.toFloat() else 0f,
                    since,
                )
                .build(),
        )
    }

    fun clear() {
        artJob?.cancel()
        art = null
        artFrom = null
        Session.media.value = null
        Session.play.value = null
        Session.token.value = null
        session?.let {
            it.isActive = false
            it.release()
            context.unregisterReceiver(unplugged)
        }
        session = null
    }

    private fun open() = MediaSession(context, "sang").also {
        it.setCallback(buttons)
        it.isActive = true
        session = it
        Session.token.value = it.sessionToken
        context.registerReceiver(unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
    }

    private fun describe(session: MediaSession, info: MediaInfo) {
        session.setMetadata(
            MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, info.title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, info.room ?: "Sang")
                .putLong(MediaMetadata.METADATA_KEY_DURATION, info.duration?.let { (it * 1000).toLong() } ?: -1)
                .putBitmap(MediaMetadata.METADATA_KEY_ART, art)
                .build(),
        )
    }

    private fun loadArt(info: MediaInfo) {
        artJob?.cancel()
        artFrom = info.art
        art = null
        val from = info.art ?: return
        artJob = scope.launch {
            art = withContext(Dispatchers.IO) { picture(from) } ?: return@launch
            session?.let { describe(it, Session.media.value ?: return@launch) }
        }
    }

    private fun picture(from: String): Bitmap? = try {
        val connection = URI(from).toURL().openConnection() as? HttpsURLConnection
        connection?.run {
            connectTimeout = 8_000
            readTimeout = 8_000
            val bytes = inputStream.use { it.readNBytesUpTo(MAX_ART) }
            val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
            val shrink = maxOf(1, maxOf(size.outWidth, size.outHeight) / 512)
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = shrink })
        }
    } catch (_: IOException) {
        null
    } catch (_: URISyntaxException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }

    private fun java.io.InputStream.readNBytesUpTo(most: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(16 * 1024)
        while (out.size() < most) {
            val count = read(buffer)
            if (count < 0) break
            out.write(buffer, 0, count)
        }
        return out.toByteArray()
    }

    private fun press(what: MediaAction, to: Double? = null, by: Double? = null) {
        Session.presses.tryEmit(Session.Press.Media(MediaButton(what, to, by)))
    }

    private val buttons = object : MediaSession.Callback() {
        override fun onPlay() = press(MediaAction.PLAY)
        override fun onPause() = press(MediaAction.PAUSE)
        override fun onStop() = press(MediaAction.PAUSE)
        override fun onSeekTo(pos: Long) = press(MediaAction.SEEK, to = pos / 1000.0)
        override fun onRewind() = press(MediaAction.SEEK, by = -10.0)
        override fun onFastForward() = press(MediaAction.SEEK, by = 10.0)
        override fun onSkipToNext() = press(MediaAction.NEXT)
        override fun onSkipToPrevious() = press(MediaAction.PREVIOUS)
    }

    private companion object {
        const val MAX_ART = 4 * 1024 * 1024
    }
}

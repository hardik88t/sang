package app.sang.watch.cast

import android.app.Activity
import android.util.Log
import android.view.ContextThemeWrapper
import androidx.core.net.toUri
import androidx.mediarouter.app.MediaRouteChooserDialog
import androidx.mediarouter.media.MediaRouteSelector
import com.google.android.gms.cast.CastMediaControlIntent
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaLoadRequestData
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.MediaSeekOptions
import com.google.android.gms.cast.MediaStatus
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.CastState as GoogleState
import com.google.android.gms.cast.framework.CastStateListener
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.cast.framework.media.RemoteMediaClient
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.images.WebImage
import app.sang.watch.R
import app.sang.core.bridge.BridgeFailure
import app.sang.core.bridge.CastAction
import app.sang.core.bridge.CastControl
import app.sang.core.bridge.CastLoad
import app.sang.core.bridge.CastPhase
import app.sang.core.bridge.CastState
import app.sang.core.bridge.ErrorCode

/** A remote control for a TV. What the TV should be doing, and when, is the page's business. */
class Tv(private val activity: Activity, private val changed: (CastState) -> Unit) {
    private var cast: CastContext? = null
    private var session: CastSession? = null
    private var failed = false
    private var dialog: MediaRouteChooserDialog? = null

    /** False on phones without Google's services, which can't find a TV. */
    val possible: Boolean =
        GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity) == ConnectionResult.SUCCESS

    private val states = CastStateListener { tell() }

    private val media = object : RemoteMediaClient.Callback() {
        override fun onStatusUpdated() = tell()
    }

    private val ticks = RemoteMediaClient.ProgressListener { _, _ -> tell() }

    private val sessions = object : SessionManagerListener<CastSession> {
        override fun onSessionStarted(started: CastSession, id: String) = hold(started)
        override fun onSessionResumed(resumed: CastSession, wasSuspended: Boolean) = hold(resumed)
        override fun onSessionEnded(ended: CastSession, error: Int) = hold(null)
        override fun onSessionSuspended(suspended: CastSession, reason: Int) = tell()
        override fun onSessionStartFailed(it: CastSession, error: Int) = hold(null)
        override fun onSessionResumeFailed(it: CastSession, error: Int) = hold(null)
        override fun onSessionStarting(it: CastSession) = tell()
        override fun onSessionResuming(it: CastSession, id: String) = tell()
        override fun onSessionEnding(it: CastSession) = tell()
    }

    fun start() {
        if (!possible) return
        CastContext.getSharedInstance(activity, activity.mainExecutor)
            .addOnSuccessListener { found ->
                if (activity.isDestroyed) return@addOnSuccessListener
                cast = found
                found.addCastStateListener(states)
                found.sessionManager.addSessionManagerListener(sessions, CastSession::class.java)
                hold(found.sessionManager.currentCastSession)
            }
            .addOnFailureListener { Log.w(TAG, "No casting: ${it.message}") }
    }

    fun stop() {
        dialog?.dismiss()
        hold(null, quiet = true)
        cast?.removeCastStateListener(states)
        cast?.sessionManager?.removeSessionManagerListener(sessions, CastSession::class.java)
        cast = null
    }

    private fun hold(next: CastSession?, quiet: Boolean = false) {
        session?.remoteMediaClient?.run {
            unregisterCallback(media)
            removeProgressListener(ticks)
        }
        session = next
        failed = false
        next?.remoteMediaClient?.run {
            registerCallback(media)
            addProgressListener(ticks, 1000)
        }
        if (!quiet) tell()
    }

    private fun tell() = changed(state())

    fun state(): CastState {
        val cast = cast ?: return CastState(CastPhase.OFF)
        val phase = when (cast.castState) {
            GoogleState.NO_DEVICES_AVAILABLE -> CastPhase.NONE
            GoogleState.NOT_CONNECTED -> CastPhase.AVAILABLE
            GoogleState.CONNECTING -> CastPhase.CONNECTING
            GoogleState.CONNECTED -> CastPhase.ON
            else -> CastPhase.OFF
        }
        val tv = session?.castDevice?.friendlyName
        val player = session?.remoteMediaClient
        if (phase != CastPhase.ON || player == null || player.mediaStatus == null) {
            return CastState(phase, tv = tv.takeIf { phase == CastPhase.ON || phase == CastPhase.CONNECTING })
        }
        return CastState(
            state = phase,
            tv = tv,
            playing = player.isPlaying,
            loading = player.isBuffering || player.isLoadingNextItem,
            at = player.approximateStreamPosition / 1000.0,
            atWall = System.currentTimeMillis(),
            rate = player.mediaStatus?.playbackRate,
            ended = player.playerState == MediaStatus.PLAYER_STATE_IDLE && player.idleReason == MediaStatus.IDLE_REASON_FINISHED,
            failed = failed || player.playerState == MediaStatus.PLAYER_STATE_IDLE && player.idleReason == MediaStatus.IDLE_REASON_ERROR,
        )
    }

    /** The system's list of TVs. The one picked shows up as a state later. */
    fun pick(): CastState {
        if (cast == null) throw BridgeFailure(ErrorCode.UNSUPPORTED, "No casting on this phone")
        dialog?.dismiss()
        dialog = MediaRouteChooserDialog(ContextThemeWrapper(activity, R.style.Theme_Sang_Cast)).apply {
            routeSelector = MediaRouteSelector.Builder()
                .addControlCategory(CastMediaControlIntent.categoryForCast(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID))
                .build()
            show()
        }
        return state()
    }

    fun leave(): CastState {
        cast?.sessionManager?.endCurrentSession(true)
        return state()
    }

    private fun player(): RemoteMediaClient =
        session?.remoteMediaClient ?: throw BridgeFailure(ErrorCode.GONE, "No TV")

    fun load(what: CastLoad): CastState {
        val about = MediaMetadata(MediaMetadata.MEDIA_TYPE_MOVIE).apply {
            putString(MediaMetadata.KEY_TITLE, what.title)
            what.art?.let { addImage(WebImage(it.toUri())) }
        }
        failed = false
        player().load(
            MediaLoadRequestData.Builder()
                .setMediaInfo(
                    MediaInfo.Builder(what.url).setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
                        .setContentType(what.mime).setMetadata(about).build(),
                )
                .setAutoplay(what.playing)
                .setCurrentTime((what.at * 1000).toLong())
                .setPlaybackRate(what.rate)
                .build(),
        ).setResultCallback {
            failed = !it.status.isSuccess
            tell()
        }
        return state()
    }

    fun control(what: CastControl) {
        val player = player()
        val to = what.to
        when (what.`do`) {
            CastAction.PLAY -> player.play()
            CastAction.PAUSE -> player.pause()
            CastAction.SEEK -> player.seek(MediaSeekOptions.Builder().setPosition(((to ?: throw missing()) * 1000).toLong()).build())
            CastAction.RATE -> player.setPlaybackRate(to ?: throw missing())
        }
    }

    private fun missing() = BridgeFailure(ErrorCode.BAD_REQUEST, "to")

    private companion object {
        const val TAG = "SangTv"
    }
}

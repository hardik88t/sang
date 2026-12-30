package app.sang.watch.call

import android.Manifest.permission.CAMERA
import android.Manifest.permission.RECORD_AUDIO
import android.app.ForegroundServiceStartNotAllowedException
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.os.Build.VERSION.SDK_INT
import android.os.Build.VERSION_CODES.R
import android.os.Build.VERSION_CODES.S
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import app.sang.watch.MainActivity
import app.sang.watch.SangApp
import app.sang.watch.Session
import app.sang.watch.words
import app.sang.core.bridge.CallAction
import app.sang.core.bridge.MediaAction
import app.sang.core.bridge.MediaButton
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import kotlin.time.Duration.Companion.minutes
import app.sang.watch.R as Res

/**
 * Tells Android that a call or a film is going on, so that it lets the page run with the screen off.
 * It does nothing else: sound and picture stay in the page.
 */
class KeepAliveService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var awake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        awake = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sang:watching").apply { setReferenceCounted(false) }
        show()
        scope.launch {
            combine(Session.call, Session.media, Session.play, Session.token) { call, media, play, _ ->
                call != null || media?.background == true && play?.playing == true
            }.collectLatest { busy ->
                show()
                if (busy) {
                    awake?.acquire(LONGEST_EVENING.inWholeMilliseconds)
                } else {
                    awake?.release()
                    if (Session.playsOn) delay(PAUSE_ALLOWED)
                    stopSelf()
                }
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            MIC -> press(Session.Press.Call(CallAction.MIC))
            CAM -> press(Session.Press.Call(CallAction.CAMERA))
            LEAVE -> press(Session.Press.Call(CallAction.LEAVE))
            PLAY -> press(Session.Press.Media(MediaButton(MediaAction.PLAY)))
            PAUSE -> press(Session.Press.Media(MediaButton(MediaAction.PAUSE)))
        }
        show()
        return START_NOT_STICKY
    }

    private fun press(what: Session.Press) {
        Session.presses.tryEmit(what)
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Swiped away: the page is gone, so there is nothing left to keep alive.
        Session.clear()
        stopSelf()
    }

    override fun onDestroy() {
        awake?.release()
        scope.cancel()
        super.onDestroy()
    }

    private fun show() {
        try {
            startForeground(ID, notification(), types())
        } catch (e: SecurityException) {
            Log.w(TAG, "Without mic or camera: ${e.message}")
            startForeground(ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        } catch (e: IllegalStateException) {
            if (SDK_INT < S || e !is ForegroundServiceStartNotAllowedException) throw e
            Log.w(TAG, "Not allowed now: ${e.message}")
        }
    }

    /** Android wants to know exactly what goes on, and only lets us say so with the permission in hand. */
    private fun types(): Int {
        var types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        if (SDK_INT < R || Session.call.value == null) return types
        if (checkSelfPermission(RECORD_AUDIO) == PERMISSION_GRANTED) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        if (checkSelfPermission(CAMERA) == PERMISSION_GRANTED) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
        return types
    }

    private fun notification(): Notification {
        val call = Session.call.value
        val media = Session.media.value
        val builder = Notification.Builder(this, SangApp.CHANNEL_WATCHING)
            .setSmallIcon(Res.drawable.ic_sang)
            .setContentIntent(open())
            .setOngoing(true)
            .setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
        if (SDK_INT >= S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        if (call != null) {
            return builder
                .setCategory(Notification.CATEGORY_CALL)
                .setContentTitle(if (call.title.isBlank()) words().getString(Res.string.in_call) else words().getString(Res.string.in_call_in, call.title))
                .setContentText(media?.title)
                .addAction(
                    if (call.mic) action(MIC, Res.drawable.ic_mic, Res.string.mic_off)
                    else action(MIC, Res.drawable.ic_mic_off, Res.string.mic_on),
                )
                .addAction(
                    if (call.camera) action(CAM, Res.drawable.ic_camera, Res.string.camera_off)
                    else action(CAM, Res.drawable.ic_camera_off, Res.string.camera_on),
                )
                .addAction(action(LEAVE, Res.drawable.ic_leave, Res.string.leave))
                .build()
        }
        return builder
            .setContentTitle(media?.title ?: words().getString(Res.string.playing))
            .setContentText(media?.room)
            .addAction(
                if (Session.playing) action(PAUSE, Res.drawable.ic_pause, Res.string.pause)
                else action(PLAY, Res.drawable.ic_play, Res.string.play),
            )
            .setStyle(Notification.MediaStyle().setMediaSession(Session.token.value).setShowActionsInCompactView(0))
            .build()
    }

    private fun open() = PendingIntent.getActivity(
        this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE,
    )

    private fun action(what: String, icon: Int, text: Int): Notification.Action =
        Notification.Action.Builder(Icon.createWithResource(this, icon), words().getString(text), intent(this, what)).build()

    companion object {
        private const val TAG = "SangKeepAlive"
        private const val ID = 1
        const val MIC = "app.sang.watch.MIC"
        const val CAM = "app.sang.watch.CAMERA"
        const val LEAVE = "app.sang.watch.LEAVE"
        const val PLAY = "app.sang.watch.PLAY"
        const val PAUSE = "app.sang.watch.PAUSE"

        /** A paused film is kept ready this long; then the phone may rest. */
        private val PAUSE_ALLOWED = 10.minutes

        /** A net under the wake lock, far longer than any film. */
        private val LONGEST_EVENING = (8 * 60).minutes

        /** Only works while the app is on the screen, which is when films and calls begin. */
        fun start(context: Context) {
            try {
                context.startForegroundService(Intent(context, KeepAliveService::class.java))
            } catch (e: IllegalStateException) {
                Log.w(TAG, "Couldn't start: ${e.message}")
            }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, KeepAliveService::class.java))
        }

        fun intent(context: Context, what: String): PendingIntent = PendingIntent.getService(
            context, 0, Intent(context, KeepAliveService::class.java).setAction(what), PendingIntent.FLAG_IMMUTABLE,
        )
    }
}

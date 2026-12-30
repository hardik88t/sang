package app.sang.watch.media

import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.os.Build.VERSION.SDK_INT
import android.os.Build.VERSION_CODES.S
import android.util.Rational
import android.view.View
import androidx.activity.ComponentActivity
import app.sang.watch.R
import app.sang.watch.Session
import app.sang.watch.call.KeepAliveService
import app.sang.watch.words
import app.sang.core.bridge.PipConfigure
import android.graphics.Rect as Box

/** The small window over other apps: the whole room in it, faces too, not only the film. */
class PipWindow(private val activity: ComponentActivity, private val page: View) {
    val possible = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    private var wanted = PipConfigure(auto = false, w = 16, h = 9)

    /** Does leaving the app now open the small window? */
    val ready: Boolean get() = possible && wanted.auto

    fun configure(to: PipConfigure) {
        wanted = to
        refresh()
    }

    /** The buttons changed: mic, play. */
    fun refresh() {
        if (possible) activity.setPictureInPictureParams(params())
    }

    fun enter(): Boolean = possible && try {
        activity.enterPictureInPictureMode(params())
    } catch (_: IllegalStateException) {
        false
    }

    /** Android 12 does it by itself, with a better movement. */
    fun onLeaving() {
        if (SDK_INT < S && ready) enter()
    }

    private fun params(): PictureInPictureParams {
        val builder = PictureInPictureParams.Builder().setAspectRatio(shape()).setActions(buttons())
        wanted.rect?.let {
            val density = activity.resources.displayMetrics.density
            val at = IntArray(2).also(page::getLocationInWindow)
            val left = at[0] + (it.x * density).toInt()
            val top = at[1] + (it.y * density).toInt()
            builder.setSourceRectHint(Box(left, top, left + (it.w * density).toInt(), top + (it.h * density).toInt()))
        }
        if (SDK_INT >= S) {
            builder.setAutoEnterEnabled(wanted.auto)
            builder.setSeamlessResizeEnabled(false) // it's a page, not only a picture
        }
        return builder.build()
    }

    /** Android refuses anything narrower or wider than 1 to 2.39. */
    private fun shape(): Rational {
        if (wanted.w <= 0 || wanted.h <= 0) return Rational(16, 9)
        val shape = Rational(wanted.w, wanted.h)
        return when {
            shape.toFloat() > 2.39f -> Rational(239, 100)
            shape.toFloat() < 1 / 2.39f -> Rational(100, 239)
            else -> shape
        }
    }

    private fun buttons(): List<RemoteAction> {
        val call = Session.call.value
        val list = buildList {
            if (call != null) {
                add(
                    if (call.mic) button(KeepAliveService.MIC, R.drawable.ic_mic, R.string.mic_off)
                    else button(KeepAliveService.MIC, R.drawable.ic_mic_off, R.string.mic_on),
                )
            }
            if (Session.media.value != null) {
                add(
                    if (Session.playing) button(KeepAliveService.PAUSE, R.drawable.ic_pause, R.string.pause)
                    else button(KeepAliveService.PLAY, R.drawable.ic_play, R.string.play),
                )
            }
            if (call != null) add(button(KeepAliveService.LEAVE, R.drawable.ic_leave, R.string.leave))
        }
        return list.take(activity.maxNumPictureInPictureActions)
    }

    private fun button(what: String, icon: Int, text: Int): RemoteAction {
        val label = activity.words().getString(text)
        return RemoteAction(Icon.createWithResource(activity, icon), label, label, KeepAliveService.intent(activity, what))
    }
}

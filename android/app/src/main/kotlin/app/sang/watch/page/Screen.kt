package app.sang.watch.page

import android.content.pm.ActivityInfo
import android.graphics.Color
import android.view.View
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import androidx.activity.ComponentActivity
import androidx.core.graphics.toColorInt
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsCompat.Type
import androidx.core.view.WindowInsetsControllerCompat
import app.sang.core.bridge.BridgeFailure
import app.sang.core.bridge.ErrorCode
import app.sang.core.bridge.Insets
import app.sang.core.bridge.Orientation
import app.sang.core.bridge.SetBars
import kotlin.math.roundToInt

/** Bars, turning, brightness: everything about the glass itself. */
class Screen(private val activity: ComponentActivity, private val root: View, private val pageMovesForKeyboard: Boolean) {
    private val bars = WindowCompat.getInsetsController(activity.window, root)
    var onInsets: (Insets) -> Unit = {}
    var insets = Insets(0, 0, 0, 0, 0)
        private set

    init {
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, all ->
            val safe = all.getInsets(Type.systemBars() or Type.displayCutout())
            val keyboard = all.getInsets(Type.ime()).bottom
            view.setPadding(0, 0, 0, if (pageMovesForKeyboard) 0 else keyboard)
            val now = Insets(css(safe.top), css(safe.right), css(safe.bottom), css(safe.left), css(keyboard))
            if (now != insets) {
                insets = now
                onInsets(now)
            }
            all
        }
    }

    private fun css(pixels: Int) = (pixels / activity.resources.displayMetrics.density).roundToInt()

    fun immersive(on: Boolean) {
        bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (on) bars.hide(Type.systemBars()) else bars.show(Type.systemBars())
    }

    fun turn(to: Orientation) {
        activity.requestedOrientation = when (to) {
            Orientation.LANDSCAPE -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            Orientation.PORTRAIT -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            Orientation.ANY -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }

    fun keepOn(on: Boolean) {
        if (on) activity.window.addFlags(FLAG_KEEP_SCREEN_ON) else activity.window.clearFlags(FLAG_KEEP_SCREEN_ON)
    }

    fun paint(to: SetBars) {
        val colour = try {
            to.colour.toColorInt()
        } catch (_: IllegalArgumentException) {
            throw BridgeFailure(ErrorCode.BAD_REQUEST, "colour")
        }
        bars.isAppearanceLightStatusBars = !to.dark
        bars.isAppearanceLightNavigationBars = !to.dark
        root.setBackgroundColor(colour or Color.BLACK)
    }
}

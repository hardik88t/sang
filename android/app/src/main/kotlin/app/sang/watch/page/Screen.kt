package app.sang.watch.page

import android.content.pm.ActivityInfo
import android.content.res.Configuration.ORIENTATION_LANDSCAPE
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
    private val bars = WindowCompat.getInsetsController(activity.window, root).apply {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }

    /** The page asked for all of the glass: a film is alone on it. */
    private var bare = false

    /** This phone has buttons for back and home, rather than a thin line to swipe along. */
    private var buttons = false
    var onInsets: (Insets) -> Unit = {}
    var insets = Insets(0, 0, 0, 0, 0)
        private set

    init {
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, all ->
            val safe = all.getInsets(Type.systemBars() or Type.displayCutout())
            val keyboard = all.getInsets(Type.ime()).bottom
            view.setPadding(0, 0, 0, if (pageMovesForKeyboard) 0 else keyboard)
            val tapped = all.getInsetsIgnoringVisibility(Type.tappableElement())
            if (!buttons && maxOf(tapped.left, tapped.right, tapped.bottom) > 0) {
                buttons = true
                settle()
            }
            val now = Insets(css(safe.top), css(safe.right), css(safe.bottom), css(safe.left), css(keyboard))
            if (now != insets) {
                insets = now
                onInsets(now)
            }
            all
        }
        activity.addOnConfigurationChangedListener { settle() }
        settle()
    }

    private fun css(pixels: Int) = (pixels / activity.resources.displayMetrics.density).roundToInt()

    fun immersive(on: Boolean) {
        bare = on
        settle()
    }

    /** A phone on its side is low, so there the page also has the room of the clock, the battery and the buttons. A swipe from the
        edge shows them for a moment. The thin line to swipe along takes no room and stays: without it, going back takes two swipes. */
    private fun settle() {
        val onSide = activity.resources.configuration.run { orientation == ORIENTATION_LANDSCAPE && smallestScreenWidthDp < TABLET }
        show(Type.statusBars(), !bare && !onSide)
        show(Type.navigationBars(), !bare && !(onSide && buttons))
    }

    private fun show(bar: Int, on: Boolean) = if (on) bars.show(bar) else bars.hide(bar)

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

    private companion object {
        /** The width, in Android's own measure, from which it calls a device a tablet. */
        const val TABLET = 600
    }
}

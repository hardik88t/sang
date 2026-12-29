package app.sang.watch

import android.graphics.Color
import android.media.MediaFormat
import androidx.media3.common.Format
import androidx.media3.exoplayer.video.VideoFrameMetadataListener
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.math.abs
import kotlin.math.roundToInt
import org.json.JSONObject

/** A page that is clear where the app's own player shows its picture. */
abstract class WithPlayer : OnTestPage() {
    /** The second of the film that the picture on the screen is from. */
    @Volatile protected var shown = -1.0
    /** How far the clock of the film was from each picture, when that one came on the screen. Microseconds. */
    protected val off: MutableList<Long> = CopyOnWriteArrayList()
    private var turn = 0

    protected fun address(film: String) = "http://localhost:5173/$film"

    protected fun open(film: String, at: Double, ready: Boolean = true) {
        js("document.documentElement.style.background = document.body.style.background = 'transparent'; film.remove(); p.style.cssText = 'margin: 240px 0 0; height: 100vh; background: #111015'; 0")
        ask("call('player.open', { turn: ${++turn}, url: '${address(film)}', at: $at, rate: 1 })")
        ask("call('player.place', { stage: { x: 0, y: 40, w: innerWidth, h: 200 }, picture: { x: 0, y: 40, w: innerWidth, h: 200 } })")
        onMain {
            val player = checkNotNull(player.inside)
            player.setVideoFrameMetadataListener(
                object : VideoFrameMetadataListener {
                    override fun onVideoFrameAboutToBeRendered(presentationTimeUs: Long, releaseTimeNs: Long, format: Format, mediaFormat: MediaFormat?) {
                        shown = presentationTimeUs / 1e6
                        activity.web.post {
                            val then = player.currentPosition * 1000 + ((releaseTimeNs - System.nanoTime()) / 1000 * player.playbackParameters.speed).toLong()
                            if (player.isPlaying) off += then - presentationTimeUs
                        }
                    }
                },
            )
        }
        if (ready) until("it's ready", 30) { state().let { check(it.optString("why") == "") { "$film: $it" }; it.getString("state") == "ready" && !it.getBoolean("seeking") } }
    }

    /** The last the app said about the film that is open now. */
    protected fun state(): JSONObject {
        var last: JSONObject? = null
        until("the player says something") { heard("player").lastOrNull { it.getInt("turn") == turn }.also { last = it } != null }
        return checkNotNull(last)
    }

    protected fun <T> onMain(what: MainActivity.() -> T): T {
        var result: Result<T>? = null
        instrumentation.runOnMainSync { result = runCatching { activity.what() } }
        return checkNotNull(result).getOrThrow()
    }

    /** The colour on the screen at a place in the page: across as a part of its width, down in CSS pixels. */
    protected fun pixel(at: Pair<Double, Int>): Int {
        val shot = checkNotNull(instrumentation.uiAutomation.takeScreenshot())
        val scale = context.resources.displayMetrics.density
        return shot.getPixel((shot.width * at.first).roundToInt(), (at.second * scale).roundToInt())
    }

    protected fun isGreen(at: Pair<Double, Int>) = green(pixel(at))

    protected fun green(colour: Int) = Color.green(colour) > Color.red(colour) + 60 && Color.green(colour) > Color.blue(colour) + 60

    protected fun near(a: Int, b: Int) =
        listOf<(Int) -> Int>(Color::red, Color::green, Color::blue).all { abs(it(a) - it(b)) < 24 }

    protected companion object {
        val MIDDLE = 0.5 to 140
        val CIRCLE = 0.88 to 76
        val BESIDE = 0.5 to 400
        val ABOVE = 0.5 to 36
        /** Where the test films have their pictures of words. */
        val LOW = 0.5 to 218
    }
}

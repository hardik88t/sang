package app.sang.watch

import android.graphics.Color
import android.view.WindowInsets
import kotlin.math.roundToInt
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Films in the app's own player, on the real pages: its picture lies under the room's own people, effects and buttons. */
class RoomFilmTest : OnRealSite() {
    override fun after() {
        super.after()
        device.setOrientationNatural()
        device.unfreezeRotation()
    }

    @Test fun aFilmForTheAppsPlayerGoesOnUnderTheRoom() = TestSite(instrumentation.context.assets, port = 5174).use {
        send("http://localhost:5173/watch/${filmOf("cleo", "film.mkv")}")
        until("the app plays it", 60) { second() > 1 }
        until("its picture is on the page") { filmShows() }
        picture("room-film-alone")

        press("Watch together")
        until("there is a new room to press") { js("(() => { const b = [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'New room'); b?.click(); return !!b })()") == true }
        until("the room is open", 40) { js("location.pathname.startsWith('/r/')") == true }
        until("the film shows there") { second() > 2 && filmShows() }

        allowCalls()
        press("Start a call")
        until("the phone knows of the call") { Session.call.value?.mic == true }
        tap(".sang-circle-face") // a picked circle has its buttons
        press("Turn your camera on")
        until("the camera's picture is in the circle") { js("[...document.querySelectorAll('.sang-circle video')].some((v) => v.videoWidth > 0 && v.currentTime > 0)") == true }
        picture("room-film")

        device.setOrientationLeft()
        until("the page lies on its side") { js("innerWidth > innerHeight") == true }
        until("the phone's clock is gone from the film") { activity.window.decorView.rootWindowInsets?.isVisible(WindowInsets.Type.statusBars()) == false }
        tap("section[aria-label='Reactions'] .sang-bar-list button")
        until("the reaction flies over the film") { js("!!document.querySelector('[data-stage] .sang-float')") == true }
        picture("room-film-sideways")
        val then = second()
        until("the film goes on under it all") { second() > then + 2 && filmShows() }
        note("In a room with a call the film dropped ${onPlayer { videoDecoderCounters?.droppedBufferCount }} pictures of ${onPlayer { videoDecoderCounters?.renderedOutputBufferCount }}")

        device.pressHome()
        until("the small window is there") { activity.isInPictureInPictureMode }
        val small = second()
        until("it goes on there") { second() > small + 2 }
        picture("room-film-small-window")
    }

    @Test fun aFilmWhosePicturesThePageDropsGoesOverToTheAppsPlayer() = TestSite(instrumentation.context.assets, port = 5174).use {
        send("http://localhost:5173/watch/${filmOf("dina")}")
        until("the page plays it", 60) { inPage() > 1 }
        // As on a phone whose browser shows one picture of two. On a busy computer this one may do so by itself.
        js(
            "(() => { const real = HTMLVideoElement.prototype.getVideoPlaybackQuality; HTMLVideoElement.prototype.getVideoPlaybackQuality = function () { " +
                "const { totalVideoFrames } = real.call(this); return { totalVideoFrames, droppedVideoFrames: Math.floor(totalVideoFrames / 2) } } })()",
        )
        val apart = ArrayList<Int>()
        try {
            // Three tries of half a minute, and the page counts its pictures for some seconds before each.
            until("the app has the film", 130) {
                apart += ((second() - inPage()) * 1000).roundToInt()
                js("document.documentElement.hasAttribute('data-under')") == true
            }
        } finally {
            note("Before a film went over, the app's player was this many ms from the page's: $apart")
        }
        val there = second()
        until("it's heard there") { onPlayer { volume } == 1f }
        until("its picture is on the page") { filmShows() }
        until("it goes on there") { second() > there + 2 }
        assertEquals("the page let go of it", 0.0, inPage(), 0.0)
        picture("film-went-over")

        send("http://localhost:5173/watch/${filmOf("dina", "film.mkv")}")
        until("the next one starts there", 60) { second().let { it > 1 && it < there } && filmShows() }
    }

    private fun inPage() = (js("document.querySelector('[data-film] video')?.currentTime ?? 0") as? Number)?.toDouble() ?: 0.0

    private fun <T> onPlayer(what: androidx.media3.exoplayer.ExoPlayer.() -> T): T? {
        var result: T? = null
        instrumentation.runOnMainSync { result = activity.player.inside?.what() }
        return result
    }

    private fun second() = (onPlayer { currentPosition } ?: 0) / 1000.0

    private fun box(what: String) = js("(() => { const r = document.querySelector(\"$what\")?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height } })()") as? JSONObject

    private fun tap(what: String) {
        until("$what is there") { box(what) != null }
        val scale = context.resources.displayMetrics.density
        checkNotNull(box(what)).run { device.click(((getDouble("x") + getDouble("w") / 2) * scale).roundToInt(), ((getDouble("y") + getDouble("h") / 2) * scale).roundToInt()) }
    }

    /** The green square of the test film, a little beside its middle, where the room's button for pausing isn't. */
    private fun filmShows(): Boolean {
        val stage = box("[data-stage]") ?: return false
        val shot = checkNotNull(instrumentation.uiAutomation.takeScreenshot())
        val scale = context.resources.displayMetrics.density
        val (w, h) = stage.getDouble("w") to stage.getDouble("h")
        val film = minOf(w, h * 16 / 9)
        val colour = shot.getPixel(((stage.getDouble("x") + w / 2 - film * 0.1) * scale).roundToInt(), ((stage.getDouble("y") + h / 2 - film * 0.09) * scale).roundToInt())
        return Color.green(colour) > Color.red(colour) + 60 && Color.green(colour) > Color.blue(colour) + 60
    }
}

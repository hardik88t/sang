package app.sang.watch

import android.view.WindowInsets.Type
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized
import org.junit.runners.Parameterized.Parameters

/** A phone on its side gives the page the room of Android's bars: with buttons for back and home, and with a line to swipe along. */
@RunWith(Parameterized::class)
class OnItsSideTest(private val navigation: String) : OnTestPage() {
    companion object {
        private val WAYS = mapOf("0" to "threebutton", "1" to "twobutton", "2" to "gestural")
        @JvmStatic @Parameters(name = "{0}") fun ways() = listOf("threebutton", "gestural")
    }

    private lateinit var was: String

    override fun before() {
        super.before()
        was = checkNotNull(WAYS[way()])
        go(navigation)
    }

    override fun after() {
        super.after()
        device.setOrientationNatural()
        device.unfreezeRotation()
        go(was)
    }

    private fun way() = shell("settings get secure navigation_mode").trim()

    private fun go(to: String) {
        shell("cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.$to")
        until("the phone has $to") { WAYS[way()] == to }
    }

    private fun shows(bar: Int) = activity.window.decorView.rootWindowInsets?.isVisible(bar) == true
    private fun top() = heard("insets").lastOrNull()?.getInt("top")

    @Test fun thePageHasAllOfTheScreen() {
        val line = navigation == "gestural"
        until("the clock is there") { shows(Type.statusBars()) && top() != 0 }

        for (left in listOf(true, false)) {
            if (left) device.setOrientationLeft() else device.setOrientationRight()
            until("the page lies on its side") { js("innerWidth > innerHeight") == true }
            until("the clock is gone") { !shows(Type.statusBars()) && top() == 0 }
            until("so are the buttons, and a line stays") { shows(Type.navigationBars()) == line }
            assertEquals("the page reaches from edge to edge", number("screen.width"), number("innerWidth"), 1.0)
            assertEquals("and from top to bottom", number("screen.height"), number("innerHeight"), 1.0)
        }
        picture("on-its-side-$navigation")

        ask("call('system.immersive', { on: true })")
        until("a film alone has no line either") { !shows(Type.navigationBars()) }
        ask("call('system.immersive', { on: false })")
        until("the line is back") { shows(Type.navigationBars()) == line }
        assertFalse("the clock isn't", shows(Type.statusBars()))

        device.setOrientationNatural()
        until("upright all is as before") { shows(Type.statusBars()) && shows(Type.navigationBars()) && top() != 0 }
    }

    @Test fun oneSwipeGoesBackOnItsSide() {
        assumeTrue(navigation == "gestural")
        ask("call('system.backAvailable', { on: true })")
        // Android has only just been given its line, and a busy one takes a moment until it hears the first swipe.
        until("a swipe goes back at all") { goesBack() }
        device.setOrientationLeft()
        until("the clock is gone") { !shows(Type.statusBars()) && js("innerWidth > innerHeight") == true }
        device.waitForIdle()
        assertTrue("one is enough", goesBack())
    }

    /** Whether the page hears of one swipe from the edge. */
    private fun goesBack(): Boolean {
        val before = heard("back").size
        device.swipe(0, device.displayHeight / 2, device.displayWidth / 2, device.displayHeight / 2, 20)
        return runCatching { until("the page hears it", seconds = 3) { heard("back").size > before } }.isSuccess
    }
}

package app.sang.watch

import android.content.Intent
import android.os.SystemClock
import android.webkit.CookieManager
import android.webkit.WebStorage
import androidx.test.platform.app.InstrumentationRegistry
import app.sang.core.bridge.CallAction
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test

/** The real pages in the app. They come from the computer the phone hangs on: test/emulator.sh says when they do. */
class RealSiteTest : OnPhone() {
    override fun before() {
        MainActivity.oldestWebView = 111
        assumeTrue(InstrumentationRegistry.getArguments().getString("site") == "real")
    }

    /** The next one starts signed out. */
    override fun after() = instrumentation.runOnMainSync {
        CookieManager.getInstance().removeAllCookies(null)
        WebStorage.getInstance().deleteAllData()
    }

    override fun page() = until("the page is drawn", 60) { js("document.querySelector('#app')?.childElementCount > 0") == true }

    private fun post(path: String, body: String) =
        ask("fetch('$path', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify($body) }).then((r) => r.json())")
            as JSONObject

    private fun at(path: String) = until("$path is open") { js("location.pathname") == path }

    private fun says(text: String) {
        until("the page says $text", 40) { js("document.body.innerText.includes('$text')") == true }
        SystemClock.sleep(1500) // pictures and movements, for the screenshot
    }

    private fun press(label: String) = until("$label can be pressed") {
        js("(() => { const b = document.querySelector('button[aria-label=\"$label\"]'); b?.click(); return !!b })()") == true
    }

    /** The room's own call, with the phone's side of it. */
    private fun call() {
        allowCalls()
        press("Start a call")
        until("the phone knows of the call") { Session.call.value?.mic == true }
        assertEquals("Film night", Session.call.value?.title)
        picture("real-call")
        Session.presses.tryEmit(Session.Press.Call(CallAction.MIC))
        until("the notification's button turns the mic off") { Session.call.value?.mic == false }
        device.sleep()
        SystemClock.sleep(3000)
        Session.presses.tryEmit(Session.Press.Call(CallAction.MIC))
        until("and on again with the screen off") { Session.call.value?.mic == true }
        device.wakeUp()
        shell("wm dismiss-keyguard")

        device.pressHome()
        until("the small window is there") { activity.isInPictureInPictureMode }
        until("only the faces are in it") { js("document.documentElement.hasAttribute('data-alone')") == true }
        SystemClock.sleep(1500)
        picture("real-small-window")
        context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        until("the whole app is back") { !activity.isInPictureInPictureMode }
        press("Leave the call")
        until("the call is over") { Session.call.value == null }
    }

    /** Signed in, with a film in their Library that this phone gives out itself, since the site can't reach one. */
    private fun filmOf(name: String): String {
        post("/api/dev/sign-in", "{ username: '$name' }")
        js("location.href = '/'")
        says("New room")
        // The app fetches the film itself, to save it, and an app for the site on this computer may ask this computer.
        js(
            "(() => { const real = Response.prototype.json; Response.prototype.json = async function () { " +
                "return JSON.parse(JSON.stringify(await real.call(this)).replaceAll('https://films.example', 'http://localhost:5174')) } })()",
        )
        val added = post("/api/videos", "{ links: ['https://films.example/film.mp4'], title: 'Test film', anyway: true }")
        return added.getJSONArray("videos").getJSONObject(0).getString("key")
    }

    @Test fun aFilmWatchedAloneGoesOnInTheSmallWindow() = TestSite(instrumentation.context.assets, port = 5174).use {
        send("http://localhost:5173/watch/${filmOf("bo")}")
        val second = "(document.querySelector('[data-stage] video')?.currentTime ?? 0)"
        until("the film plays", 40) { number(second) > 2 }
        picture("real-alone")
        device.pressHome()
        until("the small window is there") { activity.isInPictureInPictureMode }
        until("only the film is in it") { js("document.documentElement.hasAttribute('data-alone')") == true }
        val then = number(second)
        until("and it goes on") { number(second) > then + 2 }
        assertEquals("nothing lies over it", 0, js("[...document.querySelectorAll('button')].filter((b) => b.checkVisibility()).length"))
        picture("real-alone-small-window")
    }

    @Test fun fromTheFirstScreenIntoARoomAndBack() {
        at("/signin")
        picture("real-sign-in")
        post("/api/dev/sign-in", "{ username: 'ann' }")
        js("location.href = '/'")
        says("New room")
        until("the page knows where the clock is") { js("parseFloat(document.documentElement.style.getPropertyValue('--safe-t')) > 0") == true }
        picture("real-home")

        // Android's back leaves out a page that nobody touched, as Chrome does.
        device.click(device.displayWidth / 3, device.displayHeight / 12)
        val room = post("/api/rooms", "{ name: 'Film night' }").getString("id")
        js("window.mark = 1")
        send("http://localhost:5173/r/$room")
        at("/r/$room")
        assertEquals("without loading the page again", 1, js("window.mark"))
        says("Film night")
        picture("real-room")
        call()

        device.pressBack()
        at("/")
        assertEquals("still in the app", context.packageName, device.currentPackageName)
    }
}

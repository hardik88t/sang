package app.sang.watch

import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test

/** The real pages in the app. They come from the computer the phone hangs on: test/emulator.sh says when they do. */
class RealSiteTest : OnPhone() {
    override fun before() = assumeTrue(InstrumentationRegistry.getArguments().getString("site") == "real")

    override fun page() = until("the page is drawn", 60) { js("document.querySelector('#app')?.childElementCount > 0") == true }

    private fun post(path: String, body: String) =
        ask("fetch('$path', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify($body) }).then((r) => r.json())")
            as JSONObject

    private fun at(path: String) = until("$path is open") { js("location.pathname") == path }

    @Test fun fromTheFirstScreenIntoARoomAndBack() {
        at("/signin")
        picture("real-sign-in")
        post("/api/dev/sign-in", "{ username: 'ann' }")
        js("location.href = '/'")
        at("/")
        page()
        until("the page knows where the clock is") { js("parseFloat(document.documentElement.style.getPropertyValue('--safe-t')) > 0") == true }
        picture("real-home")

        val room = post("/api/rooms", "{ name: 'Film night' }").getString("id")
        js("window.mark = 1")
        send("http://localhost:5173/r/$room")
        at("/r/$room")
        assertEquals("without loading the page again", 1, js("window.mark"))
        until("the room is there") { (js("document.body.innerText") as String).contains("Film night") }
        picture("real-room")

        device.pressBack()
        at("/")
        assertEquals("still in the app", context.packageName, device.currentPackageName)
    }
}

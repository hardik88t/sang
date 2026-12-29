package app.sang.watch

import android.os.SystemClock
import android.webkit.CookieManager
import android.webkit.WebStorage
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assume.assumeTrue

/** The real pages in the app. They come from the computer the phone hangs on: test/emulator.sh says when they do. */
abstract class OnRealSite : OnPhone() {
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

    protected fun post(path: String, body: String) =
        ask("fetch('$path', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify($body) }).then((r) => r.json())")
            as JSONObject

    protected fun at(path: String) = until("$path is open") { js("location.pathname") == path }

    protected fun says(text: String) {
        until("the page says $text", 40) { js("document.body.innerText.includes('$text')") == true }
        SystemClock.sleep(1500) // pictures and movements, for the screenshot
    }

    protected fun press(label: String) = until("$label can be pressed") {
        js("(() => { const b = document.querySelector('button[aria-label=\"$label\"]'); b?.click(); return !!b })()") == true
    }

    /** Signed in, with a film in their Library that this phone gives out itself, since the site can't reach one. */
    protected fun filmOf(name: String, file: String = "film.mp4"): String {
        post("/api/dev/sign-in", "{ username: '$name' }")
        js("location.href = '/'")
        says("New room")
        // The app fetches the film itself, to save it, and an app for the site on this computer may ask this computer.
        js(
            "(() => { const real = Response.prototype.json; Response.prototype.json = async function () { " +
                "return JSON.parse(JSON.stringify(await real.call(this)).replaceAll('https://films.example', 'http://localhost:5174')) } })()",
        )
        val added = post("/api/videos", "{ links: ['https://films.example/$file'], title: 'Test film', anyway: true }")
        return added.getJSONArray("videos").getJSONObject(0).getString("key")
    }
}

package app.sang.watch

import android.content.Intent
import android.content.pm.ActivityInfo
import android.media.AudioManager
import android.os.Build
import androidx.test.uiautomator.By
import java.util.concurrent.CountDownLatch
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The page in its window: hello, links, back, bars, crashes. */
class PageTest : OnTestPage() {
    @Test fun saysHello() {
        val hello = ask("call('app.hello')") as JSONObject
        assertEquals(1, hello.getInt("bridge"))
        assertTrue(hello.getJSONArray("can").toString().contains("save-films"))
        assertTrue("${site.who}", Regex("""SangApp/\d+[^\n]*\n.*sang-app=\d""", RegexOption.IGNORE_CASE).containsMatchIn(site.who["/"].orEmpty()))
        until("the insets come") { heard("insets").isNotEmpty() }
        val top = heard("insets").last().getInt("top")
        assertTrue("$top", top in 16..80)
        note("Android ${Build.VERSION.SDK_INT}, WebView ${hello.getString("webview")}, can ${hello.getJSONArray("can")}")
        note("env(safe-area-inset-top): " + js("(() => { const d = document.createElement('div'); d.style.paddingTop = 'env(safe-area-inset-top)'; document.body.append(d); return getComputedStyle(d).paddingTop })()") + ", insets: $top")
        picture("page")
    }

    /** The site only allows films from the phone when it hears that it's the app. A service worker has the phone's own name. */
    @Test fun aServiceWorkerSaysItIsTheAppToo() {
        ask("navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(() => 1)")
        site.who.clear()
        js("location.reload()")
        until("the worker asked") { "/from-the-worker" in site.who }
        page()
        ask("navigator.serviceWorker.getRegistrations().then((all) => Promise.all(all.map((one) => one.unregister()))).then(() => 1)")
        for (path in listOf("/", "/from-the-worker")) assertTrue("${site.who}", "sang-app=1" in site.who[path].orEmpty())
    }

    @Test fun aPageKeptOnThePhoneStaysWhenTheSiteIsAway() {
        ask("new Promise((r) => { navigator.serviceWorker.oncontrollerchange = () => r(1); navigator.serviceWorker.register('/keeper.js') })")
        val reload = {
            js("window.mark = 1; location.reload()")
            until("the kept page is there") { js("window.mark") == null }
            page()
        }
        // The site says no at once.
        site.close()
        reload()
        assertFalse(device.hasObject(By.text(context.getString(R.string.offline_title))))
        // It says nothing until long after the page is there.
        val silence = CountDownLatch(1)
        site = TestSite(instrumentation.context.assets).also { it.silence = silence }
        reload()
        js("navigator.serviceWorker.onmessage = () => { window.unanswered = true }")
        ask("call('system.backAvailable', { on: true })")
        silence.countDown()
        until("the worker had no answer") { js("window.unanswered") == true }
        device.pressBack()
        until("the app still knows its page") { heard("back").size == 1 }
        ask("caches.delete('kept').then(() => navigator.serviceWorker.getRegistrations()).then((all) => Promise.all(all.map((one) => one.unregister()))).then(() => 1)")
    }

    @Test fun framesNeverSeeTheApp() {
        val seen = ask(
            "new Promise((r) => { onmessage = (e) => r(e.data); const f = document.createElement('iframe'); " +
                "f.src = 'http://127.0.0.1:5173/frame'; document.body.append(f); })",
        )
        assertEquals("undefined", seen)
    }

    @Test fun aLinkOpensWithoutLoadingThePageAgain() {
        js("window.mark = 1")
        send("http://localhost:5173/invite?x=1#secret-word")
        until("the link arrives") { heard("open").isNotEmpty() }
        assertEquals("/invite?x=1#secret-word", heard("open").single().getString("path"))
        assertEquals(1, js("window.mark"))
    }

    @Test fun aSharedLinkGoesToTheSharePage() {
        val share = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "See https://example.com/a?b=1&c=2")
        context.startActivity(share.setClass(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        until("it arrives") { heard("open").isNotEmpty() }
        assertEquals(
            "See https://example.com/a?b=1&c=2",
            js("new URL(heard.find((m) => m.event === 'open').data.path, location.href).searchParams.get('text')"),
        )
    }

    @Test fun backClosesASheetBeforeItLeaves() {
        // The page adds a step to its history for each sheet, after a press, and closes it when the step is taken back.
        js("document.onclick = () => history.pushState({ sheet: true }, '')")
        device.click(device.displayWidth / 2, device.displayHeight / 2)
        until("the sheet is open") { js("history.state?.sheet") == true }
        device.pressBack()
        until("the sheet is closed") { js("history.state") == null }
        assertEquals(context.packageName, device.currentPackageName)
        device.pressBack()
        until("the app is left") { device.currentPackageName != context.packageName }
    }

    @Test fun backAsksThePageFirst() {
        ask("call('system.backAvailable', { on: true })")
        device.pressBack()
        until("the page hears it") { heard("back").size == 1 }
        assertFalse(activity.isFinishing)
        ask("call('system.backAvailable', { on: false })")
        device.pressBack()
        until("the app is left") { device.currentPackageName != context.packageName }
    }

    @Test fun hidesTheBarsAndTurns() {
        ask("call('system.immersive', { on: true })")
        ask("call('system.orientation', { to: 'landscape' })")
        until("it turned") { js("innerWidth > innerHeight") == true }
        until("the bars are gone") { heard("insets").last().run { getInt("bottom") == 0 } }
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE, activity.requestedOrientation)
        picture("full-screen")
        ask("call('system.immersive', { on: false })")
        ask("call('system.orientation', { to: 'any' })")
        until("it turned back") { js("innerWidth < innerHeight") == true }
    }

    @Test fun isBrighterAndDimmerOnlyWhileAsked() {
        val glass = { activity.window.attributes.screenBrightness }
        ask("call('device.brightness', { by: -1 })")
        val dimmed = glass()
        assertTrue("$dimmed", dimmed in 0.01f..1f)
        ask("call('device.brightness', { by: -1 })")
        assertTrue("${glass()} after $dimmed", glass() < dimmed || dimmed == 0.01f)
        ask("call('device.bright', { on: true })")
        assertEquals(1f, glass())
        ask("call('device.bright', { on: false })")
        assertTrue("${glass()}", glass() <= dimmed)
        ask("call('device.brightness', { by: 0 })")
        assertEquals(-1f, glass())
    }

    @Test fun isLouderAndSofterByAStep() {
        val audio = context.getSystemService(AudioManager::class.java)
        val loud = { audio.getStreamVolume(AudioManager.STREAM_MUSIC) }
        ask("call('device.volume', { by: -2 })")
        val was = loud()
        ask("call('device.volume', { by: 1 })")
        until("it's louder") { loud() == was + 1 }
        ask("call('device.volume', { by: -1 })")
        until("it's softer") { loud() == was }
    }

    /** An emulated phone may have no light. Then the page isn't told of one, and asking does nothing. */
    @Test fun turnsTheLightOnAndOff() {
        val can = (ask("call('app.hello')") as JSONObject).getJSONArray("can").toString()
        val light = { (ask("call('device.torch')") as JSONObject).getBoolean("on") }
        if ("torch" in can) {
            assertTrue(light())
            assertFalse(light())
        } else {
            assertFalse(light())
        }
    }

    @Test fun whoSignedInStaysSoWhenTheAppIsClosedRightAfter() {
        val name = "just-in-${System.nanoTime()}"
        js("document.cookie = '$name=1; Max-Age=600'")
        device.pressHome()
        // Well before WebView would do it by itself, after 30 seconds.
        until("it's on the disk", seconds = 10) {
            context.dataDir.walk().filter { it.isFile && it.name.startsWith("Cookies") }.any { name in it.readText(Charsets.ISO_8859_1) }
        }
    }

    @Test fun aPageThatCouldNotBeReachedComesBackByItself() {
        val notice = By.text(context.getString(R.string.offline_title))
        js("window.mark = 1")
        site.close()
        js("location.reload()")
        until("the app says so") { device.hasObject(notice) }
        picture("cant-reach")
        site = TestSite(instrumentation.context.assets)
        until("it's there again, without a press") { !device.hasObject(notice) }
        page()
        assertEquals(null, js("window.mark ?? null"))
    }

    @Test fun saysSoWhenItOpensWithoutTheSite() {
        val notice = By.text(context.getString(R.string.offline_title))
        instrumentation.runOnMainSync { activity.finishAndRemoveTask() }
        until("the app is closed") { activity.isDestroyed }
        site.close()
        activity = start(Intent(context, MainActivity::class.java))
        until("the app says so") { device.hasObject(notice) }
        site = TestSite(instrumentation.context.assets).also { it.broken = true }
        until("it asks again and again, though it's answered") { site.asked.count { it == "/" } > 1 }
        assertTrue(device.hasObject(notice))
        site.broken = false
        until("the page comes") { !device.hasObject(notice) }
        page()
    }

    @Test fun aCrashedPageComesBack() {
        val before = activity.web
        instrumentation.runOnMainSync { activity.web.loadUrl("chrome://crash") }
        until("there is a new page") { activity.web !== before }
        page()
        assertEquals("/", js("location.pathname"))
    }
}

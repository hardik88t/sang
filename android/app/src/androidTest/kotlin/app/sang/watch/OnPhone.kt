package app.sang.watch

import android.Manifest.permission.CAMERA
import android.Manifest.permission.POST_NOTIFICATIONS
import android.Manifest.permission.RECORD_AUDIO
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build.VERSION.SDK_INT
import android.os.SystemClock
import androidx.test.platform.app.InstrumentationRegistry.getInstrumentation
import androidx.test.uiautomator.UiDevice
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import org.junit.AssumptionViolatedException
import org.junit.Rule
import org.junit.rules.TestRule
import org.junit.runners.model.Statement

/** The app on a phone, with a page in it, and ways to look at both. */
abstract class OnPhone {
    protected val instrumentation = getInstrumentation()
    protected val context: Context = instrumentation.targetContext
    protected val device: UiDevice = UiDevice.getInstance(instrumentation)
    protected lateinit var activity: MainActivity
    private var results = 0

    /** Whatever has to be there before the app opens. */
    protected open fun before() = Unit
    protected open fun after() = Unit
    /** Waits until the page can be asked things. */
    protected abstract fun page()

    /** Opens the app before each test and closes it after, with a picture in between when the test failed. */
    @get:Rule val around = TestRule { test, description ->
        object : Statement() {
            override fun evaluate() {
                try {
                    open()
                    test.evaluate()
                } catch (e: Throwable) {
                    if (e !is AssumptionViolatedException) picture("failed-${description.methodName}")
                    throw e
                } finally {
                    close()
                }
            }
        }
    }

    private fun open() {
        shell("input keyevent KEYCODE_WAKEUP")
        shell("wm dismiss-keyguard")
        before()
        activity = start(Intent(context, MainActivity::class.java))
        page()
    }

    private fun close() {
        if (::activity.isInitialized) {
            instrumentation.runOnMainSync { activity.finishAndRemoveTask() }
            until("the app is closed") { activity.isDestroyed }
        }
        after()
    }

    protected fun start(intent: Intent) =
        instrumentation.startActivitySync(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity

    /** As another app would, but by name: Android itself only gives us https links, and this site is http. */
    protected fun send(url: String) = context.startActivity(
        Intent(Intent.ACTION_VIEW, Uri.parse(url)).setClass(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )

    protected fun shell(command: String): String = device.executeShellCommand(command)

    /** What the page's script says, read back from JSON. */
    protected fun js(script: String): Any? {
        val latch = CountDownLatch(1)
        var text: String? = null
        instrumentation.runOnMainSync {
            activity.web.evaluateJavascript(script) {
                text = it
                latch.countDown()
            }
        }
        check(latch.await(10, TimeUnit.SECONDS)) { "The page doesn't answer: $script" }
        return text?.let { JSONTokener(it).nextValue() }.takeUnless { it == JSONObject.NULL }
    }

    /** Waits for a promise in the page. */
    protected fun ask(script: String): Any? {
        val key = "r${results++}"
        js(
            "window.results = window.results || {}; (async () => ($script))().then(" +
                "(value) => { results.$key = { value: value ?? null } }, (error) => { results.$key = { error: String(error.message ?? error) } }); 0",
        )
        until("an answer to $script") { js("'$key' in (window.results ?? {})") == true }
        val result = js("results.$key") as JSONObject
        check(!result.has("error")) { "$script: ${result.getString("error")}" }
        return result.get("value").takeUnless { it == JSONObject.NULL }
    }

    protected fun heard(event: String): List<JSONObject> {
        val all = js("heard.filter((m) => m.event === '$event').map((m) => m.data)") as JSONArray
        return List(all.length()) { all.getJSONObject(it) }
    }

    protected fun number(script: String): Double = (js(script) as Number).toDouble()

    protected fun until(what: String, seconds: Long = 20, ready: () -> Boolean) {
        val end = SystemClock.elapsedRealtime() + seconds * 1000
        while (!ready()) {
            if (SystemClock.elapsedRealtime() > end) throw AssertionError("Waited $seconds s until $what")
            SystemClock.sleep(100)
        }
    }

    protected fun allowCalls() {
        listOfNotNull(RECORD_AUDIO, CAMERA, POST_NOTIFICATIONS.takeIf { SDK_INT >= 33 })
            .forEach { instrumentation.uiAutomation.grantRuntimePermission(context.packageName, it) }
    }

    protected fun playFilm(background: Boolean) {
        ask("film.play()")
        until("the film plays") { number("film.currentTime") > 0.5 }
        ask("call('media.set', { title: 'Test film', room: 'Friday', canSeek: true, duration: 120.5, background: $background })")
        ask("call('media.state', { playing: true, at: film.currentTime, rate: 1, atWall: Date.now() })")
    }

    /** Kept with the test's results, to be looked at by a person. */
    protected fun picture(name: String) {
        val folder = File(context.getExternalFilesDir(null), "pictures").apply { mkdirs() }
        val shot: Bitmap = instrumentation.uiAutomation.takeScreenshot() ?: return
        File(folder, "$name.png").outputStream().use { shot.compress(Bitmap.CompressFormat.PNG, 90, it) }
    }

    /** Facts worth knowing that aren't right or wrong; the workflow shows them. */
    protected fun note(text: String) {
        File(context.getExternalFilesDir(null), "notes.txt").appendText("$text\n")
    }
}

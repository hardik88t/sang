package app.sang.watch

import android.app.Notification
import android.app.NotificationManager
import android.media.AudioManager
import android.media.session.MediaController
import android.os.SystemClock
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Films and calls when nobody looks at the page, in the small window and from the lock screen. */
class WatchingTest : OnTestPage() {
    private val audio = context.getSystemService(AudioManager::class.java)

    /** How far the film got in the next seconds, as a share of real time. */
    private fun pace(seconds: Long): Double {
        val from = number("film.currentTime")
        val began = SystemClock.elapsedRealtime()
        SystemClock.sleep(seconds * 1000)
        return (number("film.currentTime") - from) / ((SystemClock.elapsedRealtime() - began) / 1000.0)
    }

    @Test fun theFilmGoesOnInTheBackgroundAndWithTheScreenOff() {
        allowCalls()
        playFilm(background = true)
        device.pressHome()
        until("the app is left") { heard("away").isNotEmpty() }
        val behind = pace(10)
        assertTrue("in the background: $behind", behind > 0.9)
        device.sleep()
        val dark = pace(20)
        note("Film's pace in the background $behind, screen off $dark, page ${js("document.visibilityState")}")
        assertTrue("screen off: $dark", dark > 0.9)
        device.wakeUp()
    }

    @Test fun otherwiseItStops() {
        playFilm(background = false)
        device.pressHome()
        until("the app is left") { heard("away").isNotEmpty() }
        until("the page is hidden") { js("document.visibilityState") == "hidden" }
        until("it stops") { pace(2) < 0.2 }
    }

    @Test fun aCallHoldsMicAndCamera() {
        allowCalls()
        playFilm(background = false)
        val before = audio.mode
        val state = ask("call('call.start', { title: 'Friday', mic: true, camera: true })") as JSONObject
        note("Sound at a call's start: $state")
        val plain = "{ echoCancellation: false, noiseSuppression: false, autoGainControl: false }"
        ask("navigator.mediaDevices.getUserMedia({ audio: $plain, video: true }).then((s) => { window.stream = s; return s.getTracks().length })")
        until("Android knows") { shell("dumpsys activity services ${context.packageName}").contains("KeepAliveService") }
        val quiet = audio.mode
        device.sleep()
        val pace = pace(15)
        val live = js("stream.getTracks().map((t) => t.kind + ' ' + t.readyState + ' ' + t.muted).join(', ')")
        note("Call with the screen off: film's pace $pace, tracks $live")
        assertTrue("film in a call, screen off: $pace", pace > 0.9)
        device.wakeUp()
        ask("navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } }).then((s) => { window.echo = s; return 1 })")
        SystemClock.sleep(500)
        note("Sound mode before $before, mic without echo removal $quiet, with it ${audio.mode} (0 normal, 3 call)")
        note("Mics: " + ask("navigator.mediaDevices.enumerateDevices().then((d) => d.map((x) => x.kind + ':' + x.label).join(', '))"))
        assertEquals("a mic without echo removal leaves the film's sound alone", before, quiet)
        js("[stream, echo].forEach((s) => s.getTracks().forEach((t) => t.stop()))")
        ask("call('call.end')")
    }

    @Test fun theAppSpeaksThePagesLanguage() {
        allowCalls()
        val notices = context.getSystemService(NotificationManager::class.java)
        ask("call('system.language', { to: 'gu-IN' })")
        ask("call('call.start', { title: '', mic: false, camera: false })")
        until("the notification is in Gujarati") {
            notices.activeNotifications.any { it.notification.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() == "કૉલ ચાલુ છે" }
        }
        ask("call('call.end')")
        ask("call('system.language', { to: 'en' })")
        assertEquals("Watching and calls", notices.getNotificationChannel(SangApp.CHANNEL_WATCHING).name)
    }

    @Test fun leavingACallOpensTheSmallWindow() {
        allowCalls()
        playFilm(background = true)
        ask("call('call.start', { title: 'Friday', mic: true, camera: false })")
        ask("call('pip.configure', { auto: true, w: 320, h: 180, rect: { x: 0, y: 0, w: innerWidth, h: Math.round(film.clientHeight) } })")
        picture("before-small-window")
        device.pressHome()
        until("the small window is there") { activity.isInPictureInPictureMode }
        until("the page knows") { heard("pip").lastOrNull()?.getBoolean("on") == true }
        val pace = pace(5)
        note("Small window: ${heard("pip").last()}, page ${js("innerWidth + ' x ' + innerHeight")}, film's pace $pace")
        picture("small-window")
        assertTrue("in the small window: $pace", pace > 0.9)
    }

    @Test fun buttonsOnTheLockScreenReachThePage() {
        allowCalls()
        playFilm(background = true)
        val controls = MediaController(context, checkNotNull(Session.token.value))
        assertEquals("Test film", controls.metadata?.description?.title)
        controls.transportControls.pause()
        until("pause arrives") { heard("media.button").any { it.getString("do") == "pause" } }
        controls.transportControls.seekTo(61_500)
        until("a jump arrives") { heard("media.button").any { it.optDouble("to") == 61.5 } }
        val notices = context.getSystemService(NotificationManager::class.java)
        until("the notification is there") {
            notices.activeNotifications.any { it.notification.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() == "Test film" }
        }
        // For a person to look at; the system takes its time to draw these on a slow phone.
        shell("cmd statusbar expand-settings")
        SystemClock.sleep(4000)
        picture("notification")
        shell("cmd statusbar collapse")
        note("Who holds the sound: " + shell("dumpsys audio").lineSequence().filter { "pack: " in it }.joinToString().take(600))
    }
}

package app.sang.watch

import android.content.Intent
import android.os.SystemClock
import app.sang.core.bridge.CallAction
import org.junit.Assert.assertEquals
import org.junit.Test

/** The real pages in the app, from the first screen on. */
class RealSiteTest : OnRealSite() {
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

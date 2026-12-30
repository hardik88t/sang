package app.sang.watch

import android.graphics.BitmapFactory
import android.graphics.Color
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Android's own player, with its picture under the page. The films are made by test/films.sh. */
class PlayerTest : WithPlayer() {
    @Test fun itsPictureLiesUnderThePage() {
        open("films/h264.ac3.mkv", at = 2.0)
        until("the picture is there") { isGreen(MIDDLE) }
        assertFalse("it never starts by itself", state().getBoolean("playing"))
        assertTrue("the circle lies over the film", near(pixel(CIRCLE), Color.rgb(0xf5, 0xa5, 0x24)))
        assertTrue("the page is still there", near(pixel(BESIDE), Color.rgb(0x11, 0x10, 0x15)))
        picture("player")

        ask("call('player.play')")
        until("it plays") { state().getDouble("at") > 3 }
        assertEquals(listOf(320, 180), listOf(state().getInt("w"), state().getInt("h")))
        assertEquals(10.0, state().getDouble("length"), 0.1)

        ask("call('player.place')")
        until("it's out of sight") { !isGreen(MIDDLE) }
        assertTrue("and goes on", state().getBoolean("playing"))
        ask("call('player.close')")
    }

    /** For a corner of another page, which moves behind the film: nothing there can be clear. */
    @Test fun sendsItsPicturesToThePage() {
        open("films/h264.ac3.mkv", at = 2.0)
        ask("call('player.place', { stage: { x: 0, y: 40, w: innerWidth, h: 200 }, behind: '#204060' })")
        until("the room's colour lies under the page") { near(pixel(ABOVE), Color.rgb(0x20, 0x40, 0x60)) }
        js("document.documentElement.style.background = '#111015'; 0")
        until("and is out of sight when the page isn't clear") { near(pixel(ABOVE), Color.rgb(0x11, 0x10, 0x15)) && !isGreen(MIDDLE) }

        val first = ask("call('player.picture', { w: 320, h: 180 })") as JSONObject
        val bytes = Base64.decode(first.getString("jpeg"), Base64.DEFAULT)
        val picture = checkNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size))
        assertEquals(320 to 180, picture.width to picture.height)
        assertTrue("it is the film", green(picture.getPixel(160, 90)))

        ask("call('player.play')")
        val count = "(async () => { let after = ${first.getInt("n")}, all = 0; const end = Date.now() + 3000; " +
            "while (Date.now() < end) { after = (await call('player.picture', { w: 320, h: 180, after })).n; all++; } return all; })()"
        val sent = (ask(count) as Number).toInt()
        note("Player: ${sent / 3} pictures of ${bytes.size} bytes a second for the corner, of 24")
        assertTrue("$sent in 3 seconds", sent > 15)

        // It stands still, and whoever waits for the next one hears that there is none.
        ask("call('player.pause')")
        until("it stands") { !state().getBoolean("playing") }
        js("window.end = null; (async () => { let after; for (;;) after = (await call('player.picture', { w: 32, h: 18, after })).n })().catch((e) => { end = e.message }); 0")
        ask("call('player.close')")
        until("it's told") { js("end") == "gone" }
    }

    /** The page counts on by itself from what it hears: too early a "playing" puts it ahead of the film. */
    @Test fun saysThatItPlaysOnceItMoves() {
        open("films/h264.ac3.mkv", at = 1.0)
        ask("call('player.play')")
        goesOnAsItSaid(1.0)
        ask("call('player.seek', { to: 5 })")
        goesOnAsItSaid(5.0)
    }

    /** Looked at a moment later and not longer: at times an emulated phone's sound goes slower than its clock. */
    private fun goesOnAsItSaid(from: Double) {
        val here = from..from + 3
        fun said() = heard("player").firstOrNull { it.getBoolean("playing") && !it.getBoolean("seeking") && it.getDouble("at") in here }
        until("it says that it plays") { said() != null }
        fun now() = onMain { checkNotNull(player.inside).currentPosition / 1000.0 to System.currentTimeMillis() }
        until("it went on a little") { now().first > from + 0.3 }
        val (at, wall) = now()
        val said = checkNotNull(said())
        assertEquals("$said", said.getDouble("at") + (wall - said.getLong("atWall")) / 1000.0, at, 0.2)
    }

    @Test fun jumpsToTheVeryPicture() = jumpsIn("films/h264.ac3.mkv")

    @Test fun jumpsToTheVeryPictureWithItsOwnDecoder() {
        onMain { player.alwaysByItself = true }
        jumpsIn("films/hevc.eac3.mkv")
    }

    /** As it does for who left it there. After its last picture no other one comes. */
    @Test fun opensAtTheVeryEnd() {
        onMain { player.alwaysByItself = true }
        open("films/hevc.eac3.mkv", at = 0.0)
        val end = state().getDouble("length") - 0.001
        open("films/hevc.eac3.mkv", at = end)
        assertEquals(end, state().getDouble("at"), 0.05)
        ask("call('player.seek', { to: 3 })")
        until("it's at 3") { state().run { !getBoolean("seeking") && getDouble("at") in 2.95..3.05 } }
        assertEquals(3.0, shown, 1.0 / 24 + 0.001)
    }

    /** Its dots aren't square: it is stored wider than it's shown. */
    @Test fun knowsTheShapeOfAnOldFilm() {
        open("films/mpeg2.ac3.ts", at = 0.0)
        until("its shape is known") { state().optInt("w") > 0 }
        assertEquals(240 to 180, state().run { getInt("w") to getInt("h") })
    }

    private fun jumpsIn(film: String) {
        open(film, at = 0.0)
        for (to in listOf(7.3, 1.1, 6.02)) {
            ask("call('player.seek', { to: $to })")
            until("it's at $to") { state().run { !getBoolean("seeking") && getString("state") == "ready" && getDouble("at") in to - 0.05..to + 0.05 } }
            // 24 pictures a second. The first one on the screen after a jump is the one of that moment, or the next.
            assertEquals(to, shown, 1.0 / 24 + 0.001)
        }
    }

    @Test fun tellsWhatIsInTheFile() {
        val look = ask("call('player.look', { url: '${address("films/tracks.mkv")}' })") as JSONObject
        assertEquals("video/avc", look.getJSONObject("picture").getString("codec"))
        val sounds = look.getJSONArray("sounds").all()
        assertEquals(listOf("audio/ac3", "audio/mp4a-latm"), sounds.map { it.getString("codec") })
        assertEquals(listOf("en", "hi"), sounds.map { it.getString("language") })
        assertEquals(listOf(true, false), sounds.map { it.getBoolean("usual") })
        assertEquals("Surround", sounds[0].getString("title"))
        assertEquals(6, sounds[0].getInt("channels"))
        assertTrue(look.toString(), sounds.all { it.getBoolean("plays") })
        val captions = look.getJSONArray("captions").all()
        assertEquals(listOf("application/x-subrip", "text/x-ssa", "application/pgs", "application/vobsub"), captions.map { it.getString("codec") })
        assertEquals(listOf("words", "words", "pictures", "pictures"), captions.map { it.getString("kind") })
        assertTrue(look.toString(), captions.all { it.getBoolean("plays") })
    }

    @Test fun wordsGoToThePageAndPicturesOfWordsOverTheFilm() {
        open("films/tracks.mkv", at = 0.0)
        for (track in 1..2) {
            ask("call('player.captions', { track: $track, delay: 0 })")
            until("the words of $track are here") { words(track).size >= 2 }
            assertEquals(listOf(listOf(1.0, 3.0, "Hello."), listOf(4.0, 6.0, "Who is there?")), words(track).distinct())
        }
        for (track in 3..4) {
            ask("call('player.captions', { track: $track, delay: 0 })")
            ask("call('player.seek', { to: 5 })")
            until("pictures of $track are there") { near(pixel(LOW), Color.WHITE) }
            picture("player-captions-$track")
            // It is there from the fourth second to the sixth. Later than the file says, it isn't there yet.
            ask("call('player.captions', { track: $track, delay: 1.5 })")
            until("not yet") { !near(pixel(LOW), Color.WHITE) }
            ask("call('player.captions', { track: $track, delay: 0 })")
            until("there again") { near(pixel(LOW), Color.WHITE) }
            ask("call('player.seek', { to: 6.5 })")
            until("and gone") { !near(pixel(LOW), Color.WHITE) }
            ask("call('player.seek', { to: 5 })")
            until("back for the last question") { near(pixel(LOW), Color.WHITE) }
        }
        ask("call('player.captions', { delay: 0 })")
        until("no captions") { !near(pixel(LOW), Color.WHITE) }
    }

    @Test fun changesTheSound() {
        open("films/tracks.mkv", at = 0.0)
        ask("call('player.play')")
        until("it plays") { state().getDouble("at") > 0.5 }
        assertEquals("audio/ac3", sound())
        ask("call('player.sound', { volume: 0.5, muted: false, track: 2 })")
        until("the other sound") { sound() == "audio/mp4a-latm" }
        val then = state().getDouble("at")
        until("it goes on") { state().getDouble("at") > then + 1 }
        ask("call('player.sound', { volume: 0.5, muted: true, track: 1 })")
        until("the first again") { sound() == "audio/ac3" }
    }

    @Test fun saysWhyAFilmDoesNotPlay() {
        open("films/nothing.mkv", at = 0.0, ready = false)
        until("it's gone") { state().optString("why") == "gone" }
        assertEquals("failed", state().getString("state"))
        val error = runCatching { ask("call('player.look', { url: '${address("films/nothing.mkv")}' })") }.exceptionOrNull()
        assertTrue("$error", error?.message.orEmpty().endsWith("gone"))
        open("other-page", at = 0.0, ready = false)
        until("it's no film") { state().optString("why") == "unsupported" }
        val other = runCatching { ask("call('player.open', { turn: 1, url: 'file:///etc/hosts', at: 0, rate: 1 })") }.exceptionOrNull()
        assertTrue("$other", other?.message.orEmpty().endsWith("bad-request"))
    }

    private fun sound() = onMain { player.inside?.audioFormat?.sampleMimeType }

    private fun words(track: Int) = heard("player.words").filter { it.getInt("track") == track }
        .map { listOf(it.getDouble("from"), it.optDouble("to"), it.getString("text")) }

    private fun JSONArray.all() = List(length()) { getJSONObject(it) }
}

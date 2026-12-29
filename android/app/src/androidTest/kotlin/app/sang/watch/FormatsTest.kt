package app.sang.watch

import android.os.SystemClock
import androidx.media3.common.util.UnstableApi
import kotlin.math.abs
import kotlin.math.roundToInt
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Which films play where: in the page's own video, and in the app's player. The numbers go to the notes. */
@UnstableApi
class FormatsTest : WithPlayer() {
    private val films = checkNotNull(instrumentation.context.assets.list("films")).sorted()

    @Test fun theAppPlaysThemAll() = assertEquals("these don't play", emptyList<String>(), films.filterNot(::plays))

    /** On a phone that has no decoder for them. VP9 is left to the phone: every one has it. */
    @Test fun theAppsOwnDecodersPlayThem() {
        onMain { player.alwaysByItself = true }
        assertEquals("these don't play", emptyList<String>(), films.filterNot { "vp9" in it }.filterNot(::plays))
    }

    @Test fun thePhonesDecoderGetsTheScreenAfterTheAppsOwn() {
        onMain { player.alwaysByItself = true }
        assertTrue("its own", plays("mpeg2.ac3.ts"))
        onMain { player.alwaysByItself = false }
        assertTrue("the phone's", plays("vp9.flac.mkv"))
    }

    private fun plays(film: String): Boolean {
        open("films/$film", at = 0.0, ready = false)
        ask("call('player.play')")
        val done = runCatching { until("$film plays", 15) { state().run { getDouble("at") > 1.5 || getString("state") == "failed" } } }.isSuccess
        val (sound, picture) = onMain { player.inside.let { (it?.audioDecoderCounters?.renderedOutputBufferCount ?: 0) to (it?.videoDecoderCounters?.renderedOutputBufferCount ?: 0) } }
        val dropped = onMain { player.inside?.videoDecoderCounters?.droppedBufferCount }
        val green = isGreen(MIDDLE)
        val whose = if (onMain { player.alwaysByItself }) "Its own" else "App"
        note("$whose, $film: ${state().getString("state")} ${state().optString("why")}, at ${state().getDouble("at")}, $picture pictures, $dropped dropped, $sound sounds, green $green, ${decoders()}")
        return done && state().getString("state") != "failed" && sound > 0 && picture > 10 && green
    }

    /** Not right or wrong: what the WebView of this phone does with each. The page goes by it. */
    @Test fun whatThePageItselfPlays() {
        for (film in films) {
            val seen = ask(
                "new Promise((done) => { const v = document.createElement('video'); v.src = '/films/$film'; document.body.append(v); " +
                    "const end = () => { done(JSON.stringify({ at: v.currentTime, w: v.videoWidth, error: v.error && v.error.message, " +
                    "pictures: v.webkitDecodedFrameCount, sound: v.webkitAudioDecodedByteCount, says: v.canPlayType(${mime(film)}) })); v.remove(); }; " +
                    "const late = setTimeout(end, 6000); v.onerror = () => { clearTimeout(late); end(); }; " +
                    "v.ontimeupdate = () => { if (v.currentTime > 1.5) { clearTimeout(late); v.ontimeupdate = null; end(); } }; v.play().catch(() => {}); })",
            )
            note("Page, $film: $seen")
        }
    }

    @Test fun keepsUpWithTheRoom() {
        open("films/h264.ac3.mkv", at = 0.0)
        val start = took("player.play", "{}", "m.playing")
        until("it plays a while") { state().getDouble("at") > 3 }
        val offs = off.sorted()
        note("Player: starts after $start ms; its clock is ${offs[offs.size / 2] / 1000.0} ms from the picture, ${offs[offs.size / 20] / 1000.0} to ${offs[offs.size * 19 / 20] / 1000.0} for 9 of 10")
        assertTrue("its clock is the picture's: $offs", abs(offs[offs.size / 2]) < 50_000)
        for (rate in listOf(1.015, 0.97, 1.12, 1.5, 2.0)) {
            note("Player: at speed $rate its clock is off by ${speedsUp(rate)}")
        }
        ask("call('player.rate', { rate: 1 })")
        val seeks = listOf(8.0, 1.0, 5.5, 4.9).map { took("player.seek", "{ to: $it }", "!m.seeking && m.state === 'ready'") }
        note("Player: jumps take $seeks ms while playing")
        note("Player: stops after ${took("player.pause", "{}", "!m.playing")} ms")
        val still = listOf(8.0, 1.0, 5.5, 4.9).map { took("player.seek", "{ to: $it }", "!m.seeking && m.state === 'ready'") }
        note("Player: jumps take $still ms while it stands")
    }

    private fun took(call: String, args: String, isIt: String) = (ask("took('$call', $args, 'player', (m) => $isIt)") as Number).toInt()

    /** How far the film's clock is from where the new speed should have it, at so many milliseconds after it was asked. */
    private fun speedsUp(rate: Double): String {
        ask("call('player.rate', { rate: 1 })")
        ask("call('player.seek', { to: 1 })")
        until("it plays") { onMain { player.inside?.run { isPlaying && currentPosition > 2000 } } == true }
        val (asked, from) = onMain {
            player.rate(rate)
            SystemClock.elapsedRealtimeNanos() to checkNotNull(player.inside).currentPosition
        }
        return listOf(100, 200, 300, 500, 800, 1200, 1700, 2500).joinToString(prefix = "ms: ") { at ->
            until("$at ms later") { SystemClock.elapsedRealtimeNanos() - asked > at * 1_000_000L }
            val (time, place) = onMain { SystemClock.elapsedRealtimeNanos() - asked to checkNotNull(player.inside).currentPosition }
            "${(place - from - time / 1e6 * rate).roundToInt()} at $at"
        }
    }

    private fun decoders() = onMain { player.inside?.run { "${videoFormat?.sampleMimeType} ${audioFormat?.sampleMimeType}" } }

    private fun mime(film: String) = JSONObject.quote(if (film.endsWith("mkv")) "video/x-matroska" else if (film.endsWith("ts")) "video/mp2t" else "video/x-msvideo")
}

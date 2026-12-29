package app.sang.watch

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** A film saved as a file and played by the page from this phone. */
class FilmsOnPhoneTest : OnTestPage() {
    private val ref = "{ key: 'url:test', version: '1' }"

    @Test fun savesPlaysAndLeavesNoTrace() {
        ask("call('films.save', { ...$ref, title: 'Test film', url: location.origin + '/film.mp4?s=1', wifiOnly: false, whole: true })")
        until("it's saved") { heard("film").any { it.getString("state") == "done" } }
        val url = (ask("call('films.open', $ref)") as JSONObject).getString("url")
        assertTrue(url, url.startsWith("http://127.0.0.1:"))
        site.asked.clear()

        ask("new Promise((r, no) => { film.onerror = () => no(new Error(film.error.message)); film.onloadeddata = r; film.src = '$url'; })")
        ask("film.play()")
        js("film.currentTime = 100")
        until("it plays from there") { number("film.currentTime") > 101 }
        // The soft light around the film reads its picture, which a page may only do with leave from the server.
        val seen = ask(
            "(() => { const c = document.createElement('canvas'); c.width = 8; c.height = 8; const x = c.getContext('2d'); " +
                "x.drawImage(film, 0, 0, 8, 8); return x.getImageData(0, 0, 8, 8).data.length })()",
        )
        assertEquals(256, seen)
        assertEquals("the site isn't asked", emptyList<String>(), site.asked.filter { it.startsWith("/film") })

        val where = ask("call('films.export', { ...$ref, name: 'Test film.mp4' })") as JSONObject
        note("Saved to the phone: ${where.getString("where")}")
        ask("call('films.remove', $ref)")
        assertEquals(0, (ask("call('films.list')") as JSONObject).getJSONArray("films").length())
    }

    @Test fun streamsThroughThePhoneWithoutKeepingIt() {
        ask("call('films.save', { ...$ref, title: 'Test film', url: location.origin + '/film.mp4?s=2', wifiOnly: false, whole: false })")
        val url = (ask("call('films.open', $ref)") as JSONObject).getString("url")
        ask("new Promise((r, no) => { film.onerror = () => no(new Error(film.error.message)); film.onloadeddata = r; film.src = '$url'; })")
        ask("film.play()")
        until("it plays") { number("film.currentTime") > 1 }
        ask("call('films.remove', $ref)")
    }
}

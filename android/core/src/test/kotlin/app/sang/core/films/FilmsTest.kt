package app.sang.core.films

import app.sang.core.bridge.ErrorCode
import app.sang.core.bridge.FilmPhase
import app.sang.core.bridge.FilmRef
import app.sang.core.bridge.FilmSave
import java.io.File
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URI
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class FilmsTest {
    @get:Rule val folder = TemporaryFolder()

    private val film = Site.film(3_000_000)
    private val site = Site(film)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val ref = FilmRef("drive:abc", "v1")
    private lateinit var films: Films

    private val host = object : FetchHost {
        @Volatile var network = CompletableDeferred(Unit)
        @Volatile var free = Long.MAX_VALUE
        override suspend fun awaitNetwork(wifiOnly: Boolean) = network.await()
        override fun freeSpace() = free
        override fun changed(film: FilmFile) = Unit
    }

    private val times = FilmFetcher.Times(connect = 1000, silence = 300, firstWait = 20, longestWait = 100)

    private fun start() = Films(File(folder.root, "films"), ORIGIN, scope, host, times)

    @Before fun before() {
        films = start()
    }

    @After fun after() {
        films.close()
        scope.cancel()
        site.close()
    }

    private fun ask(whole: Boolean = true, from: Site = site) = FilmSave(ref.key, ref.version, "A film", from.url, whole = whole)

    private suspend fun until(what: String, ready: () -> Boolean) = try {
        withTimeout(10_000) { while (!ready()) delay(10) }
    } catch (e: Exception) {
        throw AssertionError("$what: ${films.list().films}, asked ${site.asked}", e)
    }

    private fun state() = films.list().films.single()

    private suspend fun done() = until("done") { state().state == FilmPhase.DONE }

    private fun get(url: String, range: String? = null, method: String = "GET"): HttpURLConnection =
        (URI(url).toURL().openConnection() as HttpURLConnection).apply {
            requestMethod = method
            range?.let { setRequestProperty("Range", it) }
        }

    @Test fun `saves a whole film once`() = runBlocking {
        films.save(ask())
        done()
        assertArrayEquals(film, films.file(ref).bytesFile().readBytes())
        assertEquals(listOf(0L until film.size), site.asked.toList())
    }

    @Test fun `carries on where it was cut, loading nothing twice`() = runBlocking {
        site.troubles += listOf(Site.Trouble.CUT, Site.Trouble.SILENT, Site.Trouble.BUSY, Site.Trouble.EMPTY)
        films.save(ask())
        done()
        assertArrayEquals(film, films.file(ref).bytesFile().readBytes())
        assertTrue("${site.asked}", site.asked.zipWithNext().all { (a, b) -> b.first >= a.first })
        assertEquals(1_000_000L, site.asked[1].first)
    }

    @Test fun `survives the app being closed`() = runBlocking {
        site.slow = 5
        films.save(ask())
        until("some of it") { state().have > 500_000 }
        films.pause(ref)
        until("paused") { state().state == FilmPhase.PAUSED }
        val have = state().have
        films.close()
        site.slow = 0
        val before = site.asked.size
        films = start()
        assertEquals(FilmPhase.PAUSED, state().state)
        assertEquals(have, state().have)
        films.resume(ref)
        done()
        assertArrayEquals(film, films.file(ref).bytesFile().readBytes())
        assertEquals(have, site.asked[before].first)
    }

    /** The app may be closed the moment after. */
    @Test fun `a film that rests is on the disk`() = runBlocking {
        site.slow = 5
        val root = folder.newFolder()
        val file = FilmFile.create(root, FilmRecord(ref.key, ref.version, "A film", site.url))
        val job = scope.launch { FilmFetcher(file, host, times).run() }
        until("some of it") { file.state().have > 100_000 }
        file.change { it.copy(paused = true) }
        until("it rests") { file.state().state == FilmPhase.PAUSED }
        assertEquals(file.state().have, FilmFile.read(root.listFiles().orEmpty().single())?.state()?.have)
        job.cancel()
    }

    @Test fun `loads what the player jumps to first`() = runBlocking {
        site.slow = 10
        films.save(ask())
        until("begun") { state().have > 50_000 }
        val got = get(films.open(ref), "bytes=2500000-2500099").inputStream.readBytes()
        assertArrayEquals(film.copyOfRange(2_500_000, 2_500_100), got)
        assertTrue("before most of the film was here: ${state()}", state().have < 1_500_000)
        site.slow = 0
        done()
        assertArrayEquals(film, films.file(ref).bytesFile().readBytes())
    }

    @Test fun `a silent request never keeps the player waiting`() = runBlocking {
        site.troubles += Site.Trouble.SILENT
        films.save(ask())
        until("silent") { state().have == 1_000_000L }
        val began = System.nanoTime()
        get(films.open(ref), "bytes=2000000-2000009").inputStream.readBytes()
        assertTrue((System.nanoTime() - began) / 1_000_000 < 1500)
    }

    @Test fun `without saving, loads only near the player`() = runBlocking {
        films.save(ask(whole = false))
        delay(100)
        assertEquals(emptyList<LongRange>(), site.asked.toList())
        val answer = get(films.open(ref), "bytes=100-199")
        assertArrayEquals(film.copyOfRange(100, 200), answer.inputStream.readBytes())
        assertEquals(206, answer.responseCode)
        assertEquals("bytes 100-199/${film.size}", answer.getHeaderField("Content-Range"))
        assertEquals(ORIGIN, answer.getHeaderField("Access-Control-Allow-Origin"))
    }

    @Test fun `a changed film starts again`() = runBlocking {
        site.troubles += listOf(Site.Trouble.CUT, Site.Trouble.EXPIRED)
        films.save(ask())
        until("some of it, and no more") { state().run { have > 0 && why == ErrorCode.EXPIRED } }
        films.close()
        site.film = Site.film(2_000_000, seed = 2)
        site.etag = "\"two\""
        films = start()
        films.resume(ref)
        done()
        assertArrayEquals(site.film, films.file(ref).bytesFile().readBytes())
    }

    /** Sang keeps a copy of a film, and gives that one from then on: the same bytes with a tag of its own. */
    @Test fun `goes on with the same film on another site`() = runBlocking {
        Site(film, "\"copy\"").use { copy ->
            site.troubles += listOf(Site.Trouble.CUT, Site.Trouble.EXPIRED)
            films.save(ask())
            until("some of it, and no more") { state().run { have > 0 && why == ErrorCode.EXPIRED } }
            val here = state().have
            films.save(ask(from = copy))
            done()
            assertEquals(here, copy.asked.first().first)
            assertArrayEquals(film, films.file(ref).bytesFile().readBytes())
        }
    }

    @Test fun `starts again when another site has another film`() = runBlocking {
        Site(Site.film(2_000_000, seed = 2), "\"copy\"").use { other ->
            site.troubles += listOf(Site.Trouble.CUT, Site.Trouble.EXPIRED)
            films.save(ask())
            until("some of it, and no more") { state().run { have > 0 && why == ErrorCode.EXPIRED } }
            films.save(ask(from = other))
            done()
            assertArrayEquals(other.film, films.file(ref).bytesFile().readBytes())
        }
    }

    @Test fun `works with a site that gives only whole films`() = runBlocking {
        site.ranges = false
        site.troubles += Site.Trouble.CUT
        films.save(ask())
        done()
        assertArrayEquals(film, films.file(ref).bytesFile().readBytes())
    }

    @Test fun `says why, and goes on with a new address`() = runBlocking {
        site.troubles += Site.Trouble.EXPIRED
        films.save(ask())
        until("expired") { state().why == ErrorCode.EXPIRED }
        films.save(ask())
        done()
        assertEquals(null, state().why)
    }

    @Test fun `stops before the phone is full`() = runBlocking {
        host.free = 1000
        films.save(ask())
        until("no space") { state().why == ErrorCode.NO_SPACE }
        assertEquals(0L, state().have)
        host.free = Long.MAX_VALUE
        films.resume(ref)
        done()
    }

    @Test fun `waits for the network`() = runBlocking {
        host.network = CompletableDeferred()
        films.save(ask())
        delay(100)
        assertEquals(FilmPhase.WAITING, state().state)
        host.network.complete(Unit)
        done()
    }

    @Test fun `removing leaves nothing behind`() = runBlocking {
        site.slow = 5
        films.save(ask())
        until("begun") { state().have > 0 }
        films.remove(ref)
        assertTrue(films.list().films.isEmpty())
        assertEquals(0, File(folder.root, "films").list()?.size)
    }

    @Test fun `gives nothing without the secret`() = runBlocking {
        films.save(ask())
        done()
        val url = films.open(ref)
        val (secret, id) = url.substringAfter("//").split('/').drop(1)
        assertEquals(404, get(url.replace(secret, "0".repeat(32))).responseCode)
        assertEquals(404, get(url.replace(id, "../$id")).responseCode)
        assertEquals(405, get(url, method = "PUT").responseCode)
        assertEquals(200, get(url, method = "HEAD").responseCode)
        assertEquals(416, get(url, "bytes=${film.size}-").responseCode)
    }

    @Test fun `gives the end of a film far over 4 GB`() = runBlocking {
        val size = 5L * 1024 * 1024 * 1024
        films.close()
        val big = FilmRef("url:big", "1")
        val root = File(folder.root, "films")
        val file = FilmFile.create(root, FilmRecord(big.key, big.version, "Big", "https://x.invalid/", size = size, ranges = listOf(listOf(0, size))))
        RandomAccessFile(file.bytesFile(), "rw").use {
            it.setLength(size)
            it.seek(size - 4)
            it.write(byteArrayOf(1, 2, 3, 4))
        }
        films = start()
        val answer = get(films.open(big), "bytes=${size - 4}-")
        assertArrayEquals(byteArrayOf(1, 2, 3, 4), answer.inputStream.readBytes())
        assertEquals("bytes ${size - 4}-${size - 1}/$size", answer.getHeaderField("Content-Range"))
    }

    @Test fun `a folder name says nothing about the film`() {
        val name = FilmFile.folder("url:https://example.com/Secret Film.mp4?key=abc", "1")
        assertFalse(name.contains("Secret") || name.contains("abc"))
        assertEquals(40, name.length)
    }

    private companion object {
        const val ORIGIN = "http://localhost:5173"
    }
}

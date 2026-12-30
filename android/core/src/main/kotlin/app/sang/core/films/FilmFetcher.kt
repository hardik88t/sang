package app.sang.core.films

import app.sang.core.bridge.ErrorCode
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** What the fetcher needs from the phone. */
interface FetchHost {
    /** Returns once this film may use the network: there is one, and it's Wi-Fi if it must be. */
    suspend fun awaitNetwork(wifiOnly: Boolean)

    /** Bytes that may still be written, with a margin already taken off. */
    fun freeSpace(): Long

    /** The state changed: progress, a failure, done. Called often. */
    fun changed(film: FilmFile)
}

/**
 * The only one who loads a film, so nobody ever waits for a piece that somebody else holds.
 * It loads what the player asks for first, then the rest from there on, then the beginning.
 */
class FilmFetcher(private val film: FilmFile, private val host: FetchHost, private val times: Times = Times()) {
    /** Kept apart so that tests don't wait. */
    data class Times(val connect: Int = 10_000, val silence: Int = 12_000, val firstWait: Long = 1_000, val longestWait: Long = 60_000)

    private val nudge = Channel<Unit>(Channel.CONFLATED)
    private val letGo = Channel<Unit>(Channel.CONFLATED)

    @Volatile private var wanted = 0L
    @Volatile private var playing = false
    @Volatile private var loadingAt = -1L

    /** This site only gives whole films, from the start. */
    @Volatile private var wholeOnly = false
    private var askedLast: String? = null

    /** The player needs the bytes from here on. */
    fun want(at: Long) {
        wanted = at
        playing = true
        nudge.trySend(Unit)
        val loading = loadingAt
        // The running request may be silent: don't wait for its next byte to find out that it's not needed.
        if (loading >= 0 && !wholeOnly && film.endFrom(at) == at && at !in loading..loading + NEAR) letGo.trySend(Unit)
    }

    /** Nobody is playing it any more. */
    fun rest() {
        playing = false
    }

    /** The record changed: a new address, paused, carried on. */
    fun wake() {
        nudge.trySend(Unit)
    }

    /** Runs until the film is all here or the coroutine is cancelled. */
    suspend fun run() {
        var tries = 0
        try {
            while (!film.done) {
                val gap = next()
                if (gap == null || film.record.why != null) {
                    nudge.receive()
                    tries = 0
                    continue
                }
                host.awaitNetwork(film.record.wifiOnly && !playing)
                val before = film.state().have
                val result = withContext(Dispatchers.IO) { load(gap) }
                if (next() == null) settle() else film.busy = false
                val got = film.state().have - before
                if (got > 0) tries = 0
                when (if (result == Result.More && got == 0L) Result.Again() else result) {
                    Result.More, Result.Moved -> Unit
                    is Result.Stop -> fail((result as Result.Stop).code)
                    is Result.Again -> {
                        tries++
                        host.changed(film)
                        val wait = maxOf((result as? Result.Again)?.after ?: 0, minOf(times.longestWait, times.firstWait shl minOf(tries - 1, 10)))
                        withTimeoutOrNull(wait) { nudge.receive() }
                    }
                }
            }
        } finally {
            settle()
            host.changed(film)
        }
    }

    /** On the disk first: whoever hears that a film rests may close the app right after. */
    private fun settle() = try {
        film.close()
    } finally {
        film.busy = false
    }

    private fun fail(code: ErrorCode) {
        film.change { it.copy(why = code) }
        host.changed(film)
    }

    /** What to load now, or null when there is nothing to do until someone asks. */
    private fun next(): LongRange? {
        val at = wanted
        val whole = film.record.whole && !film.record.paused
        if (!whole && !playing) return null
        val size = film.record.size ?: return 0L..Long.MAX_VALUE - 1
        if (wholeOnly) return film.gapFrom(0)
        val ahead = film.gapFrom(minOf(at, size)) ?: if (whole) film.gapFrom(0) else null
        if (ahead == null || whole) return ahead
        val end = minOf(ahead.last, at + AHEAD - 1)
        return if (ahead.first <= end) ahead.first..end else null
    }

    private sealed interface Result {
        data object More : Result

        /** Given up on purpose: the player needs another part first. */
        data object Moved : Result
        data class Again(val after: Long = 0) : Result
        data class Stop(val code: ErrorCode) : Result
    }

    private suspend fun load(gap: LongRange): Result {
        val url = film.record.url
        val (connection, site) = try {
            address(url).openConnection() as HttpURLConnection to siteOf(url)
        } catch (_: IOException) {
            return Result.Stop(ErrorCode.FAILED)
        }
        if (site != askedLast) wholeOnly = false
        askedLast = site
        letGo.tryReceive()
        loadingAt = gap.first
        film.busy = true
        host.changed(film)
        return coroutineScope {
            // Reading blocks a thread; closing the connection is what ends it.
            val guard = launch {
                try {
                    letGo.receive()
                } finally {
                    connection.disconnect()
                }
            }
            try {
                ask(connection, gap, site)
                take(connection, gap, site)
            } catch (_: IOException) {
                currentCoroutineContext().ensureActive()
                when {
                    guard.isCompleted -> Result.Moved
                    host.freeSpace() <= 0 -> Result.Stop(ErrorCode.NO_SPACE)
                    else -> Result.Again()
                }
            } finally {
                loadingAt = -1
                guard.cancel()
            }
        }
    }

    private fun ask(connection: HttpURLConnection, gap: LongRange, site: String) {
        val record = film.record
        connection.connectTimeout = times.connect
        connection.readTimeout = times.silence
        connection.useCaches = false
        connection.setRequestProperty("Accept-Encoding", "identity")
        val end = if (gap.last >= Long.MAX_VALUE - 1) "" else gap.last.toString()
        connection.setRequestProperty("Range", "bytes=${gap.first}-$end")
        record.referer?.let { connection.setRequestProperty("Referer", it) }
        tagOn(site)?.takeUnless { it.startsWith("W/") }?.let { connection.setRequestProperty("If-Range", it) }
        connection.responseCode
    }

    private suspend fun take(connection: HttpURLConnection, gap: LongRange, site: String): Result {
        val etag = connection.getHeaderField("ETag")
        var at = gap.first
        when (val code = connection.responseCode) {
            206 -> {
                val answer = ContentRange.parse(connection.getHeaderField("Content-Range")) ?: return Result.Again()
                if (answer.first != gap.first) return Result.Again()
                if (!sameFilm(answer.size, etag, site)) return Result.More
            }
            200 -> {
                // The whole film from its start: it changed, or the site can't give a part.
                if (gap.first != 0L) wholeOnly = true
                val size = connection.contentLengthLong.takeIf { it > 0 }
                if (gap.first != 0L) film.startAgain(size, etag, site) else sameFilm(size, etag, site)
                at = 0
            }
            401, 403, 410 -> return Result.Stop(ErrorCode.EXPIRED)
            404 -> return Result.Stop(ErrorCode.GONE)
            416 -> {
                film.startAgain(null, null, null)
                return Result.Again()
            }
            408, 429, in 500..599 -> return Result.Again(retryAfter(connection))
            else -> return Result.Stop(if (code in 300..499) ErrorCode.FAILED else ErrorCode.NETWORK)
        }
        val missing = (film.record.size ?: 0) - film.state().have
        if (film.record.whole && missing > host.freeSpace()) return Result.Stop(ErrorCode.NO_SPACE)
        connection.inputStream.use { return pump(it, at) }
    }

    /** False when the film behind the address is another one than before; its bytes are thrown away. */
    private fun sameFilm(size: Long?, etag: String?, site: String): Boolean {
        val (known, tag) = film.record.size to tagOn(site)
        if (known != null && size != null && size != known || etag != null && tag != null && etag != tag) {
            film.startAgain(size, etag, site)
            return false
        }
        film.change { it.copy(size = known ?: size, etag = etag ?: tag, etagSite = site) }
        return true
    }

    private fun tagOn(site: String) = film.record.run { etag.takeIf { etagSite == site } }

    private suspend fun pump(input: InputStream, start: Long): Result {
        val buffer = ByteArray(64 * 1024)
        var at = start
        var told = System.nanoTime()
        while (true) {
            currentCoroutineContext().ensureActive()
            val count = input.read(buffer)
            if (count < 0) break
            film.write(at, buffer, count)
            at += count
            loadingAt = at
            if (System.nanoTime() - told > TELL_EVERY) {
                told = System.nanoTime()
                host.changed(film)
            }
            if (betterElsewhere(at)) return Result.More
        }
        if (film.record.size == null) film.change { it.copy(size = at) }
        film.saveIndex()
        host.changed(film)
        return Result.More
    }

    /** True when this request should end: the player jumped, the film was paused, or this part is here already. */
    private fun betterElsewhere(at: Long): Boolean {
        val gap = next() ?: return true
        if (film.record.size == null || wholeOnly) return false
        return gap.first !in at..at + NEAR
    }

    private fun retryAfter(connection: HttpURLConnection): Long =
        (connection.getHeaderField("Retry-After")?.toLongOrNull() ?: 0).coerceIn(0, 300) * 1000

    private companion object {
        /** How far ahead of the player to load when the whole film isn't wanted. */
        const val AHEAD = 48L * 1024 * 1024

        /** A jump this short is reached sooner by reading on than by asking again. */
        const val NEAR = 1024L * 1024
        const val TELL_EVERY = 500_000_000L
    }
}

package app.sang.core.films

import app.sang.core.bridge.BridgeJson
import app.sang.core.bridge.ErrorCode
import app.sang.core.bridge.FilmPhase
import app.sang.core.bridge.FilmState
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlinx.serialization.Serializable

/** What the app remembers about a film between starts. */
@Serializable
data class FilmRecord(
    val key: String,
    val version: String,
    val title: String,
    val url: String,
    val referer: String? = null,
    val mime: String? = null,
    val size: Long? = null,
    /** It only says something on the site that gave it: Sang's own copy of a film has another one than the link's. */
    val etag: String? = null,
    val etagSite: String? = null,
    val wifiOnly: Boolean = false,
    val whole: Boolean = true,
    val paused: Boolean = false,
    val why: ErrorCode? = null,
    val ranges: List<List<Long>> = emptyList(),
)

/** One film on the disk: its bytes, which of them are here, and what is known about it. */
class FilmFile private constructor(private val dir: File, record: FilmRecord) {
    private val bytes = File(dir, "film")
    private val index = File(dir, "film.json")
    private val here = RangeSet.ofPairs(record.ranges)
    private val lock = ReentrantLock()
    private val news = lock.newCondition()
    private var writer: RandomAccessFile? = null
    private var unsaved = 0L

    @Volatile var record: FilmRecord = record
        private set

    /** Raised while a request for this film is running. */
    @Volatile var busy: Boolean = false

    val key get() = record.key
    val version get() = record.version
    val done: Boolean get() = lock.withLock { record.size?.let { here.has(0, it) } ?: false }

    fun state(): FilmState = lock.withLock {
        val r = record
        FilmState(
            key = r.key,
            version = r.version,
            title = r.title,
            state = when {
                r.size != null && here.has(0, r.size) -> FilmPhase.DONE
                r.why != null -> FilmPhase.FAILED
                busy -> FilmPhase.SAVING
                r.paused || !r.whole -> FilmPhase.PAUSED
                else -> FilmPhase.WAITING
            },
            have = here.total,
            size = r.size,
            ranges = here.toPairs(),
            why = r.why,
        )
    }

    fun change(edit: (FilmRecord) -> FilmRecord) = lock.withLock {
        val next = edit(record)
        if (next != record) {
            record = next
            saveIndex()
            news.signalAll()
        }
    }

    /** The film at the address isn't the one we had: start again. */
    fun startAgain(size: Long?, etag: String?, site: String?) = lock.withLock {
        here.clear()
        writer?.close()
        writer = null
        bytes.delete()
        record = record.copy(size = size, etag = etag, etagSite = site)
        saveIndex()
    }

    fun write(at: Long, from: ByteArray, count: Int) = lock.withLock {
        val out = writer ?: RandomAccessFile(bytes, "rw").also { writer = it }
        out.seek(at)
        out.write(from, 0, count)
        here.add(at, at + count)
        unsaved += count
        if (unsaved >= SAVE_EVERY) saveIndex()
        news.signalAll()
    }

    fun endFrom(at: Long): Long = lock.withLock { here.endFrom(at) }

    fun gapFrom(at: Long): LongRange? = lock.withLock { here.gapFrom(at, record.size ?: Long.MAX_VALUE) }

    /** Waits until the byte at `at` is here. False when it didn't come in time or never will. */
    fun awaitByte(at: Long, millis: Long): Boolean = await(millis) { here.endFrom(at) > at }

    fun awaitSize(millis: Long): Long? {
        await(millis) { record.size != null }
        return record.size
    }

    private inline fun await(millis: Long, ready: () -> Boolean): Boolean = lock.withLock {
        val until = System.nanoTime() + millis * 1_000_000
        while (!ready()) {
            val left = (until - System.nanoTime()) / 1_000_000
            // An address that ran out is replaced by the page within seconds; other reasons are final.
            if (left <= 0 || record.why != null && record.why != ErrorCode.EXPIRED) return false
            news.await(left, TimeUnit.MILLISECONDS)
        }
        true
    }

    fun openForReading(): RandomAccessFile = RandomAccessFile(bytes, "r")

    fun bytesFile(): File = bytes

    fun saveIndex() = lock.withLock {
        // The bytes first, then the note that says they are here.
        writer?.fd?.sync()
        record = record.copy(ranges = here.toPairs())
        val next = File(dir, "film.json.new")
        next.writeText(BridgeJson.encodeToString(FilmRecord.serializer(), record))
        if (!next.renameTo(index)) throw IOException("Couldn't keep ${index.name}")
        unsaved = 0
    }

    fun close() = lock.withLock {
        if (unsaved > 0) saveIndex()
        writer?.close()
        writer = null
    }

    companion object {
        private const val SAVE_EVERY = 8L * 1024 * 1024

        fun create(root: File, record: FilmRecord): FilmFile {
            val dir = File(root, folder(record.key, record.version))
            if (!dir.isDirectory && !dir.mkdirs()) throw IOException("Couldn't make a folder for a film")
            return FilmFile(dir, record).also { it.saveIndex() }
        }

        /** Null for a folder that holds no film we can read. */
        fun read(dir: File): FilmFile? = try {
            val record = BridgeJson.decodeFromString(FilmRecord.serializer(), File(dir, "film.json").readText())
            FilmFile(dir, record).takeIf { File(dir, "film").length() >= (record.ranges.lastOrNull()?.get(1) ?: 0) }
        } catch (_: IOException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        }

        /** Never the key itself: it may hold an address or a title. */
        fun folder(key: String, version: String): String =
            MessageDigest.getInstance("SHA-256").digest("$key\n$version".toByteArray())
                .joinToString("") { "%02x".format(it) }.take(40)
    }
}

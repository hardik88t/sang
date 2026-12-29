package app.sang.core.films

import app.sang.core.bridge.BridgeFailure
import app.sang.core.bridge.ErrorCode
import app.sang.core.bridge.FilmList
import app.sang.core.bridge.FilmRef
import app.sang.core.bridge.FilmSave
import app.sang.core.bridge.FilmState
import java.io.Closeable
import java.io.File
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** All films on this phone, and who is being loaded now. `scope` must run on background threads. */
class Films(
    private val root: File,
    origin: String,
    private val scope: CoroutineScope,
    private val host: FetchHost,
    private val times: FilmFetcher.Times = FilmFetcher.Times(),
) : Closeable {
    private inner class Entry(override val file: FilmFile) : Servable {
        val fetcher = FilmFetcher(file, host, times)
        val readers = AtomicInteger()
        var job: Job? = null

        override fun want(at: Long) {
            fetcher.want(at)
            if (job?.isActive != true && !file.done) scope.launch { balance() }
        }

        override fun rest() = fetcher.rest()
    }

    /** One reader of a film. The film is at rest when the last one has gone. */
    private inner class Reader(private val entry: Entry) : Servable {
        private var counted = false
        override val file get() = entry.file

        override fun want(at: Long) {
            if (!counted) entry.readers.incrementAndGet()
            counted = true
            entry.want(at)
        }

        override fun rest() {
            if (counted && entry.readers.decrementAndGet() == 0) {
                entry.rest()
                scope.launch { balance() }
            }
            counted = false
        }
    }

    private val lock = Mutex()
    private val entries = LinkedHashMap<String, Entry>()
    private val server = FilmServer(origin) { id -> synchronized(entries) { entries[id] }?.let(::Reader) }
    private val loading = MutableStateFlow(0)

    /** How many films are being loaded: while there are any, the app must be kept alive. */
    val active: StateFlow<Int> get() = loading

    init {
        root.mkdirs()
        root.listFiles { it: File -> it.isDirectory }.orEmpty().sortedBy { it.lastModified() }.forEach { dir ->
            val file = FilmFile.read(dir)
            if (file == null) dir.deleteRecursively() else entries[dir.name] = Entry(file)
        }
        scope.launch { balance() }
    }

    suspend fun save(ask: FilmSave): FilmState {
        if (!ask.url.startsWith("https://") && !ask.url.startsWith("http://localhost")) {
            throw BridgeFailure(ErrorCode.BAD_REQUEST, "url")
        }
        val id = FilmFile.folder(ask.key, ask.version)
        val entry = lock.withLock {
            val known = synchronized(entries) { entries[id] }
            known?.file?.change {
                it.copy(
                    title = ask.title, url = ask.url, referer = ask.referer, mime = ask.mime ?: it.mime,
                    wifiOnly = ask.wifiOnly, whole = ask.whole || it.whole, paused = false, why = null,
                )
            }
            known ?: Entry(
                FilmFile.create(
                    root,
                    FilmRecord(
                        key = ask.key, version = ask.version, title = ask.title, url = ask.url, referer = ask.referer,
                        mime = ask.mime, size = ask.size, wifiOnly = ask.wifiOnly, whole = ask.whole,
                    ),
                ),
            ).also { synchronized(entries) { entries[id] = it } }
        }
        entry.fetcher.wake()
        balance()
        return entry.file.state()
    }

    suspend fun pause(ref: FilmRef) = edit(ref) { it.copy(paused = true) }

    suspend fun resume(ref: FilmRef) = edit(ref) { it.copy(paused = false, whole = true, why = null) }

    private suspend fun edit(ref: FilmRef, change: (FilmRecord) -> FilmRecord): FilmState {
        val entry = entry(ref)
        entry.file.change(change)
        entry.fetcher.wake()
        balance()
        return entry.file.state().also { host.changed(entry.file) }
    }

    suspend fun remove(ref: FilmRef) {
        val id = FilmFile.folder(ref.key, ref.version)
        lock.withLock {
            val entry = synchronized(entries) { entries.remove(id) } ?: return
            entry.job?.cancelAndJoin()
            File(root, id).deleteRecursively()
        }
        balance()
    }

    fun list(): FilmList =
        FilmList(synchronized(entries) { entries.values.toList() }.map { it.file.state() }, maxOf(0, host.freeSpace()))

    /** An address for the page's player, good until the app is closed. */
    fun open(ref: FilmRef): String {
        entry(ref)
        return server.url(FilmFile.folder(ref.key, ref.version))
    }

    fun file(ref: FilmRef): FilmFile = entry(ref).file

    private fun entry(ref: FilmRef): Entry =
        synchronized(entries) { entries[FilmFile.folder(ref.key, ref.version)] }
            ?: throw BridgeFailure(ErrorCode.GONE, "No such film here")

    /** Films being played always load; besides them, a few at a time in the order they were asked for. */
    private suspend fun balance(): Unit = lock.withLock {
        val all = synchronized(entries) { entries.values.toList() }.filter { !it.file.done }
        val played = all.filter { it.readers.get() > 0 }
        val waiting = all.filter { it.readers.get() == 0 && it.file.record.run { whole && !paused && why == null } }
        val run = (played + waiting.take(maxOf(0, AT_ONCE - played.size))).toSet()
        all.forEach { entry ->
            val running = entry.job?.isActive == true
            if (entry in run && !running) {
                val before = entry.job
                entry.job = scope.launch {
                    before?.join() // it may still be putting its last bytes away
                    entry.fetcher.run()
                }.also { job -> job.invokeOnCompletion { scope.launch { balance() } } }
            } else if (entry !in run && running) {
                entry.job?.cancel()
            }
        }
        loading.value = run.size
    }

    override fun close() = server.close()

    private companion object {
        const val AT_ONCE = 2
    }
}

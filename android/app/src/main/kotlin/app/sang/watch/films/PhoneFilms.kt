package app.sang.watch.films

import android.content.ContentValues
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET
import android.net.NetworkCapabilities.NET_CAPABILITY_NOT_METERED
import android.os.Environment
import android.os.storage.StorageManager
import android.provider.MediaStore
import app.sang.watch.BuildConfig
import app.sang.core.bridge.BridgeFailure
import app.sang.core.bridge.ErrorCode
import app.sang.core.bridge.FilmExport
import app.sang.core.bridge.FilmExported
import app.sang.core.bridge.FilmPhase
import app.sang.core.bridge.FilmRef
import app.sang.core.bridge.FilmSave
import app.sang.core.bridge.FilmState
import app.sang.core.films.FetchHost
import app.sang.core.films.FilmFile
import app.sang.core.films.Films
import java.io.File
import java.io.IOException
import java.io.OutputStream
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.channels.BufferOverflow

/** Films as real files on this phone. What to keep, and for how long, is the page's decision. */
class PhoneFilms(private val context: Context, scope: CoroutineScope) : FetchHost {
    private enum class Net { NONE, METERED, FREE }

    private val net = MutableStateFlow(Net.NONE)
    private val news = MutableSharedFlow<FilmState>(extraBufferCapacity = 64, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    private val folder = File(context.noBackupFilesDir, "films")

    /** Every step of every film. */
    val changes: SharedFlow<FilmState> get() = news

    init {
        context.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(
            object : ConnectivityManager.NetworkCallback() {
                override fun onCapabilitiesChanged(network: Network, can: NetworkCapabilities) {
                    net.value = when {
                        !can.hasCapability(NET_CAPABILITY_INTERNET) -> Net.NONE
                        can.hasCapability(NET_CAPABILITY_NOT_METERED) -> Net.FREE
                        else -> Net.METERED
                    }
                }

                override fun onLost(network: Network) {
                    net.value = Net.NONE
                }
            },
        )
    }

    private val films = Films(folder, BuildConfig.ORIGIN, CoroutineScope(SupervisorJob() + Dispatchers.IO), this)
    val active get() = films.active

    init {
        scope.launch { films.active.collect { if (it > 0) FilmJob.schedule(context) } }
    }

    override suspend fun awaitNetwork(wifiOnly: Boolean) {
        net.first { it == Net.FREE || it == Net.METERED && !wifiOnly }
    }

    /** What Android would make room for, by clearing other apps' caches if need be. */
    override fun freeSpace(): Long = try {
        val storage = context.getSystemService(StorageManager::class.java)
        storage.getAllocatableBytes(storage.getUuidForPath(context.noBackupFilesDir)) - KEEP_FREE
    } catch (_: IOException) {
        0
    }

    override fun changed(film: FilmFile) {
        news.tryEmit(film.state())
    }

    suspend fun save(ask: FilmSave) = background { films.save(ask) }
    suspend fun pause(ref: FilmRef) = background { films.pause(ref) }
    suspend fun resume(ref: FilmRef) = background { films.resume(ref) }
    suspend fun remove(ref: FilmRef) = background { films.remove(ref) }
    suspend fun list() = background { films.list() }
    suspend fun open(ref: FilmRef) = background { films.open(ref) }

    /** Puts a copy among the phone's own videos, where other apps find it. */
    suspend fun export(ask: FilmExport): FilmExported = background {
        val file = films.file(FilmRef(ask.key, ask.version))
        if (file.state().state != FilmPhase.DONE) throw BridgeFailure(ErrorCode.FAILED, "Not all here yet")
        val name = ask.name.replace(Regex("""[\\/:*?"<>|\p{Cntrl}]"""), " ").trim().take(120).ifEmpty { "Film.mp4" }
        val about = ContentValues().apply {
            put(MediaStore.Video.Media.DISPLAY_NAME, name)
            put(MediaStore.Video.Media.MIME_TYPE, file.record.mime ?: "video/mp4")
            put(MediaStore.Video.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MOVIES}/Sang")
            put(MediaStore.Video.Media.IS_PENDING, 1)
        }
        val resolver = context.contentResolver
        val place = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), about)
            ?: throw BridgeFailure(ErrorCode.FAILED, "No place for it")
        try {
            (resolver.openOutputStream(place) ?: throw IOException("closed")).use { to: OutputStream ->
                file.bytesFile().inputStream().use { it.copyTo(to, 1024 * 1024) }
            }
            resolver.update(place, ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }, null, null)
        } catch (e: IOException) {
            resolver.delete(place, null, null)
            throw BridgeFailure(if (freeSpace() <= 0) ErrorCode.NO_SPACE else ErrorCode.FAILED, e.message.orEmpty())
        }
        FilmExported("${Environment.DIRECTORY_MOVIES}/Sang/$name")
    }

    private suspend fun <T> background(what: suspend () -> T): T = withContext(Dispatchers.IO) { what() }

    private companion object {
        /** A phone that is completely full misbehaves. */
        const val KEEP_FREE = 1024L * 1024 * 1024
    }
}

package app.sang.watch.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build.VERSION.SDK_INT
import android.os.Build.VERSION_CODES.S
import android.os.Build.VERSION_CODES.TIRAMISU
import android.util.Log
import app.sang.watch.BuildConfig
import app.sang.watch.SangApp
import app.sang.core.bridge.UpdatePhase
import app.sang.core.bridge.UpdateState
import app.sang.core.update.Latest
import app.sang.core.update.Verdict
import app.sang.core.update.judge
import app.sang.core.update.sha256
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The app isn't in a store, so it fetches its own new versions from our site, and only from there. */
class Updater(private val context: Context, private val scope: CoroutineScope) {
    private val now = MutableStateFlow(UpdateState(UpdatePhase.NONE))
    val state: StateFlow<UpdateState> get() = now
    private val file = File(context.cacheDir, "update.apk")
    private var found: Verdict.Newer? = null
    private var work: Job? = null

    /** A test build has another name and key, so it can't be replaced by a real one. */
    val possible = !BuildConfig.DEBUG

    suspend fun check(): UpdateState {
        if (!possible || now.value.state == UpdatePhase.LOADING) return now.value
        // Back from Android's settings, where updates were allowed: go on with the one that was asked for.
        if (now.value.state == UpdatePhase.NEEDS_PERMISSION && context.packageManager.canRequestPackageInstalls()) return install()
        val answer = withContext(Dispatchers.IO) { ask() } ?: return now.value
        when (val verdict = judge(answer, BuildConfig.VERSION_CODE.toLong(), BuildConfig.ORIGIN)) {
            is Verdict.Newer -> {
                val known = found?.latest?.code == verdict.latest.code
                found = verdict
                if (!known) set(UpdatePhase.FOUND)
            }
            is Verdict.Refused -> Log.w(TAG, "Not taken: ${verdict.why}")
            Verdict.UpToDate -> file.delete()
        }
        return now.value
    }

    /** Fetches it if need be, then hands it to Android, which may ask the person. */
    fun install(): UpdateState {
        val next = found ?: return now.value
        if (!context.packageManager.canRequestPackageInstalls()) return set(UpdatePhase.NEEDS_PERMISSION)
        if (work?.isActive != true) {
            set(UpdatePhase.LOADING)
            work = scope.launch {
                val fine = withContext(Dispatchers.IO) {
                    try {
                        fetch(next)
                        checkSigner()
                        hand()
                        true
                    } catch (e: IOException) {
                        Log.w(TAG, "Update failed: ${e.message}")
                        file.delete()
                        false
                    }
                }
                set(if (fine) UpdatePhase.READY else UpdatePhase.FAILED)
            }
        }
        return now.value
    }

    fun failed(why: String?) {
        Log.w(TAG, "Android refused the update: $why")
        set(UpdatePhase.FAILED)
    }

    private fun set(phase: UpdatePhase): UpdateState {
        now.value = UpdateState(phase, found?.latest?.version, found?.required ?: false)
        return now.value
    }

    private fun open(url: String) = (URI(url).toURL().openConnection() as HttpURLConnection).apply {
        connectTimeout = 10_000
        readTimeout = 20_000
        instanceFollowRedirects = false // it's our own address or nothing
    }

    private fun ask(): Latest? = try {
        val connection = open("${BuildConfig.ORIGIN}/app/latest.json")
        if (connection.responseCode != 200) null else Latest.parse(connection.inputStream.use { it.reader().readText().take(4096) })
    } catch (_: IOException) {
        null
    }

    private fun fetch(next: Verdict.Newer) {
        val wanted = next.latest
        if (file.length() == wanted.bytes && file.inputStream().use(::sha256) == wanted.sha256) return
        val connection = open(next.url)
        if (connection.responseCode != 200) throw IOException("answer ${connection.responseCode}")
        connection.inputStream.use { from ->
            file.outputStream().use { to ->
                val buffer = ByteArray(64 * 1024)
                var left = wanted.bytes
                while (true) {
                    val count = from.read(buffer)
                    if (count < 0) break
                    left -= count
                    if (left < 0) throw IOException("larger than said")
                    to.write(buffer, 0, count)
                }
            }
        }
        if (file.length() != wanted.bytes || file.inputStream().use(::sha256) != wanted.sha256) throw IOException("not the file it should be")
    }

    /** Android checks this as well. Doing it first gives a plain answer instead of its dialog. */
    private fun checkSigner() {
        val flags = PackageManager.GET_SIGNING_CERTIFICATES
        val manager = context.packageManager
        val next = manager.getPackageArchiveInfo(file.path, flags) ?: throw IOException("not an app")
        if (next.packageName != context.packageName) throw IOException("another app")
        if (next.longVersionCode <= BuildConfig.VERSION_CODE) throw IOException("not newer")
        val theirs = next.signingInfo?.signingCertificateHistory?.toSet() ?: return
        val mine = manager.getPackageInfo(context.packageName, flags).signingInfo?.apkContentsSigners?.toSet().orEmpty()
        if (theirs.none { it in mine }) throw IOException("another key")
    }

    private fun hand() {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(file.length())
            setInstallReason(PackageManager.INSTALL_REASON_USER)
            if (SDK_INT >= S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            if (SDK_INT >= TIRAMISU) setPackageSource(PackageInstaller.PACKAGE_SOURCE_DOWNLOADED_FILE)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("sang", 0, file.length()).use { to ->
                file.inputStream().use { it.copyTo(to) }
                session.fsync(to)
            }
            val answer = PendingIntent.getBroadcast(
                context, id, Intent(context, InstallReceiver::class.java).setPackage(context.packageName),
                PendingIntent.FLAG_UPDATE_CURRENT or if (SDK_INT >= S) PendingIntent.FLAG_MUTABLE else 0,
            )
            session.commit(answer.intentSender)
        }
    }

    private companion object {
        const val TAG = "SangUpdate"
    }
}

/** Android's answer to an update. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") // the typed way is broken on Android 13
                val ask = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                context.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            PackageInstaller.STATUS_SUCCESS -> Unit
            else -> (context.applicationContext as SangApp).updater.failed(intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE))
        }
    }
}

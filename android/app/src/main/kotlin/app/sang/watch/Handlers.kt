package app.sang.watch

import android.Manifest.permission.CAMERA
import android.Manifest.permission.POST_NOTIFICATIONS
import android.Manifest.permission.RECORD_AUDIO
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build.VERSION.SDK_INT
import android.os.Build.VERSION_CODES.S
import android.os.Build.VERSION_CODES.TIRAMISU
import android.provider.Settings
import androidx.core.net.toUri
import app.sang.core.bridge.BridgeFailure
import app.sang.core.bridge.CallStart
import app.sang.core.bridge.Calls
import app.sang.core.bridge.Can
import app.sang.core.bridge.Dispatcher
import app.sang.core.bridge.Empty
import app.sang.core.bridge.ErrorCode
import app.sang.core.bridge.FilmUrl
import app.sang.core.bridge.Hello
import app.sang.core.bridge.PipEntered
import app.sang.core.bridge.PlayerPlace
import app.sang.core.bridge.SettingsPage
import app.sang.core.bridge.Share
import app.sang.core.bridge.Signals
import app.sang.core.bridge.Toggle
import app.sang.watch.call.KeepAliveService
import app.sang.watch.page.webViewVersion
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/** What the app does for each thing the page can ask. The list of them is [Calls]. */
class Handlers(private val activity: MainActivity, private val app: SangApp) {
    fun register(calls: Dispatcher) {
        system(calls)
        watching(calls)
        films(calls)
        tv(calls)
        player(calls)
        calls.on(Calls.updateCheck) { app.updater.check() }
        calls.on(Calls.updateInstall) { app.updater.install() }
        check(calls.names.size == Calls.all.size) { "Without a handler: ${Calls.all.map { it.name } - calls.names}" }
    }

    private fun system(calls: Dispatcher) = with(activity) {
        calls.on(Calls.hello) {
            screen.brightness(0) // a page that begins anew knows nothing of what it asked for before
            hello()
        }
        calls.on(Calls.immersive) { nothing { screen.immersive(it.on) } }
        calls.on(Calls.orientation) { nothing { screen.turn(it.to) } }
        calls.on(Calls.keepOn) { nothing { screen.keepOn(it.on) } }
        calls.on(Calls.bars) { nothing { screen.paint(it) } }
        calls.on(Calls.language) { nothing { app.speak(it.to) } }
        calls.on(Calls.torch) { Toggle(torch.turn()) }
        calls.on(Calls.volume) { nothing { sound.turn(it.by) } }
        calls.on(Calls.brightness) { nothing { screen.brightness(it.by) } }
        calls.on(Calls.bright) { nothing { screen.bright(it.on) } }
        calls.on(Calls.backAvailable) { nothing { pageHasBack(it.on) } }
        calls.on(Calls.share) { nothing { share(it) } }
        calls.on(Calls.openSettings) { nothing { openSettings(it.page) } }
    }

    private fun hello(): Hello {
        activity.bridge.tell(Signals.insets, activity.screen.insets)
        activity.bridge.tell(Signals.audio, activity.sound.state())
        return Hello(
            app = BuildConfig.VERSION_NAME,
            code = BuildConfig.VERSION_CODE,
            webview = webViewVersion(activity).name,
            sdk = SDK_INT,
            can = buildList {
                add(Can.BACKGROUND)
                add(Can.MEDIA_BUTTONS)
                add(Can.SHARE)
                add(Can.SAVE_FILMS)
                add(Can.EXPORT_FILMS)
                add(Can.PLAYER)
                add(Can.LEVELS)
                if (activity.torch.possible) add(Can.TORCH)
                if (activity.pip.possible) add(Can.PIP_ROOM)
                if (activity.tv.possible) add(Can.CAST)
                if (app.updater.possible) add(Can.UPDATE)
            },
        )
    }

    private fun watching(calls: Dispatcher) = with(activity) {
        calls.on(Calls.callStart) { startCall(it) }
        calls.on(Calls.callUpdate) { now ->
            nothing {
                val call = Session.call.value ?: throw BridgeFailure(ErrorCode.GONE, "Not in a call")
                if (now.camera && !call.camera) permissions(CAMERA)
                if (now.mic && !call.mic) permissions(RECORD_AUDIO)
                Session.call.value = call.copy(mic = now.mic, camera = now.camera)
            }
        }
        calls.on(Calls.callEnd) { nothing { Session.call.value = null } }
        calls.on(Calls.audioState) { sound.state() }
        calls.on(Calls.mediaSet) { nothing { media.set(it) } }
        calls.on(Calls.mediaState) { nothing { media.play(it) } }
        calls.on(Calls.mediaClear) { nothing { media.clear() } }
        calls.on(Calls.pipConfigure) {
            nothing {
                pip.configure(it)
                pageMayLeave()
            }
        }
        calls.on(Calls.pipEnter) { PipEntered(pip.enter()) }
    }

    /**
     * Before the page opens the mic: Android lets an app hold on to mic and camera with the screen
     * off only if it said so while it could be seen.
     */
    private suspend fun startCall(call: CallStart) = with(activity) {
        val names = buildList {
            if (call.mic) add(RECORD_AUDIO)
            if (call.camera) add(CAMERA)
            if (SDK_INT >= TIRAMISU) add(POST_NOTIFICATIONS)
        }
        val given = permissions(*names.toTypedArray())
        Session.call.value = call
        KeepAliveService.start(this)
        if (call.mic && RECORD_AUDIO !in given) {
            val forever = !shouldShowRequestPermissionRationale(RECORD_AUDIO)
            Session.call.value = call.copy(mic = false)
            throw BridgeFailure(if (forever) ErrorCode.DENIED_FOREVER else ErrorCode.DENIED, "mic")
        }
        sound.state()
    }

    private suspend fun permissions(vararg names: String): Set<String> = suspendCancellableCoroutine { waiting ->
        activity.askPermissions(names.toList()) { if (waiting.isActive) waiting.resume(it) }
    }

    private fun films(calls: Dispatcher) {
        val films = app.films
        calls.on(Calls.filmsSave) { films.save(it) }
        calls.on(Calls.filmsPause) { films.pause(it) }
        calls.on(Calls.filmsResume) { films.resume(it) }
        calls.on(Calls.filmsRemove) { nothing { films.remove(it) } }
        calls.on(Calls.filmsList) { films.list() }
        calls.on(Calls.filmsOpen) { FilmUrl(films.open(it)) }
        calls.on(Calls.filmsExport) { films.export(it) }
    }

    private fun tv(calls: Dispatcher) = with(activity) {
        calls.on(Calls.castState) { tv.state() }
        calls.on(Calls.castPick) { tv.pick() }
        calls.on(Calls.castStop) { tv.leave() }
        calls.on(Calls.castLoad) { tv.load(it) }
        calls.on(Calls.castControl) { nothing { tv.control(it) } }
    }

    private fun player(calls: Dispatcher) = with(activity) {
        calls.on(Calls.playerLook) { player.look(it) }
        calls.on(Calls.playerOpen) { nothing { player.open(it) } }
        calls.on(Calls.playerPlay) { nothing { player.play() } }
        calls.on(Calls.playerPause) { nothing { player.pause() } }
        calls.on(Calls.playerSeek) { nothing { player.seek(it.to) } }
        calls.on(Calls.playerRate) { nothing { player.rate(it.rate) } }
        calls.on(Calls.playerSound) { nothing { player.sound(it) } }
        calls.on(Calls.playerCaptions) { nothing { player.captions(it) } }
        calls.on(Calls.playerPlace) { nothing { under.place(it) } }
        calls.on(Calls.playerPicture) { player.picture(it) }
        calls.on(Calls.playerClose) {
            nothing {
                player.close()
                under.place(PlayerPlace())
            }
        }
    }

    private fun share(what: Share) {
        val text = listOfNotNull(what.text, what.url).joinToString("\n")
        if (text.isBlank()) throw BridgeFailure(ErrorCode.BAD_REQUEST, "Nothing to share")
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        what.title?.let { send.putExtra(Intent.EXTRA_SUBJECT, it).putExtra(Intent.EXTRA_TITLE, it) }
        activity.open(Intent.createChooser(send, what.title))
    }

    private fun openSettings(page: SettingsPage) {
        val self = "package:${activity.packageName}".toUri()
        activity.open(
            when (page) {
                SettingsPage.APP -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, self)
                SettingsPage.LINKS ->
                    if (SDK_INT >= S) Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, self)
                    else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, self)
                SettingsPage.INSTALL -> Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, self)
                SettingsPage.BATTERY -> Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            },
        )
    }

    private fun Activity.open(what: Intent) = try {
        startActivity(what)
    } catch (_: ActivityNotFoundException) {
        throw BridgeFailure(ErrorCode.UNSUPPORTED, "No such page on this phone")
    }

    private inline fun nothing(what: () -> Unit): Empty {
        what()
        return Empty
    }
}

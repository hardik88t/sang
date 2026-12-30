package app.sang.core.bridge

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.serializer

/**
 * The words the page and the app exchange. The page's half is `packages/bridge/src/contract.ts`;
 * both are tested with the examples in `packages/bridge/contract`. Add to it, never change what is
 * there: an app on a phone may be older than the page it shows.
 */
const val BRIDGE_VERSION = 1

@Serializable
data class Request(
    val v: Int,
    val id: Int,
    val call: String,
    val args: JsonElement = JsonObject(emptyMap()),
)

@Serializable
data class Response(
    val v: Int = BRIDGE_VERSION,
    val id: Int,
    val ok: Boolean,
    val value: JsonElement? = null,
    val error: NativeError? = null,
)

@Serializable
data class Event(val v: Int = BRIDGE_VERSION, val event: String, val data: JsonElement)

@Serializable
data class NativeError(val code: ErrorCode, val text: String)

@Serializable
enum class ErrorCode {
    @SerialName("unsupported") UNSUPPORTED,
    @SerialName("bad-request") BAD_REQUEST,
    @SerialName("denied") DENIED,
    @SerialName("denied-forever") DENIED_FOREVER,
    @SerialName("cancelled") CANCELLED,
    @SerialName("no-space") NO_SPACE,
    @SerialName("network") NETWORK,
    @SerialName("expired") EXPIRED,
    @SerialName("gone") GONE,
    @SerialName("failed") FAILED,
}

/** Thrown by a handler to answer the page with a reason. */
class BridgeFailure(val code: ErrorCode, text: String) : Exception(text)

/** For calls without arguments, answers and events that say nothing more. */
@Serializable
data object Empty

// --- app and system

/** What this app can do. The page asks for these, never for a version. */
object Can {
    const val PIP_ROOM = "pip-room"
    const val BACKGROUND = "background"
    const val MEDIA_BUTTONS = "media-buttons"
    const val CAST = "cast"
    const val SAVE_FILMS = "save-films"
    const val EXPORT_FILMS = "export-films"
    const val SHARE = "share"
    const val UPDATE = "update"
    const val PLAYER = "player"
}

@Serializable
data class Hello(
    val bridge: Int = BRIDGE_VERSION,
    val app: String,
    val code: Int,
    val webview: String,
    val sdk: Int,
    val can: List<String>,
)

@Serializable data class Toggle(val on: Boolean)

@Serializable
enum class Orientation {
    @SerialName("landscape") LANDSCAPE,
    @SerialName("portrait") PORTRAIT,
    @SerialName("any") ANY,
}

@Serializable data class SetOrientation(val to: Orientation)

/** `dark` says that the page is dark, so the bars need light icons. `colour` is `#rrggbb`. */
@Serializable data class SetBars(val dark: Boolean, val colour: String)

/** `to` is the language of the page, as in its `lang`. */
@Serializable data class SetLanguage(val to: String)

@Serializable data class Share(val title: String? = null, val text: String? = null, val url: String? = null)

@Serializable
enum class SettingsPage {
    @SerialName("app") APP,
    @SerialName("links") LINKS,
    @SerialName("install") INSTALL,
    @SerialName("battery") BATTERY,
}

@Serializable data class OpenSettings(val page: SettingsPage)

/** Parts of the screen the page must keep clear, in CSS pixels. */
@Serializable data class Insets(val top: Int, val right: Int, val bottom: Int, val left: Int, val keyboard: Int)

@Serializable data class Resumed(val away: Long)

/** A link or something shared: a path on this site, with its query. */
@Serializable data class Open(val path: String)

// --- calls and sound

@Serializable data class CallStart(val title: String, val mic: Boolean, val camera: Boolean)

@Serializable data class CallUpdate(val mic: Boolean, val camera: Boolean)

@Serializable
enum class CallAction {
    @SerialName("mic") MIC,
    @SerialName("camera") CAMERA,
    @SerialName("leave") LEAVE,
}

@Serializable data class CallButton(val `do`: CallAction)

@Serializable
enum class SoundOut {
    @SerialName("speaker") SPEAKER,
    @SerialName("wired") WIRED,
    @SerialName("usb") USB,
    @SerialName("bluetooth") BLUETOOTH,
    @SerialName("ble") BLE,
}

@Serializable
enum class Mic {
    @SerialName("phone") PHONE,
    @SerialName("wired") WIRED,
    @SerialName("usb") USB,
    @SerialName("bluetooth") BLUETOOTH,
}

/**
 * `callMode`: the phone treats its sound as a phone call now, which makes a film flat.
 * `echoes`: it has no echo canceller of its own, so what its speaker plays, its mic hears.
 */
@Serializable
data class AudioState(
    val out: SoundOut, val name: String? = null, val mics: List<Mic>, val callMode: Boolean, val echoes: Boolean? = null,
)

// --- media session and small window

@Serializable
data class MediaInfo(
    val title: String,
    val room: String? = null,
    val art: String? = null,
    val duration: Double? = null,
    val canSeek: Boolean,
    /** Keep playing when the app isn't on the screen. */
    val background: Boolean,
)

/** `at` is the place in the film in seconds, `atWall` the phone's clock (ms) at that moment. */
@Serializable data class MediaState(val playing: Boolean, val at: Double, val rate: Double, val atWall: Long)

@Serializable
enum class MediaAction {
    @SerialName("play") PLAY,
    @SerialName("pause") PAUSE,
    @SerialName("seek") SEEK,
    @SerialName("next") NEXT,
    @SerialName("previous") PREVIOUS,

    /** Headphones were pulled out, or a phone call came in: silent on this phone only. */
    @SerialName("hush") HUSH,
    @SerialName("unhush") UNHUSH,
}

@Serializable data class MediaButton(val `do`: MediaAction, val to: Double? = null, val by: Double? = null)

@Serializable data class Rect(val x: Int, val y: Int, val w: Int, val h: Int)

/** `w` and `h` are the film's shape, `rect` its place on the page in CSS pixels. */
@Serializable data class PipConfigure(val auto: Boolean, val w: Int, val h: Int, val rect: Rect? = null)

@Serializable data class PipEntered(val entered: Boolean)

@Serializable data class PipState(val on: Boolean, val w: Int, val h: Int)

// --- films on the phone

/** A film is its key and its version. The address may change as often as it likes. */
@Serializable data class FilmRef(val key: String, val version: String)

@Serializable
data class FilmSave(
    val key: String,
    val version: String,
    val title: String,
    val url: String,
    val size: Long? = null,
    val mime: String? = null,
    val referer: String? = null,
    val wifiOnly: Boolean = false,
    /** False: load only what is being played, not the whole film. */
    val whole: Boolean = true,
)

@Serializable
enum class FilmPhase {
    @SerialName("waiting") WAITING,
    @SerialName("saving") SAVING,
    @SerialName("paused") PAUSED,
    @SerialName("done") DONE,
    @SerialName("failed") FAILED,
}

@Serializable
data class FilmState(
    val key: String,
    val version: String,
    val title: String,
    val state: FilmPhase,
    val have: Long,
    val size: Long? = null,
    /** What is here, as pairs of first byte and the byte after the last. */
    val ranges: List<List<Long>>,
    val why: ErrorCode? = null,
)

@Serializable data class FilmList(val films: List<FilmState>, val free: Long)

@Serializable data class FilmUrl(val url: String)

@Serializable data class FilmExport(val key: String, val version: String, val name: String)

@Serializable data class FilmExported(val where: String)

// --- TV

@Serializable
enum class CastPhase {
    @SerialName("off") OFF,
    @SerialName("none") NONE,
    @SerialName("available") AVAILABLE,
    @SerialName("connecting") CONNECTING,
    @SerialName("on") ON,
}

@Serializable
data class CastState(
    val state: CastPhase,
    val tv: String? = null,
    val playing: Boolean? = null,
    val loading: Boolean? = null,
    val at: Double? = null,
    val atWall: Long? = null,
    val rate: Double? = null,
    val ended: Boolean? = null,
    val failed: Boolean? = null,
)

@Serializable
data class CastLoad(
    val url: String,
    val mime: String,
    val title: String,
    val art: String? = null,
    val at: Double,
    val playing: Boolean,
    val rate: Double,
)

@Serializable
enum class CastAction {
    @SerialName("play") PLAY,
    @SerialName("pause") PAUSE,
    @SerialName("seek") SEEK,
    @SerialName("rate") RATE,
}

@Serializable data class CastControl(val `do`: CastAction, val to: Double? = null)

// --- updates of the app itself

@Serializable
enum class UpdatePhase {
    @SerialName("none") NONE,
    @SerialName("found") FOUND,
    @SerialName("loading") LOADING,
    @SerialName("ready") READY,
    @SerialName("needs-permission") NEEDS_PERMISSION,
    @SerialName("failed") FAILED,
}

@Serializable data class UpdateState(val state: UpdatePhase, val version: String? = null, val required: Boolean = false)

// --- the list of everything there is

class Call<A, R>(val name: String, val args: KSerializer<A>, val value: KSerializer<R>)

class Signal<T>(val name: String, val data: KSerializer<T>)

object Calls {
    private val every = ArrayList<Call<*, *>>()
    val all: List<Call<*, *>> get() = every

    private inline fun <reified A, reified R> call(name: String) =
        Call(name, serializer<A>(), serializer<R>()).also { every += it }

    val hello = call<Empty, Hello>("app.hello")

    val immersive = call<Toggle, Empty>("system.immersive")
    val orientation = call<SetOrientation, Empty>("system.orientation")
    val keepOn = call<Toggle, Empty>("system.keepOn")
    val bars = call<SetBars, Empty>("system.bars")
    val language = call<SetLanguage, Empty>("system.language")
    val backAvailable = call<Toggle, Empty>("system.backAvailable")
    val share = call<Share, Empty>("system.share")
    val openSettings = call<OpenSettings, Empty>("system.openSettings")

    val callStart = call<CallStart, AudioState>("call.start")
    val callUpdate = call<CallUpdate, Empty>("call.update")
    val callEnd = call<Empty, Empty>("call.end")
    val audioState = call<Empty, AudioState>("audio.state")

    val mediaSet = call<MediaInfo, Empty>("media.set")
    val mediaState = call<MediaState, Empty>("media.state")
    val mediaClear = call<Empty, Empty>("media.clear")
    val pipConfigure = call<PipConfigure, Empty>("pip.configure")
    val pipEnter = call<Empty, PipEntered>("pip.enter")

    val filmsSave = call<FilmSave, FilmState>("films.save")
    val filmsPause = call<FilmRef, FilmState>("films.pause")
    val filmsResume = call<FilmRef, FilmState>("films.resume")
    val filmsRemove = call<FilmRef, Empty>("films.remove")
    val filmsList = call<Empty, FilmList>("films.list")
    val filmsOpen = call<FilmRef, FilmUrl>("films.open")
    val filmsExport = call<FilmExport, FilmExported>("films.export")

    val castState = call<Empty, CastState>("cast.state")
    val castPick = call<Empty, CastState>("cast.pick")
    val castStop = call<Empty, CastState>("cast.stop")
    val castLoad = call<CastLoad, CastState>("cast.load")
    val castControl = call<CastControl, Empty>("cast.control")

    val playerLook = call<PlayerFilm, PlayerLook>("player.look")
    val playerOpen = call<PlayerOpen, Empty>("player.open")
    val playerPlay = call<Empty, Empty>("player.play")
    val playerPause = call<Empty, Empty>("player.pause")
    val playerSeek = call<PlayerSeek, Empty>("player.seek")
    val playerRate = call<PlayerRate, Empty>("player.rate")
    val playerSound = call<PlayerSound, Empty>("player.sound")
    val playerCaptions = call<PlayerCaptions, Empty>("player.captions")
    val playerPlace = call<PlayerPlace, Empty>("player.place")
    val playerPicture = call<PlayerGlance, PlayerPicture>("player.picture")
    val playerClose = call<Empty, Empty>("player.close")

    val updateCheck = call<Empty, UpdateState>("update.check")
    val updateInstall = call<Empty, UpdateState>("update.install")
}

object Signals {
    private val every = ArrayList<Signal<*>>()
    val all: List<Signal<*>> get() = every

    private inline fun <reified T> signal(name: String) = Signal(name, serializer<T>()).also { every += it }

    val back = signal<Empty>("back")
    val away = signal<Empty>("away")
    val resume = signal<Resumed>("resume")
    val insets = signal<Insets>("insets")
    val open = signal<Open>("open")
    val audio = signal<AudioState>("audio")
    val callButton = signal<CallButton>("call.button")
    val mediaButton = signal<MediaButton>("media.button")
    val pip = signal<PipState>("pip")
    val film = signal<FilmState>("film")
    val cast = signal<CastState>("cast")
    val player = signal<PlayerState>("player")
    val playerWords = signal<PlayerWords>("player.words")
    val update = signal<UpdateState>("update")
}

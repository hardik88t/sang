package app.sang.watch.call

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.audiofx.AcousticEchoCanceler
import android.os.Build.VERSION.SDK_INT
import android.os.Build.VERSION_CODES.S
import android.os.Build.VERSION_CODES.TIRAMISU
import android.os.Handler
import android.os.Looper
import app.sang.core.bridge.AudioState
import app.sang.core.bridge.Mic
import app.sang.core.bridge.SoundOut
import kotlin.math.abs

/** Tells the page where its sound goes, so it can pick a mic and echo removal that keep the film in stereo. */
class Sound(context: Context, private val changed: (AudioState) -> Unit) {
    private val audio = context.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var last: AudioState? = null
    private val echoes by lazy { !AcousticEchoCanceler.isAvailable() }

    private val devices = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(added: Array<AudioDeviceInfo>) = look()
        override fun onAudioDevicesRemoved(removed: Array<AudioDeviceInfo>) = look()
    }

    private val mode: AudioManager.OnModeChangedListener? =
        if (SDK_INT >= S) AudioManager.OnModeChangedListener { look() } else null

    fun start(executor: java.util.concurrent.Executor) {
        audio.registerAudioDeviceCallback(devices, main)
        if (SDK_INT >= S) mode?.let { audio.addOnModeChangedListener(executor, it) }
    }

    fun stop() {
        audio.unregisterAudioDeviceCallback(devices)
        if (SDK_INT >= S) mode?.let(audio::removeOnModeChangedListener)
    }

    private fun look() {
        val now = state()
        if (now != last) {
            last = now
            changed(now)
        }
    }

    /** So many steps louder or softer, with Android's own sign of it. */
    fun turn(by: Int) {
        val way = if (by > 0) AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER
        repeat(abs(by).coerceAtMost(MOST_STEPS)) { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, way, AudioManager.FLAG_SHOW_UI) }
    }

    fun state(): AudioState {
        val out = output()
        return AudioState(
            out = out?.let { kind(it.type) } ?: SoundOut.SPEAKER,
            name = out?.takeIf { kind(it.type) != SoundOut.SPEAKER }?.productName?.toString()?.ifBlank { null },
            mics = audio.getDevices(AudioManager.GET_DEVICES_INPUTS).mapNotNull { mic(it.type) }.distinct(),
            callMode = audio.mode == AudioManager.MODE_IN_COMMUNICATION || audio.mode == AudioManager.MODE_IN_CALL,
            echoes = echoes,
        )
    }

    /** Where a film's sound goes now. Before Android 13 that is worked out as Android itself does it. */
    private fun output(): AudioDeviceInfo? {
        val all = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        if (SDK_INT >= TIRAMISU) {
            val film = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build()
            audio.getAudioDevicesForAttributes(film).firstOrNull()?.let { return it }
        }
        return ORDER.firstNotNullOfOrNull { wanted -> all.firstOrNull { kind(it.type) == wanted } }
    }

    private fun kind(type: Int): SoundOut? = when (type) {
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> SoundOut.BLUETOOTH
        AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLE_SPEAKER, AudioDeviceInfo.TYPE_HEARING_AID -> SoundOut.BLE
        AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> SoundOut.WIRED
        AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE -> SoundOut.USB
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> SoundOut.SPEAKER
        else -> null
    }

    private fun mic(type: Int): Mic? = when (type) {
        AudioDeviceInfo.TYPE_BUILTIN_MIC -> Mic.PHONE
        AudioDeviceInfo.TYPE_WIRED_HEADSET -> Mic.WIRED
        AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE -> Mic.USB
        else -> null // Bluetooth mics are left alone: using one makes the film flat
    }

    private companion object {
        const val MOST_STEPS = 15
        val ORDER = listOf(SoundOut.BLUETOOTH, SoundOut.BLE, SoundOut.USB, SoundOut.WIRED, SoundOut.SPEAKER)
    }
}

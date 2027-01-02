package app.sang.watch

import android.content.Context
import android.hardware.camera2.CameraAccessException
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE
import android.hardware.camera2.CameraCharacteristics.LENS_FACING
import android.hardware.camera2.CameraManager
import android.os.Handler
import android.os.Looper

/** The phone's light. It needs no permission. Android turns it off by itself when the app is closed. */
class Torch(context: Context) {
    private val cameras = context.getSystemService(CameraManager::class.java)
    private val lamp: String? by lazy {
        try {
            val lit = cameras.cameraIdList.filter { cameras.getCameraCharacteristics(it).get(FLASH_INFO_AVAILABLE) == true }
            lit.firstOrNull { cameras.getCameraCharacteristics(it).get(LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK }
                ?: lit.firstOrNull()
        } catch (_: CameraAccessException) {
            null
        }
    }
    val possible get() = lamp != null

    /** Also when the phone's own button for it was pressed, or a camera took it away. */
    private var on = false
    private val watch = object : CameraManager.TorchCallback() {
        override fun onTorchModeChanged(cameraId: String, enabled: Boolean) {
            if (cameraId == lamp) on = enabled
        }

        override fun onTorchModeUnavailable(cameraId: String) {
            if (cameraId == lamp) on = false
        }
    }

    fun start() = cameras.registerTorchCallback(watch, Handler(Looper.getMainLooper()))

    fun stop() = cameras.unregisterTorchCallback(watch)

    /** Many phones refuse while a camera is open. Then it stays as it is, and nobody needs to hear of it. */
    fun turn(): Boolean {
        val id = lamp ?: return false
        try {
            cameras.setTorchMode(id, !on)
            on = !on
        } catch (_: CameraAccessException) {
        } catch (_: IllegalArgumentException) {
        }
        return on
    }
}

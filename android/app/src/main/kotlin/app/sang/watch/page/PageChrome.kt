package app.sang.watch.page

import android.Manifest.permission.CAMERA
import android.Manifest.permission.RECORD_AUDIO
import android.net.Uri
import android.view.View
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView

/** What the page asks of a browser: mic and camera, files, YouTube's own full screen. */
class PageChrome(private val origin: String, private val host: Host) : WebChromeClient() {
    interface Host {
        fun askPermissions(names: List<String>, done: (granted: Set<String>) -> Unit)
        fun pickFiles(params: FileChooserParams, done: (Array<Uri>?) -> Unit)
        fun showOver(view: View?)
    }

    private var leaveFullScreen: CustomViewCallback? = null

    override fun onPermissionRequest(request: PermissionRequest) {
        val wanted = request.resources.mapNotNull { resource -> NEEDS[resource]?.let { resource to it } }
        if (!request.origin.isOurs(origin) || wanted.isEmpty()) return request.deny()
        host.askPermissions(wanted.map { it.second }) { granted ->
            val given = wanted.filter { it.second in granted }.map { it.first }
            if (given.isEmpty()) request.deny() else request.grant(given.toTypedArray())
        }
    }

    override fun onShowFileChooser(view: WebView, done: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
        host.pickFiles(params) { done.onReceiveValue(it) }
        return true
    }

    override fun onShowCustomView(view: View, callback: CustomViewCallback) {
        leaveFullScreen?.onCustomViewHidden()
        leaveFullScreen = callback
        host.showOver(view)
    }

    override fun onHideCustomView() {
        leaveFullScreen = null
        host.showOver(null)
    }

    /** True when there was a full screen to leave. */
    fun leaveFullScreen(): Boolean {
        val callback = leaveFullScreen ?: return false
        callback.onCustomViewHidden()
        onHideCustomView()
        return true
    }

    override fun getDefaultVideoPoster(): android.graphics.Bitmap =
        android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888)

    private companion object {
        val NEEDS = mapOf(
            PermissionRequest.RESOURCE_AUDIO_CAPTURE to RECORD_AUDIO,
            PermissionRequest.RESOURCE_VIDEO_CAPTURE to CAMERA,
        )
    }
}

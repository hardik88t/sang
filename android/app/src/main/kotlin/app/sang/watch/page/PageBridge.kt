package app.sang.watch.page

import android.annotation.SuppressLint
import android.net.Uri
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import app.sang.core.bridge.Dispatcher
import app.sang.core.bridge.Signal
import app.sang.core.bridge.message
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** The wire between our own page and the app. Other sites and frames never see it. */
class PageBridge(private val origin: String, private val scope: CoroutineScope) : WebViewCompat.WebMessageListener {
    val calls = Dispatcher { Log.w(TAG, it) }
    private var page: JavaScriptReplyProxy? = null

    /** True once a page that knows the app has said hello. */
    val connected: Boolean get() = page != null

    @SuppressLint("RequiresFeature") // the oldest WebView we show a page in has it
    fun attach(web: WebView) {
        WebViewCompat.addWebMessageListener(web, "sangNative", setOf(origin), this)
    }

    /** The page is gone: loaded again, or crashed. */
    fun lost() {
        page = null
    }

    fun <T> tell(signal: Signal<T>, data: T): Boolean {
        val to = page ?: return false
        send(to, signal.message(data))
        return true
    }

    override fun onPostMessage(
        view: WebView,
        message: WebMessageCompat,
        sourceOrigin: Uri,
        isMainFrame: Boolean,
        replyProxy: JavaScriptReplyProxy,
    ) {
        if (!isMainFrame || sourceOrigin.toString() != origin) return
        val text = message.data ?: return
        if (page !== replyProxy) page = replyProxy
        scope.launch { calls.answer(text)?.let { send(replyProxy, it) } }
    }

    @SuppressLint("RequiresFeature")
    private fun send(to: JavaScriptReplyProxy, text: String) = to.postMessage(text)

    private companion object {
        const val TAG = "SangBridge"
    }
}

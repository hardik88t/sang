package app.sang.watch.page

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import app.sang.watch.R
import app.sang.watch.words

/** Keeps our own pages inside and everything else out. */
class PageClient(private val origin: String, private val events: Events) : WebViewClient() {
    interface Events {
        fun onNewPage()
        fun onPageShown()
        /** To another screen of the page, or back: its history is another one now. */
        fun onPageMoved()
        fun onPageUnreachable()
        fun onPageCrashed(page: WebView)
    }

    /** WebView also says that a page started and failed when only the service worker asked ahead for it, and shows the one it
        keeps: before that one is there, or long after. So a page is new once it's in the history, and gone once what's shown
        isn't ours. */
    private var begun = false
    private var failed = false

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        if (!request.isForMainFrame || request.url.isOurs(origin)) return false
        openOutside(view, request.url)
        return true
    }

    override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
        begun = true
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (!request.isForMainFrame) return
        begun = false
        failed = true
    }

    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
        if (request.isForMainFrame) failed = true
    }

    override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
        if (begun) {
            begun = false
            events.onNewPage()
        }
        events.onPageMoved()
    }

    override fun onPageCommitVisible(view: WebView, url: String) {
        if (!failed) return events.onPageShown()
        failed = false
        // In place of a page that couldn't be reached there's one of WebView's own, at no address, or one with nothing in it.
        view.evaluateJavascript("origin === '$origin' && !!document.body?.firstChild") {
            if (it == "true") events.onPageShown() else events.onPageUnreachable()
        }
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        events.onPageCrashed(view)
        return true
    }

    private fun openOutside(view: WebView, url: Uri) {
        if (url.scheme !in OUTSIDE) return
        try {
            view.context.startActivity(Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(view.context, view.context.words().getText(R.string.no_app), Toast.LENGTH_SHORT).show()
        }
    }

    private companion object {
        val OUTSIDE = setOf("https", "http", "mailto", "tel")
    }
}

fun Uri.isOurs(origin: String): Boolean = "$scheme://$encodedAuthority" == origin

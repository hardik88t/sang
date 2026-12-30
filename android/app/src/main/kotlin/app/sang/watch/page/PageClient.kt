package app.sang.watch.page

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import app.sang.watch.R
import app.sang.watch.words

/** Keeps our own pages inside and everything else out. */
class PageClient(private val origin: String, private val events: Events) : WebViewClient() {
    interface Events {
        fun onPageStarted()
        fun onPageShown()
        /** To another screen of the page, or back: its history is another one now. */
        fun onPageMoved()
        fun onPageUnreachable()
        fun onPageCrashed(page: WebView)
    }

    private var failed = false

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        if (!request.isForMainFrame || request.url.isOurs(origin)) return false
        openOutside(view, request.url)
        return true
    }

    override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
        failed = false
        events.onPageStarted()
    }

    override fun onPageCommitVisible(view: WebView, url: String) {
        if (!failed) events.onPageShown()
    }

    override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) = events.onPageMoved()

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (!request.isForMainFrame) return
        failed = true
        events.onPageUnreachable()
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

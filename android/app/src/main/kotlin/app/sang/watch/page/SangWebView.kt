package app.sang.watch.page

import android.annotation.SuppressLint
import android.content.Context
import android.view.View
import android.webkit.WebView

/**
 * A page that can go on while nobody sees it. WebView pauses a film as soon as its window is hidden;
 * during a call, or when the film should play on, the page isn't told that it is.
 */
@SuppressLint("ViewConstructor")
class SangWebView(context: Context) : WebView(context) {
    private var windowVisibility = View.VISIBLE

    var playsOn = false
        set(value) {
            if (field == value) return
            field = value
            if (windowVisibility != View.VISIBLE) super.onWindowVisibilityChanged(if (value) View.VISIBLE else windowVisibility)
        }

    override fun onWindowVisibilityChanged(visibility: Int) {
        windowVisibility = visibility
        if (visibility == View.VISIBLE || !playsOn) super.onWindowVisibilityChanged(visibility)
    }
}

package app.sang.watch.page

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.webkit.CookieManager
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

data class WebViewVersion(val major: Int, val name: String, val packageName: String)

fun webViewVersion(context: Context): WebViewVersion {
    val found = WebViewCompat.getCurrentWebViewPackage(context)
    val name = found?.versionName.orEmpty()
    return WebViewVersion(name.substringBefore('.').toIntOrNull() ?: 0, name, found?.packageName ?: "com.google.android.webview")
}

/** A WebView with everything off that Sang's page doesn't use. */
@SuppressLint("SetJavaScriptEnabled")
fun newPage(context: Context, origin: String, version: Int): SangWebView = SangWebView(context).apply {
    setBackgroundColor(Color.TRANSPARENT)
    isVerticalScrollBarEnabled = false
    settings.apply {
        javaScriptEnabled = true
        domStorageEnabled = true
        mediaPlaybackRequiresUserGesture = false
        allowFileAccess = false
        allowContentAccess = false
        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        setSupportMultipleWindows(false)
        setSupportZoom(false)
        setGeolocationEnabled(false)
        // The site knows by this mark, and by the cookie below, that films may come from the phone itself.
        userAgentString = "$userAgentString SangApp/$version"
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(this, false)
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            WebSettingsCompat.setWebAuthenticationSupport(this, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP)
        }
    }
    CookieManager.getInstance().run {
        setAcceptThirdPartyCookies(this@apply, false)
        // A service worker asks without our mark: it has the phone's own name.
        setCookie(origin, "sang-app=$version; Path=/; Max-Age=31536000; SameSite=Lax" + if (origin.startsWith("https")) "; Secure" else "")
    }
    fillIn(this, origin)
    WebView.setWebContentsDebuggingEnabled(context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
}

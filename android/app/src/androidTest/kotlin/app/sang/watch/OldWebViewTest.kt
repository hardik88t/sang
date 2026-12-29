package app.sang.watch

import androidx.test.uiautomator.By
import app.sang.watch.page.webViewVersion
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/** A phone whose WebView can't show Sang says what to do instead of showing a broken page. */
class OldWebViewTest : OnPhone() {
    override fun before() {
        MainActivity.oldestWebView = 111
        assumeTrue(webViewVersion(context).major < 111)
    }

    override fun page() = until("the app says what to do") { device.hasObject(By.text(context.getString(R.string.old_webview_title))) }

    @Test fun offersTheUpdate() {
        picture("old-webview")
        assertTrue(device.hasObject(By.text(context.getString(R.string.update))))
    }
}

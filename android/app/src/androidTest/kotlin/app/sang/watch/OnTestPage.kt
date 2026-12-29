package app.sang.watch

/** With a small page made for these tests, which speaks to the app by hand. */
abstract class OnTestPage : OnPhone() {
    protected lateinit var site: TestSite

    override fun before() {
        MainActivity.oldestWebView = 0 // the emulated Android 11 has one from 2020, and phones have newer ones
        site = TestSite(instrumentation.context.assets)
    }

    override fun after() = site.close()

    override fun page() {
        until("the page is there") { js("typeof call") == "function" }
        ask("call('app.hello')")
    }
}

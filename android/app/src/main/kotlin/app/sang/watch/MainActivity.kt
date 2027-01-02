package app.sang.watch

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebChromeClient.FileChooserParams
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.annotation.VisibleForTesting
import androidx.core.net.toUri
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.withStarted
import app.sang.core.bridge.CallButton
import app.sang.core.bridge.Empty
import app.sang.core.bridge.Open
import app.sang.core.bridge.PipState
import app.sang.core.bridge.PlayerPlace
import app.sang.core.bridge.Resumed
import app.sang.core.bridge.Signals
import app.sang.watch.call.KeepAliveService
import app.sang.watch.call.Sound
import app.sang.watch.cast.Tv
import app.sang.watch.media.MediaControls
import app.sang.watch.media.PipWindow
import app.sang.watch.page.Notice
import app.sang.watch.page.PageBridge
import app.sang.watch.page.PageChrome
import app.sang.watch.page.PageClient
import app.sang.watch.page.SangWebView
import app.sang.watch.page.Screen
import app.sang.watch.page.isOurs
import app.sang.watch.page.newPage
import app.sang.watch.page.webViewVersion
import app.sang.watch.player.FilmPlayer
import app.sang.watch.player.Under
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch

/** One window with one page in it. Everything a page can't do for itself is wired up here. */
class MainActivity : ComponentActivity(), PageClient.Events, PageChrome.Host {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val app get() = application as SangApp
    private val origin = BuildConfig.ORIGIN

    private lateinit var root: FrameLayout
    lateinit var web: SangWebView private set
    private lateinit var chrome: PageChrome
    private lateinit var handlers: Handlers
    lateinit var screen: Screen private set
    lateinit var pip: PipWindow private set
    lateinit var media: MediaControls private set
    lateinit var sound: Sound private set
    lateinit var tv: Tv private set
    lateinit var torch: Torch private set
    lateinit var bridge: PageBridge private set
    lateinit var under: Under private set
    lateinit var player: FilmPlayer private set

    private var notice: View? = null
    private var nextTry: Job? = null
    private var over: View? = null
    private var shown = false
    private var leftAt = 0L
    private var crashedAt = 0L
    private var pageHasBack = false
    private var permissionsDone: ((Set<String>) -> Unit)? = null
    private val waiting = ArrayDeque<() -> Unit>()
    private var filesDone: ((Array<Uri>?) -> Unit)? = null

    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() = goBack()
    }

    private val permissions = registerForActivityResult(RequestMultiplePermissions()) { answers ->
        val done = permissionsDone
        permissionsDone = null
        done?.invoke(answers.filterValues { it }.keys)
        while (permissionsDone == null) waiting.removeFirstOrNull()?.invoke() ?: break
    }

    private val files = registerForActivityResult(StartActivityForResult()) { result ->
        val done = filesDone
        filesDone = null
        done?.invoke(FileChooserParams.parseResult(result.resultCode, result.data))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(0), SystemBarStyle.dark(0))
        root = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.night)) }
        setContentView(root)
        splash.setKeepOnScreenCondition { !shown }

        val version = webViewVersion(this)
        if (version.major < oldestWebView) {
            shown = true
            show(Notice(this, R.string.old_webview_title, R.string.old_webview_text, R.string.update) { openStore(version.packageName) })
            return
        }
        screen = Screen(this, root, pageMovesForKeyboard = version.major >= KEYBOARD_WEBVIEW)
        media = MediaControls(this, scope)
        sound = Sound(this) { bridge.tell(Signals.audio, it) }
        tv = Tv(this) { bridge.tell(Signals.cast, it) }
        torch = Torch(this)
        bridge = PageBridge(origin, scope)
        under = Under(this, root)
        player = FilmPlayer(this, under, scope, tell = { bridge.tell(Signals.player, it) }, words = { bridge.tell(Signals.playerWords, it) })
        handlers = Handlers(this, app)
        handlers.register(bridge.calls)
        makePage()
        pip = PipWindow(this, web)
        onBackPressedDispatcher.addCallback(this, back)
        sound.start(mainExecutor)
        tv.start()
        torch.start()
        listen()
        load(origin + (pathFrom(intent) ?: "/"))
    }

    private fun makePage() {
        chrome = PageChrome(origin, this)
        web = newPage(this, origin, version = BuildConfig.VERSION_CODE)
        web.webViewClient = PageClient(origin, this)
        web.webChromeClient = chrome
        bridge.attach(web)
        // Over the app's own picture, under everything else.
        root.addView(web, 1, FrameLayout.LayoutParams(-1, -1))
    }

    private fun listen() {
        screen.onInsets = { bridge.tell(Signals.insets, it) }
        scope.launch {
            Session.presses.collect { press ->
                when (press) {
                    is Session.Press.Call -> bridge.tell(Signals.callButton, CallButton(press.action))
                    is Session.Press.Media -> bridge.tell(Signals.mediaButton, press.button)
                }
            }
        }
        scope.launch {
            combine(Session.call, Session.media, Session.play) { _, _, _ -> }.collect {
                web.playsOn = Session.playsOn
                if (Session.call.value != null || Session.media.value?.background == true && Session.playing) KeepAliveService.start(this@MainActivity)
                pip.refresh()
                refreshBack()
            }
        }
        scope.launch { app.films.changes.collect { bridge.tell(Signals.film, it) } }
        scope.launch { app.updater.state.collect { bridge.tell(Signals.update, it) } }
    }

    // --- going in and out

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val path = pathFrom(intent) ?: return
        // A page that's running changes its place by itself, so a call or a film isn't cut.
        if (::bridge.isInitialized && !bridge.tell(Signals.open, Open(path))) load(origin + path)
    }

    /** Only paths on our own site; whatever else an intent holds is ignored. */
    private fun pathFrom(intent: Intent?): String? = when (intent?.action) {
        Intent.ACTION_VIEW -> intent.data?.takeIf { it.isOurs(origin) }?.let { url ->
            // An invite's secret word is after the "#", where no server and no log sees it.
            url.encodedPath.orEmpty().ifEmpty { "/" } + (url.encodedQuery?.let { "?$it" } ?: "") + (url.encodedFragment?.let { "#$it" } ?: "")
        }
        Intent.ACTION_SEND -> Uri.Builder().path("/share")
            .appendQueryParameter("title", intent.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty().take(500))
            .appendQueryParameter("text", intent.getStringExtra(Intent.EXTRA_TEXT).orEmpty().take(4000))
            .build().toString()
        else -> null
    }

    override fun onStart() {
        super.onStart()
        if (leftAt == 0L || !::bridge.isInitialized) return
        bridge.tell(Signals.resume, Resumed(SystemClock.elapsedRealtime() - leftAt))
        leftAt = 0
        scope.launch { app.updater.check() }
    }

    override fun onStop() {
        super.onStop()
        leftAt = SystemClock.elapsedRealtime()
        if (::bridge.isInitialized) bridge.tell(Signals.away, Empty)
        // By itself WebView writes them down every half minute: who has just signed in would be signed out again when the
        // phone closes the app before that.
        CookieManager.getInstance().flush()
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (::pip.isInitialized) pip.onLeaving()
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        bridge.tell(Signals.pip, PipState(isInPictureInPictureMode, newConfig.screenWidthDp, newConfig.screenHeightDp))
    }

    override fun onDestroy() {
        if (::bridge.isInitialized) {
            sound.stop()
            tv.stop()
            torch.stop()
            player.close()
            media.clear()
            Session.clear()
            KeepAliveService.stop(this)
            root.removeView(web)
            web.destroy()
        }
        scope.cancel()
        super.onDestroy()
    }

    // --- back

    fun pageHasBack(on: Boolean) {
        pageHasBack = on
        refreshBack()
    }

    fun pageMayLeave() = refreshBack()

    /** Android wants to know beforehand whether back does something here, for its own movement. */
    private fun refreshBack() {
        back.isEnabled = pageHasBack || over != null || pip.ready || web.canGoBack()
    }

    private fun goBack() {
        when {
            chrome.leaveFullScreen() -> Unit
            pageHasBack -> bridge.tell(Signals.back, Empty)
            // The page's own steps: from one screen to another, and one for each sheet that is open.
            web.canGoBack() -> web.goBack()
            pip.ready && pip.enter() -> Unit
            else -> moveTaskToBack(true)
        }
    }

    // --- the page

    override fun onNewPage() {
        nextTry?.cancel()
        bridge.lost()
        letGoOfFilm()
        pageHasBack = false
        screen.immersive(false)
        refreshBack()
    }

    /** The page that asked for it is gone. */
    private fun letGoOfFilm() {
        player.close()
        under.place(PlayerPlace())
    }

    override fun onPageShown() {
        shown = true
        hideNotice()
        refreshBack()
    }

    override fun onPageMoved() = refreshBack()

    override fun onPageUnreachable() {
        onNewPage() // and it's none of ours
        shown = true
        show(Notice(this, R.string.offline_title, R.string.offline_text, R.string.try_again) { load() })
        // Counted from the end of one try to the start of the next, so a slow one isn't cut off.
        nextTry = lifecycleScope.launch {
            delay(TRY_AGAIN)
            lifecycle.withStarted { web.reload() }
        }
    }

    /** Without an address: the same page once more. */
    private fun load(address: String? = null) {
        nextTry?.cancel()
        if (address == null) web.reload() else web.loadUrl(address)
    }

    override fun onPageCrashed(page: WebView) {
        // Older phones say it twice.
        if (page.parent == null) return
        val address = web.url?.takeIf { it.toUri().isOurs(origin) } ?: origin
        val again = SystemClock.elapsedRealtime() - crashedAt < CRASH_PAUSE
        crashedAt = SystemClock.elapsedRealtime()
        bridge.lost()
        media.clear()
        Session.clear()
        letGoOfFilm()
        root.removeView(web)
        // Not inside the old page's own call: it's destroyed there.
        root.post { newPageAfterCrash(address, ask = again) }
    }

    /** `ask`: it crashed twice in a short time, so only when the person wants to. */
    private fun newPageAfterCrash(address: String, ask: Boolean) {
        if (isDestroyed) return
        web.destroy()
        makePage()
        pip = PipWindow(this, web)
        if (!ask) return load(address)
        show(
            Notice(this, R.string.crashed_title, R.string.crashed_text, R.string.try_again) {
                hideNotice()
                load(address)
            },
        )
    }

    private fun show(next: View) {
        hideNotice()
        notice = next
        root.addView(next)
    }

    private fun hideNotice() {
        notice?.let(root::removeView)
        notice = null
    }

    override fun showOver(view: View?) {
        over?.let(root::removeView)
        over = view
        view?.let { root.addView(it, FrameLayout.LayoutParams(-1, -1)) }
        web.visibility = if (view == null) View.VISIBLE else View.INVISIBLE
        screen.immersive(view != null)
        refreshBack()
    }

    // --- questions to the person

    override fun askPermissions(names: List<String>, done: (Set<String>) -> Unit) {
        // A second question while one is on the screen would cancel it: mic and camera are often asked for at once.
        if (permissionsDone != null) {
            waiting += { askPermissions(names, done) }
            return
        }
        val given = names.filter { checkSelfPermission(it) == PERMISSION_GRANTED }.toSet()
        val missing = names - given
        if (missing.isEmpty()) return done(given)
        permissionsDone = { done(given + it) }
        permissions.launch(missing.toTypedArray())
    }

    override fun pickFiles(params: FileChooserParams, done: (Array<Uri>?) -> Unit) {
        filesDone?.invoke(null)
        filesDone = done
        try {
            files.launch(params.createIntent())
        } catch (_: ActivityNotFoundException) {
            filesDone = null
            done(null)
        }
    }

    private fun openStore(packageName: String) {
        val store = Intent(Intent.ACTION_VIEW, "https://play.google.com/store/apps/details?id=$packageName".toUri())
        try {
            startActivity(store)
        } catch (_: ActivityNotFoundException) {
            finish()
        }
    }

    companion object {
        /** The first WebView that draws the page's styles right. Tests with a simpler page go lower. */
        @VisibleForTesting var oldestWebView = 111

        /** From here on WebView makes room for the keyboard by itself. */
        private const val KEYBOARD_WEBVIEW = 139
        private const val CRASH_PAUSE = 60_000L
        private const val TRY_AGAIN = 5_000L
    }
}

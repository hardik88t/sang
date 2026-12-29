package app.sang.watch.player

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.core.graphics.createBitmap
import androidx.core.graphics.toColorInt
import androidx.media3.common.text.Cue
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.SubtitleView
import app.sang.core.bridge.Box
import app.sang.core.bridge.BridgeFailure
import app.sang.core.bridge.ErrorCode
import app.sang.core.bridge.PlayerPlace
import java.io.ByteArrayOutputStream
import kotlin.coroutines.resume
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Where the app's own picture lies: behind the page, which is clear then. Black around a picture of another shape. */
@OptIn(UnstableApi::class)
class Under(context: Context, root: FrameLayout) {
    private val density = context.resources.displayMetrics.density
    /** The colour of the page around the film. */
    private val sheet = FrameLayout(context)
    private val stage = FrameLayout(context)
    private val words = SubtitleView(context)
    val picture = SurfaceView(context)
    private val copying = Mutex()
    private var copied: Bitmap? = null

    init {
        stage.setBackgroundColor(Color.BLACK)
        sheet.visibility = View.GONE
        sheet.addView(stage)
        stage.addView(picture)
        stage.addView(words)
        root.addView(sheet, 0)
    }

    fun place(where: PlayerPlace) {
        val box = where.stage
        if (box == null) {
            sheet.visibility = View.GONE
            return
        }
        sheet.setBackgroundColor(where.behind?.let(::colourOf) ?: Color.BLACK)
        stage.put(box, Box(0.0, 0.0, 0.0, 0.0))
        val inside = where.picture ?: box
        picture.put(inside, box)
        words.put(inside, box)
        sheet.visibility = View.VISIBLE
    }

    /** Pictures of words, as they are in the file: they say themselves where they go. */
    fun draw(cues: List<Cue>) = words.setCues(cues)

    /** What is on now, as a JPEG in base64. Null when there is nothing to copy just then. */
    suspend fun copy(w: Int, h: Int): String? = copying.withLock {
        val into = copied?.takeIf { it.width == w && it.height == h } ?: createBitmap(w, h).also { copied = it }
        if (!picture.holder.surface.isValid) return null
        val done = suspendCancellableCoroutine { waiting ->
            PixelCopy.request(picture, into, { waiting.resume(it) }, Handler(Looper.getMainLooper()))
        }
        if (done != PixelCopy.SUCCESS) return null
        withContext(Dispatchers.Default) {
            val bytes = ByteArrayOutputStream()
            into.compress(Bitmap.CompressFormat.JPEG, 80, bytes)
            Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
        }
    }

    private fun colourOf(name: String) = try {
        name.toColorInt()
    } catch (_: IllegalArgumentException) {
        throw BridgeFailure(ErrorCode.BAD_REQUEST, "behind")
    }

    /** Edges are rounded, not sizes: two boxes that touch in the page touch here. */
    private fun View.put(box: Box, from: Box) {
        val (left, top) = px(box.x - from.x) to px(box.y - from.y)
        val (right, bottom) = px(box.x - from.x + box.w) to px(box.y - from.y + box.h)
        val now = layoutParams as FrameLayout.LayoutParams
        if (now.leftMargin == left && now.topMargin == top && now.width == right - left && now.height == bottom - top) return
        layoutParams = FrameLayout.LayoutParams(right - left, bottom - top).apply {
            leftMargin = left
            topMargin = top
        }
    }

    private fun px(css: Double) = (css * density).roundToInt()
}

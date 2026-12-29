package app.sang.watch.player

import android.content.Context
import android.graphics.Color
import android.view.SurfaceView
import android.view.View
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.media3.common.text.Cue
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.SubtitleView
import app.sang.core.bridge.Box
import app.sang.core.bridge.PlayerPlace
import kotlin.math.roundToInt

/** Where the app's own picture lies: behind the page, which is clear there. Black around a picture of another shape. */
@OptIn(UnstableApi::class)
class Under(context: Context, root: FrameLayout) {
    private val density = context.resources.displayMetrics.density
    private val stage = FrameLayout(context)
    private val words = SubtitleView(context)
    val picture = SurfaceView(context)

    init {
        stage.setBackgroundColor(Color.BLACK)
        stage.visibility = View.GONE
        stage.addView(picture)
        stage.addView(words)
        root.addView(stage, 0)
    }

    fun place(where: PlayerPlace) {
        val box = where.stage
        if (box == null) {
            stage.visibility = View.GONE
            return
        }
        stage.put(box, Box(0.0, 0.0, 0.0, 0.0))
        val inside = where.picture ?: box
        picture.put(inside, box)
        words.put(inside, box)
        stage.visibility = View.VISIBLE
    }

    /** Pictures of words, as they are in the file: they say themselves where they go. */
    fun draw(cues: List<Cue>) = words.setCues(cues)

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

package app.sang.watch.page

import android.annotation.SuppressLint
import android.content.Context
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import app.sang.watch.R
import app.sang.watch.words

/** The only page the app draws itself: when Sang's can't be shown. */
@SuppressLint("ViewConstructor") // never made from a layout file
class Notice(context: Context, title: Int, text: Int, button: Int, act: () -> Unit) : LinearLayout(context) {
    private val words = context.words()

    init {
        orientation = VERTICAL
        gravity = Gravity.CENTER
        isClickable = true
        setBackgroundColor(context.getColor(R.color.night))
        val side = dp(32)
        setPadding(side, side, side, side)
        layoutParams = LayoutParams(MATCH_PARENT, MATCH_PARENT)
        addView(line(title, 22f, R.color.paper))
        addView(line(text, 16f, R.color.quiet), LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { setMargins(0, dp(12), 0, dp(24)) })
        addView(
            Button(context).apply {
                this.text = words.getText(button)
                isAllCaps = false
                setOnClickListener { act() }
            },
            LayoutParams(WRAP_CONTENT, WRAP_CONTENT),
        )
    }

    private fun line(text: Int, size: Float, colour: Int) = TextView(context).apply {
        this.text = words.getText(text)
        textSize = size
        gravity = Gravity.CENTER
        setTextColor(context.getColor(colour))
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
}

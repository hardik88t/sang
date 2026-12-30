package app.sang.watch

import android.content.Context
import android.content.res.Configuration
import android.content.res.Resources
import androidx.core.content.edit
import java.util.Locale

/**
 * The language of the page is the app's too, and Sang's settings can pick another than the phone's. It's kept, because a
 * film goes on being saved, and says so, when there is no page.
 */
object Words {
    private const val LANGUAGE = "language"

    private fun kept(context: Context) = context.getSharedPreferences("words", Context.MODE_PRIVATE)

    /** Null until a page has said it: then the app speaks as the phone does. */
    fun language(context: Context): String? = kept(context).getString(LANGUAGE, null)

    fun speak(context: Context, language: String) = kept(context).edit { putString(LANGUAGE, language) }
}

/** Every text the app shows comes from here, never from `getString` of a screen or a service. */
fun Context.words(): Resources {
    val language = Words.language(this) ?: return resources
    val spoken = Configuration(resources.configuration).apply { setLocale(Locale.forLanguageTag(language)) }
    return createConfigurationContext(spoken).resources
}

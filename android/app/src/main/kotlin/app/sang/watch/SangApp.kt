package app.sang.watch

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import app.sang.watch.films.PhoneFilms
import app.sang.watch.update.Updater
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** What lives as long as the process: saved films and updates go on without the screen. */
class SangApp : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val films by lazy { PhoneFilms(this, scope) }
    val updater by lazy { Updater(this, scope) }

    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java).createNotificationChannels(
            listOf(
                channel(CHANNEL_WATCHING, R.string.channel_watching),
                channel(CHANNEL_FILMS, R.string.channel_films),
            ),
        )
    }

    private fun channel(id: String, name: Int) =
        NotificationChannel(id, getString(name), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) }

    companion object {
        const val CHANNEL_WATCHING = "watching"
        const val CHANNEL_FILMS = "films"
    }
}

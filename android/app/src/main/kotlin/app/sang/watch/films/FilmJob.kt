package app.sang.watch.films

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build.VERSION.SDK_INT
import android.os.Build.VERSION_CODES.UPSIDE_DOWN_CAKE
import app.sang.watch.MainActivity
import app.sang.watch.R
import app.sang.watch.SangApp
import app.sang.watch.words
import app.sang.core.bridge.FilmPhase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlin.time.Duration.Companion.seconds

/**
 * Keeps the app alive while films are being saved. The saving itself is [PhoneFilms]; this is only
 * Android's leave to go on. From Android 14 that is a job the person asked for, with no time limit;
 * before, a plain job which Android stops after some minutes and starts again, and nothing is lost.
 */
class FilmJob : JobService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var watch: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        val films = (application as SangApp).films
        tell(params, 0, null)
        watch = scope.launch {
            val progress = launch {
                while (true) {
                    val saving = films.list().films.filter { it.state == FilmPhase.SAVING || it.state == FilmPhase.WAITING }
                    val size = saving.sumOf { it.size ?: 0 }
                    tell(params, saving.size, if (size > 0) (saving.sumOf { it.have } * 100 / size).toInt() else null)
                    delay(2.seconds)
                }
            }
            films.active.first { it == 0 }
            progress.cancel()
            getSystemService(NotificationManager::class.java).cancel(ID)
            jobFinished(params, false)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        watch?.cancel()
        return true // again, when there is network
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    private fun tell(params: JobParameters, count: Int, percent: Int?) {
        val films = maxOf(1, count)
        val words = words()
        val notification = Notification.Builder(this, SangApp.CHANNEL_FILMS)
            .setSmallIcon(R.drawable.ic_sang)
            .setContentTitle(words.getQuantityString(R.plurals.saving_films, films, films))
            .setContentText(percent?.let { words.getString(R.string.percent, it) })
            .setProgress(100, percent ?: 0, percent == null)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setContentIntent(
                PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE),
            )
            .build()
        if (SDK_INT >= UPSIDE_DOWN_CAKE) {
            setNotification(params, ID, notification, JOB_END_NOTIFICATION_POLICY_REMOVE)
        } else {
            getSystemService(NotificationManager::class.java).notify(ID, notification)
        }
    }

    companion object {
        private const val ID = 2

        fun schedule(context: Context) {
            val jobs = context.getSystemService(JobScheduler::class.java)
            if (jobs.getPendingJob(ID) != null) return
            val job = JobInfo.Builder(ID, ComponentName(context, FilmJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setBackoffCriteria(10_000, JobInfo.BACKOFF_POLICY_LINEAR)
            // Asked for by the person, so only while they look at the app; otherwise Android refuses it.
            if (SDK_INT >= UPSIDE_DOWN_CAKE && jobs.schedule(job.setUserInitiated(true).build()) == JobScheduler.RESULT_SUCCESS) return
            if (SDK_INT >= UPSIDE_DOWN_CAKE) job.setUserInitiated(false)
            jobs.schedule(job.build())
        }
    }
}

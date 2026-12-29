package app.sang.watch

import android.media.session.MediaSession
import app.sang.core.bridge.CallAction
import app.sang.core.bridge.CallStart
import app.sang.core.bridge.MediaButton
import app.sang.core.bridge.MediaInfo
import app.sang.core.bridge.MediaState
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow

/** What the page says is going on now. The screen, the notification and the small window read it. */
object Session {
    val call = MutableStateFlow<CallStart?>(null)
    val media = MutableStateFlow<MediaInfo?>(null)
    val play = MutableStateFlow<MediaState?>(null)
    val token = MutableStateFlow<MediaSession.Token?>(null)

    /** Buttons pressed outside the page: notification, lock screen, headphones, small window. */
    val presses = MutableSharedFlow<Press>(extraBufferCapacity = 16, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    val playing: Boolean get() = play.value?.playing == true

    /** Must the page go on when nobody sees it? */
    val playsOn: Boolean get() = call.value != null || media.value?.background == true

    fun clear() {
        call.value = null
        media.value = null
        play.value = null
    }

    sealed interface Press {
        data class Call(val action: CallAction) : Press
        data class Media(val button: MediaButton) : Press
    }
}

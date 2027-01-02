package app.sang.core.bridge

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// Films on the phone.

/** A film is its key and its version. The address may change as often as it likes. */
@Serializable data class FilmRef(val key: String, val version: String)

@Serializable
data class FilmSave(
    val key: String,
    val version: String,
    val title: String,
    val url: String,
    val size: Long? = null,
    val mime: String? = null,
    val referer: String? = null,
    val wifiOnly: Boolean = false,
    /** False: load only what is being played, not the whole film. */
    val whole: Boolean = true,
)

@Serializable
enum class FilmPhase {
    @SerialName("waiting") WAITING,
    @SerialName("saving") SAVING,
    @SerialName("paused") PAUSED,
    @SerialName("done") DONE,
    @SerialName("failed") FAILED,
}

@Serializable
data class FilmState(
    val key: String,
    val version: String,
    val title: String,
    val state: FilmPhase,
    val have: Long,
    val size: Long? = null,
    /** What is here, as pairs of first byte and the byte after the last. */
    val ranges: List<List<Long>>,
    val why: ErrorCode? = null,
)

@Serializable data class FilmList(val films: List<FilmState>, val free: Long)

@Serializable data class FilmUrl(val url: String)

@Serializable data class FilmExport(val key: String, val version: String, val name: String)

@Serializable data class FilmExported(val where: String)

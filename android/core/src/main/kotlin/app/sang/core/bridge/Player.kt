package app.sang.core.bridge

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// The app's own player: its picture lies under the page, which is clear there.

/** A film to look into. Only http and https; `referer` for a site that asks who shows it. */
@Serializable data class PlayerFilm(val url: String, val mime: String? = null, val referer: String? = null)

/** It loads and stands still at `at`. What the player says carries the same `turn`. */
@Serializable
data class PlayerOpen(
    val turn: Int,
    val url: String,
    val mime: String? = null,
    val referer: String? = null,
    val at: Double,
    val rate: Double,
) {
    val film get() = PlayerFilm(url, mime, referer)
}

@Serializable
data class PlayerLook(
    val length: Double? = null,
    val picture: PictureTrack? = null,
    val sounds: List<SoundTrack>,
    /** Words come to the page; pictures of words are drawn by the app. */
    val captions: List<CaptionTrack>,
)

/** `plays`: this phone can. `codec` is Android's name for it: video/hevc. */
@Serializable data class PictureTrack(val codec: String, val w: Int, val h: Int, val hdr: Boolean, val plays: Boolean)

/** `n` counts from 1 among its kind. `usual`: what the file itself would play. */
@Serializable
data class SoundTrack(
    val n: Int,
    val codec: String,
    val language: String? = null,
    val title: String? = null,
    val channels: Int,
    val plays: Boolean,
    val usual: Boolean,
)

@Serializable
enum class CaptionKind {
    @SerialName("words") WORDS,
    @SerialName("pictures") PICTURES,
}

@Serializable
data class CaptionTrack(
    val n: Int,
    val codec: String,
    val language: String? = null,
    val title: String? = null,
    val kind: CaptionKind,
    val plays: Boolean,
    val usual: Boolean,
    val forced: Boolean,
)

@Serializable data class PlayerSeek(val to: Double)

@Serializable data class PlayerRate(val rate: Double)

/** Without a `track`, the film's usual one. */
@Serializable data class PlayerSound(val volume: Double, val muted: Boolean, val track: Int? = null)

/** Without a `track`, none. `delay` in seconds, for those the app draws. */
@Serializable data class PlayerCaptions(val track: Int? = null, val delay: Double)

@Serializable data class Box(val x: Double, val y: Double, val w: Double, val h: Double)

/**
 * In CSS pixels: the black place in the page, and the picture in it, which may be bigger. Nothing: out of sight.
 * `behind`: the colour of the page around it, #rrggbb, or black. The whole page is clear, so that nothing gapes while they move.
 */
@Serializable data class PlayerPlace(val stage: Box? = null, val picture: Box? = null, val behind: String? = null)

/** The picture after the `after`th, so many pixels big: for a place that can't be clear, since other things move behind it. */
@Serializable data class PlayerGlance(val w: Int, val h: Int, val after: Int? = null)

/** A JPEG, in base64. */
@Serializable data class PlayerPicture(val n: Int, val jpeg: String)

@Serializable
enum class PlayerPhase {
    @SerialName("loading") LOADING,
    @SerialName("ready") READY,
    @SerialName("ended") ENDED,
    @SerialName("failed") FAILED,
}

@Serializable
data class PlayerState(
    val turn: Int,
    val state: PlayerPhase,
    /** The picture moves. */
    val playing: Boolean,
    /** Until the picture of the new place is on the screen. */
    val seeking: Boolean,
    /** The second on the screen, when the phone's clock said `atWall`. */
    val at: Double,
    val atWall: Long,
    val rate: Double,
    val length: Double? = null,
    val loaded: List<List<Double>>,
    val w: Int,
    val h: Int,
    val why: ErrorCode? = null,
)

/** Words of the track that's on, as they're read from the file: ahead of their time. No `to`: until the next. */
@Serializable
data class PlayerWords(val turn: Int, val track: Int, val from: Double, val to: Double? = null, val text: String)

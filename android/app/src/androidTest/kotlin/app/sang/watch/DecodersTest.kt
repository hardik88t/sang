package app.sang.watch

import android.media.MediaExtractor
import android.media.MediaFormat
import androidx.media3.common.util.MediaFormatUtil
import androidx.media3.common.util.UnstableApi
import androidx.test.platform.app.InstrumentationRegistry.getInstrumentation
import app.sang.watch.player.Ffmpeg
import java.io.File
import java.nio.ByteBuffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The app's own decoders, without a player around them. */
@UnstableApi
class DecodersTest {
    /** One that is left out takes others with it, up to the next key picture. A player only sees that they're missing. */
    @Test fun givesEveryPictureInItsOrder() {
        for (film in listOf("hevc-10.dts.mkv", "hevc.eac3.mkv", "h264-10.eac3.mkv")) {
            val (went, came) = moments(film)
            assertEquals(film, went.sorted().take(came.size), came)
            // The last ones wait inside for what comes after them.
            assertTrue("$film: ${came.size} of ${went.size}", came.size > went.size - 12)
        }
    }

    /** When each picture is to be shown: as they went in, and as they came out. */
    private fun moments(film: String): Pair<List<Long>, List<Long>> {
        val file = File(getInstrumentation().targetContext.cacheDir, film)
        getInstrumentation().context.assets.open("films/$film").use { from -> file.outputStream().use(from::copyTo) }
        val source = MediaExtractor().apply { setDataSource(file.path) }
        try {
            val track = (0..<source.trackCount).first { source.getTrackFormat(it).getString(MediaFormat.KEY_MIME).orEmpty().startsWith("video/") }
            source.selectTrack(track)
            return decoded(source, source.getTrackFormat(track))
        } finally {
            source.release()
            file.delete()
        }
    }

    private fun decoded(source: MediaExtractor, track: MediaFormat): Pair<List<Long>, List<Long>> {
        val format = MediaFormatUtil.createFormatFromMediaFormat(track)
        val at = Ffmpeg.open(checkNotNull(Ffmpeg.nameOf(format)), format.initializationData.reduce(ByteArray::plus), 0, 0, threads = 4)
        val piece = ByteBuffer.allocateDirect(1 shl 20)
        val about = LongArray(3)
        val went = ArrayList<Long>()
        val came = ArrayList<Long>()
        try {
            while (true) {
                val size = source.readSampleData(piece, 0)
                if (size < 0) return went to came
                went += source.sampleTime
                val got = Ffmpeg.decodePicture(at, piece, size, source.sampleTime, 0, about)
                assertTrue("$got", got >= 0)
                if (got == 1) came += about[0]
                source.advance()
            }
        } finally {
            Ffmpeg.close(at)
        }
    }
}

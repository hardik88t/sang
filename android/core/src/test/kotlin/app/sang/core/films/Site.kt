package app.sang.core.films

import java.io.Closeable
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import kotlin.random.Random

/** A stand-in for the site a film comes from, which can be made to misbehave. */
class Site(var film: ByteArray, var etag: String = "\"one\"") : Closeable {
    /** What to do with the next requests, one each; then all goes well. */
    enum class Trouble { CUT, SILENT, BUSY, EXPIRED, GONE, EMPTY }

    val troubles = CopyOnWriteArrayList<Trouble>()
    val asked = CopyOnWriteArrayList<LongRange>()
    @Volatile var ranges = true
    @Volatile var slow = 0L
    private val door = ServerSocket(0, 50, InetAddress.getByName("localhost"))
    val url = "http://localhost:${door.localPort}/film"

    init {
        thread(isDaemon = true) {
            while (!door.isClosed) {
                val client = runCatching { door.accept() }.getOrNull() ?: break
                thread(isDaemon = true) { client.use { runCatching { answer(it) } } }
            }
        }
    }

    private fun lines(input: InputStream): List<String> {
        val text = StringBuilder()
        while (!text.endsWith("\r\n\r\n")) text.append(input.read().also { check(it >= 0) }.toChar())
        return text.lines()
    }

    private fun answer(client: Socket) {
        val lines = lines(client.getInputStream())
        val range = lines.firstOrNull { it.startsWith("Range:", true) }?.substringAfter(':')
        val ifRange = lines.firstOrNull { it.startsWith("If-Range:", true) }?.substringAfter(':')?.trim()
        val now = film
        val part = (Asked.parse(range, now.size.toLong()) as? Asked.Part)?.range.takeIf { ranges && (ifRange == null || ifRange == etag) }
        val send = part ?: (0L until now.size)
        asked += send
        val out = client.getOutputStream()
        val trouble = troubles.removeFirstOrNull()
        val refusal = when (trouble) {
            Trouble.BUSY -> "503 Busy"
            Trouble.EXPIRED -> "403 Expired"
            Trouble.GONE -> "404 Gone"
            else -> null
        }
        if (refusal != null) {
            out.write("HTTP/1.1 $refusal\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
            return
        }
        val status = if (part != null) "206 Partial\r\nContent-Range: bytes ${send.first}-${send.last}/${now.size}" else "200 OK"
        out.write("HTTP/1.1 $status\r\nETag: $etag\r\nContent-Length: ${send.last - send.first + 1}\r\nConnection: close\r\n\r\n".toByteArray())
        out.flush()
        if (trouble == Trouble.EMPTY) return
        var at = send.first
        val stopAt = if (trouble == null) send.last + 1 else send.first + (send.last - send.first + 1) / 3
        while (at < stopAt) {
            val count = minOf(16 * 1024L, stopAt - at).toInt()
            out.write(now, at.toInt(), count)
            out.flush()
            at += count
            if (slow > 0) Thread.sleep(slow)
        }
        if (trouble == Trouble.SILENT) Thread.sleep(3_000)
    }

    override fun close() = door.close()

    companion object {
        fun film(size: Int, seed: Int = 1) = Random(seed).nextBytes(size)
    }
}

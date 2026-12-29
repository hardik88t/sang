package app.sang.core.films

import java.io.BufferedInputStream
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** A film the server may give out. `want` says which byte the player waits for. */
interface Servable {
    val file: FilmFile
    fun want(at: Long)
    fun rest()
}

/**
 * Gives saved films to the page, on this phone only. WebView can't take files over 2 GB from the app
 * in another way. Other apps can reach 127.0.0.1 too, so every address holds a secret made at start.
 */
class FilmServer(private val origin: String, private val find: (id: String) -> Servable?) : Closeable {
    private val socket = ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"))
    private val secret = ByteArray(16).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
    private val host = "127.0.0.1:${socket.localPort}"
    private val workers = ThreadPoolExecutor(0, 24, 30, TimeUnit.SECONDS, SynchronousQueue()) { task ->
        Thread(task, "film-server").apply { isDaemon = true }
    }

    init {
        Thread({
            while (!socket.isClosed) {
                val client = try { socket.accept() } catch (_: IOException) { break }
                try {
                    workers.execute { client.use(::talk) }
                } catch (_: RejectedExecutionException) {
                    client.close()
                }
            }
        }, "film-server-door").apply { isDaemon = true }.start()
    }

    fun url(id: String): String = "http://$host/$secret/$id"

    override fun close() {
        socket.close()
        workers.shutdownNow()
    }

    private class Ask(val method: String, val path: String, val headers: Map<String, String>)

    private fun talk(client: Socket) {
        try {
            client.soTimeout = 15_000
            client.tcpNoDelay = true
            val ask = read(BufferedInputStream(client.getInputStream())) ?: return
            answer(ask, client.getOutputStream())
        } catch (_: IOException) {
            // The player let go: it jumped, or the page is gone.
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
    }

    private fun read(input: InputStream): Ask? {
        val line = line(input)?.split(' ') ?: return null
        if (line.size != 3) return null
        val headers = HashMap<String, String>()
        while (true) {
            val header = line(input) ?: return null
            if (header.isEmpty()) return Ask(line[0], line[1], headers)
            if (headers.size > 60) return null
            headers[header.substringBefore(':').trim().lowercase()] = header.substringAfter(':', "").trim()
        }
    }

    private fun line(input: InputStream): String? {
        val text = StringBuilder()
        while (true) {
            val c = input.read()
            if (c == -1 || text.length > 8192) return null
            if (c == '\n'.code) return text.toString().trimEnd('\r')
            text.append(c.toChar())
        }
    }

    private fun answer(ask: Ask, out: OutputStream) {
        val parts = ask.path.substringBefore('?').split('/')
        val mine = parts.size == 3 && parts[0].isEmpty() && same(parts[1], secret) && ask.headers["host"] == host
        val film = if (mine) find(parts[2]) else null
        when {
            film == null -> head(out, "404 Not Found")
            ask.method == "OPTIONS" -> head(out, "204 No Content", "Access-Control-Max-Age: 600")
            ask.method != "GET" && ask.method != "HEAD" -> head(out, "405 Method Not Allowed", "Allow: GET, HEAD, OPTIONS")
            else -> give(film, ask, out)
        }
    }

    private fun give(film: Servable, ask: Ask, out: OutputStream) {
        if (film.file.record.size == null) film.want(0)
        val size = film.file.awaitSize(WAIT) ?: return head(out, "504 Gateway Timeout")
        val asked = Asked.parse(ask.headers["range"], size)
        if (asked == Asked.Impossible) return head(out, "416 Range Not Satisfiable", "Content-Range: bytes */$size")
        val range = (asked as? Asked.Part)?.range ?: (0 until size)
        val common = arrayOf(
            "Content-Type: ${film.file.record.mime ?: "video/mp4"}",
            "Content-Length: ${range.last - range.first + 1}",
            "Accept-Ranges: bytes",
        )
        if (asked is Asked.Part) {
            head(out, "206 Partial Content", *common, "Content-Range: bytes ${range.first}-${range.last}/$size")
        } else {
            head(out, "200 OK", *common)
        }
        if (ask.method == "GET") send(film, range, out)
    }

    private fun send(film: Servable, range: LongRange, out: OutputStream) {
        val buffer = ByteArray(128 * 1024)
        var at = range.first
        film.want(at)
        try {
            while (at <= range.last) {
                var end = film.file.endFrom(at)
                if (end <= at) {
                    film.want(at)
                    // Ends the answer early if nothing comes; the player then asks again from where it is.
                    if (!film.file.awaitByte(at, WAIT)) return
                    end = film.file.endFrom(at)
                }
                film.file.openForReading().use { file ->
                    file.seek(at)
                    while (at < end && at <= range.last) {
                        val count = file.read(buffer, 0, minOf(buffer.size.toLong(), end - at, range.last - at + 1).toInt())
                        if (count <= 0) return
                        out.write(buffer, 0, count)
                        at += count
                    }
                }
                film.want(at)
            }
        } finally {
            film.rest()
        }
    }

    private fun head(out: OutputStream, status: String, vararg headers: String) {
        val text = buildString {
            append("HTTP/1.1 ").append(status).append("\r\n")
            headers.forEach { append(it).append("\r\n") }
            if (headers.none { it.startsWith("Content-Length") }) append("Content-Length: 0\r\n")
            append("Access-Control-Allow-Origin: ").append(origin).append("\r\n")
            append("Access-Control-Allow-Headers: Range\r\n")
            append("Access-Control-Allow-Private-Network: true\r\n")
            append("Access-Control-Expose-Headers: Accept-Ranges, Content-Length, Content-Range\r\n")
            append("Cross-Origin-Resource-Policy: cross-origin\r\n")
            append("Cache-Control: no-store\r\nVary: Origin\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n")
        }
        out.write(text.toByteArray(Charsets.ISO_8859_1))
        out.flush()
    }

    private fun same(a: String, b: String) = MessageDigest.isEqual(a.toByteArray(), b.toByteArray())

    private companion object {
        const val WAIT = 20_000L
    }
}

package app.sang.watch

import android.content.res.AssetManager
import java.io.Closeable
import java.io.FileNotFoundException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

/** Stands in for Sang's own site, at the address a test build shows. */
class TestSite(private val assets: AssetManager, port: Int = 5173) : Closeable {
    private val door = ServerSocket(port, 50, InetAddress.getByName("127.0.0.1"))
    private val films = ConcurrentHashMap<String, ByteArray>()

    /** Paths asked for, with their query. */
    val asked = CopyOnWriteArrayList<String>()
    /** Who asked for a path the last time: its user agent and its cookies. */
    val who: MutableMap<String, String> = ConcurrentHashMap()

    init {
        thread(isDaemon = true) {
            while (!door.isClosed) {
                val client = runCatching { door.accept() }.getOrNull() ?: break
                thread(isDaemon = true) { client.use { runCatching { answer(it) } } }
            }
        }
    }

    private fun answer(client: Socket) {
        val lines = ArrayList<String>()
        val reader = client.getInputStream().bufferedReader(Charsets.ISO_8859_1)
        while (true) lines += reader.readLine()?.ifEmpty { null } ?: break
        val path = lines.firstOrNull()?.split(' ')?.getOrNull(1) ?: return
        asked += path
        who[path] = lines.filter { it.startsWith("user-agent:", true) || it.startsWith("cookie:", true) }.joinToString("\n")
        if (path.startsWith("/film")) return film(client, path.drop(1).substringBefore('?'), lines.firstOrNull { it.startsWith("range:", true) })
        val body = when {
            path == "/frame" -> "<script>parent.postMessage(typeof sangNative, '*')</script>".toByteArray()
            path == "/favicon.ico" -> ByteArray(0)
            path == "/sw.js" -> WORKER.toByteArray()
            else -> assets.open("page.html").use { it.readBytes() }
        }
        val type = if (path == "/sw.js") "text/javascript" else "text/html"
        client.getOutputStream().run {
            write("HTTP/1.1 200 OK\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
            write(body)
        }
    }

    private fun film(client: Socket, name: String, range: String?) {
        val film = try {
            films.getOrPut(name) { assets.open(name).use { it.readBytes() } }
        } catch (_: FileNotFoundException) {
            return client.getOutputStream().write("HTTP/1.1 404 Gone\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
        }
        val wanted = Regex("""bytes=(\d+)-(\d*)""").find(range.orEmpty())?.destructured
        val first = wanted?.component1()?.toInt() ?: 0
        val last = wanted?.component2()?.toIntOrNull()?.coerceAtMost(film.size - 1) ?: (film.size - 1)
        val status = if (wanted == null) "200 OK" else "206 Partial\r\nContent-Range: bytes $first-$last/${film.size}"
        client.getOutputStream().run {
            write(
                ("HTTP/1.1 $status\r\nContent-Type: ${TYPES[name.substringAfterLast('.')]}\r\nAccept-Ranges: bytes\r\nETag: \"film\"\r\n" +
                    "Content-Length: ${last - first + 1}\r\nConnection: close\r\n\r\n").toByteArray(),
            )
            write(film, first, last - first + 1)
        }
    }

    override fun close() = door.close()

    private companion object {
        val TYPES = mapOf("mp4" to "video/mp4", "mkv" to "video/x-matroska", "avi" to "video/x-msvideo", "ts" to "video/mp2t")

        /** Passes on what the page asks for, and asks for something itself. */
        const val WORKER = "onfetch = (e) => { e.respondWith(fetch(e.request)); if (e.request.mode === 'navigate') e.waitUntil(fetch('/from-the-worker')); };"
    }
}

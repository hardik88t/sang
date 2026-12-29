package app.sang.core.update

import app.sang.core.bridge.BridgeJson
import java.io.InputStream
import java.net.URI
import java.security.MessageDigest
import kotlinx.serialization.Serializable

/** What the site says about the newest app (`/app/latest.json`). */
@Serializable
data class Latest(
    val code: Long,
    val version: String,
    /** Apps older than this can't use the site any more. */
    val minCode: Long = 0,
    val bytes: Long,
    val sha256: String,
    val url: String,
) {
    companion object {
        fun parse(text: String): Latest? = try {
            BridgeJson.decodeFromString(serializer(), text)
        } catch (_: IllegalArgumentException) {
            null
        }
    }
}

sealed interface Verdict {
    data object UpToDate : Verdict
    data class Newer(val latest: Latest, val url: String, val required: Boolean) : Verdict
    data class Refused(val why: String) : Verdict
}

/** Is there something newer, and may it be trusted? The key is checked later, on the file itself. */
fun judge(latest: Latest?, mine: Long, site: String): Verdict {
    if (latest == null) return Verdict.Refused("not readable")
    if (latest.code <= mine) return Verdict.UpToDate
    if (!latest.sha256.matches(Regex("[0-9a-f]{64}"))) return Verdict.Refused("no checksum")
    if (latest.bytes !in 1..MAX_APK) return Verdict.Refused("size ${latest.bytes}")
    val url = try {
        URI(site).resolve(latest.url)
    } catch (_: IllegalArgumentException) {
        return Verdict.Refused("address")
    }
    // Only ever from our own site, whatever the file says.
    if (url.scheme != URI(site).scheme || url.authority != URI(site).authority) return Verdict.Refused("address")
    return Verdict.Newer(latest, url.toString(), required = mine < latest.minCode)
}

const val MAX_APK = 100L * 1024 * 1024

fun sha256(input: InputStream): String {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(64 * 1024)
    while (true) {
        val count = input.read(buffer)
        if (count < 0) break
        digest.update(buffer, 0, count)
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
}

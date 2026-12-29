package app.sang.core.bridge

import kotlinx.coroutines.CancellationException
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement

@OptIn(ExperimentalSerializationApi::class)
val BridgeJson: Json = Json {
    ignoreUnknownKeys = true // a newer page may say more than this app knows
    explicitNulls = false
    encodeDefaults = true
}

/** Turns the page's messages into calls and their results into answers. Knows nothing of Android. */
class Dispatcher(private val log: (String) -> Unit = {}) {
    private val calls = LinkedHashMap<String, suspend (JsonElement) -> JsonElement>()

    val names: Set<String> get() = calls.keys

    fun <A, R> on(call: Call<A, R>, handler: suspend (A) -> R) {
        val before = calls.put(call.name) { args ->
            BridgeJson.encodeToJsonElement(call.value, handler(BridgeJson.decodeFromJsonElement(call.args, args)))
        }
        require(before == null) { "${call.name} has two handlers" }
    }

    /** The answer to send back, or null when the message isn't one a page of ours would send. */
    suspend fun answer(text: String): String? {
        if (text.length > MAX_MESSAGE) return null
        val request = try {
            BridgeJson.decodeFromString(Request.serializer(), text)
        } catch (_: SerializationException) {
            return null
        } catch (_: IllegalArgumentException) {
            return null
        }
        return BridgeJson.encodeToString(Response.serializer(), run(request))
    }

    private suspend fun run(request: Request): Response {
        fun fail(code: ErrorCode, text: String) =
            Response(id = request.id, ok = false, error = NativeError(code, text))
        if (request.v != BRIDGE_VERSION) return fail(ErrorCode.UNSUPPORTED, "Bridge ${request.v}")
        val call = calls[request.call] ?: return fail(ErrorCode.UNSUPPORTED, request.call)
        return try {
            Response(id = request.id, ok = true, value = call(request.args))
        } catch (e: CancellationException) {
            throw e
        } catch (e: BridgeFailure) {
            fail(e.code, e.message.orEmpty())
        } catch (e: SerializationException) {
            log("${request.call}: ${e.message}")
            fail(ErrorCode.BAD_REQUEST, request.call)
        } catch (e: Exception) {
            log("${request.call}: $e")
            fail(ErrorCode.FAILED, request.call)
        }
    }

    companion object {
        const val MAX_MESSAGE = 64 * 1024
    }
}

fun <T> Signal<T>.message(data: T): String =
    BridgeJson.encodeToString(Event.serializer(), Event(event = name, data = BridgeJson.encodeToJsonElement(this.data, data)))

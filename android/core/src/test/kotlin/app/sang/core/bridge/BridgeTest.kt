package app.sang.core.bridge

import java.io.File
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BridgeTest {
    private val strict = Json(BridgeJson) { ignoreUnknownKeys = false }

    private fun examples(name: String) =
        Json.parseToJsonElement(File(System.getProperty("sang.contract"), "$name.json").readText()).jsonArray.map { it.jsonObject }

    private fun <T> roundTrip(serializer: KSerializer<T>, value: JsonElement, what: String) =
        assertEquals(what, plain(value), plain(strict.encodeToJsonElement(serializer, strict.decodeFromJsonElement(serializer, value))))

    /** The page writes 60 where Kotlin writes 60.0: the same number. */
    private fun plain(value: JsonElement): Any? = when (value) {
        is JsonObject -> value.mapValues { plain(it.value) }
        is JsonArray -> value.map(::plain)
        is JsonPrimitive -> if (value.isString) value.content else value.doubleOrNull ?: value.content
    }

    @Test fun `every call has an example that reads the same here as on the page`() {
        val examples = examples("calls")
        assertEquals(Calls.all.map { it.name }.toSet(), examples.map { it.getValue("call").jsonPrimitive.content }.toSet())
        examples.forEach { example ->
            val call = Calls.all.single { it.name == example.getValue("call").jsonPrimitive.content }
            roundTrip(call.args, example.getValue("args"), "${call.name} args")
            roundTrip(call.value, example.getValue("value"), "${call.name} value")
        }
    }

    @Test fun `every event has an example too`() {
        val examples = examples("events")
        assertEquals(Signals.all.map { it.name }.toSet(), examples.map { it.getValue("event").jsonPrimitive.content }.toSet())
        examples.forEach { example ->
            val signal = Signals.all.single { it.name == example.getValue("event").jsonPrimitive.content }
            roundTrip(signal.data, example.getValue("data"), signal.name)
        }
    }

    private fun ask(text: String): JsonElement? = runBlocking {
        val dispatcher = Dispatcher()
        dispatcher.on(Calls.keepOn) { if (it.on) throw BridgeFailure(ErrorCode.DENIED, "No") else Empty }
        dispatcher.on(Calls.callEnd) { error("secret detail") }
        dispatcher.answer(text)?.let(Json::parseToJsonElement)
    }

    private fun code(answer: JsonElement?) = answer!!.jsonObject.getValue("error").jsonObject.getValue("code").jsonPrimitive.content

    @Test fun `answers a call`() {
        assertEquals(Json.parseToJsonElement("""{"v":1,"id":7,"ok":true,"value":{}}"""), ask("""{"v":1,"id":7,"call":"system.keepOn","args":{"on":false},"new":1}"""))
    }

    @Test fun `says why not, without inner details`() {
        assertEquals("denied", code(ask("""{"v":1,"id":7,"call":"system.keepOn","args":{"on":true}}""")))
        assertEquals("bad-request", code(ask("""{"v":1,"id":7,"call":"system.keepOn","args":{"on":"maybe"}}""")))
        assertEquals("unsupported", code(ask("""{"v":1,"id":7,"call":"system.fly"}""")))
        assertEquals("unsupported", code(ask("""{"v":2,"id":7,"call":"system.keepOn"}""")))
        val failed = ask("""{"v":1,"id":7,"call":"call.end"}""")
        assertEquals("failed", code(failed))
        assertEquals(false, failed.toString().contains("secret"))
    }

    @Test fun `doesn't answer what no page of ours sends`() {
        assertNull(ask("hello"))
        assertNull(ask("[1]"))
        assertNull(ask("""{"v":1,"id":1,"call":"${"x".repeat(Dispatcher.MAX_MESSAGE)}"}"""))
    }
}

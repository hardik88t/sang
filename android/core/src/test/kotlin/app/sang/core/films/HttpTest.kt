package app.sang.core.films

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HttpTest {
    private fun part(a: Long, b: Long) = Asked.Part(a..b)

    @Test fun `reads what a player asks for`() {
        assertEquals(part(0, 99), Asked.parse("bytes=0-", 100))
        assertEquals(part(10, 19), Asked.parse("bytes=10-19", 100))
        assertEquals(part(10, 99), Asked.parse("bytes=10-5000", 100))
        assertEquals(part(90, 99), Asked.parse("bytes=-10", 100))
        assertEquals(part(0, 99), Asked.parse("bytes=-500", 100))
        assertEquals(part(5_000_000_000, 5_000_000_001), Asked.parse("bytes=5000000000-5000000001", 6_000_000_000))
    }

    @Test fun `knows what can't be given`() {
        assertEquals(Asked.Impossible, Asked.parse("bytes=100-", 100))
        assertEquals(Asked.Impossible, Asked.parse("bytes=-0", 100))
        assertEquals(Asked.All, Asked.parse(null, 100))
        assertEquals(Asked.All, Asked.parse("bytes=0-1,5-6", 100))
        assertEquals(Asked.All, Asked.parse("bytes=9-3", 100))
        assertEquals(Asked.All, Asked.parse("bytes=99999999999999999999-", 100))
    }

    @Test fun `reads a server's answer`() {
        assertEquals(ContentRange(0, 9, 100), ContentRange.parse("bytes 0-9/100"))
        assertEquals(ContentRange(0, 9, null), ContentRange.parse("bytes 0-9/*"))
        assertNull(ContentRange.parse("bytes 9-0/100"))
        assertNull(ContentRange.parse("bytes */100"))
        assertNull(ContentRange.parse(null))
    }
}

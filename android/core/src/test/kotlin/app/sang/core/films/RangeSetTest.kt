package app.sang.core.films

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RangeSetTest {
    @Test fun `joins what touches and overlaps`() {
        val set = RangeSet()
        set.add(10, 20)
        set.add(30, 40)
        set.add(20, 25)
        assertEquals(listOf(listOf(10L, 25L), listOf(30L, 40L)), set.toPairs())
        set.add(24, 31)
        assertEquals(listOf(listOf(10L, 40L)), set.toPairs())
        assertEquals(30, set.total)
    }

    @Test fun `finds the next gap`() {
        val set = RangeSet.ofPairs(listOf(listOf(0L, 10L), listOf(20L, 30L)))
        assertEquals(10L..19L, set.gapFrom(0, 100))
        assertEquals(15L..19L, set.gapFrom(15, 100))
        assertEquals(30L..99L, set.gapFrom(25, 100))
        assertNull(set.gapFrom(25, 30))
    }

    @Test fun `agrees with a plain list of bytes`() {
        val random = Random(7)
        repeat(200) {
            val set = RangeSet()
            val bytes = BooleanArray(64)
            repeat(12) {
                val a = random.nextInt(64)
                val b = random.nextInt(a, 65)
                set.add(a.toLong(), b.toLong())
                for (i in a until b) bytes[i] = true
            }
            assertEquals(bytes.count { it }.toLong(), set.total)
            for (at in 0 until 64) {
                val end = (at until 64).firstOrNull { !bytes[it] } ?: 64
                assertEquals(end.toLong(), set.endFrom(at.toLong()))
            }
        }
    }
}

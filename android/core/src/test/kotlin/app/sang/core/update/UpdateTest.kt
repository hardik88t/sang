package app.sang.core.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateTest {
    private val site = "https://sang.example"
    private val good = Latest(2026122901, "2026.12.29", 1, 5_000_000, "a".repeat(64), "/app/sang.apk")

    @Test fun `offers what is newer`() {
        assertEquals(Verdict.Newer(good, "$site/app/sang.apk", required = false), judge(good, 2026122801, site))
        assertEquals(Verdict.UpToDate, judge(good, 2026122901, site))
        assertEquals(Verdict.UpToDate, judge(good, 2026123001, site))
    }

    @Test fun `says when it can't wait`() {
        assertEquals(true, (judge(good.copy(minCode = 2026122801), 2026122701, site) as Verdict.Newer).required)
    }

    @Test fun `takes an app only from its own site, with a checksum`() {
        val bad = listOf(
            good.copy(url = "https://elsewhere.example/sang.apk"),
            good.copy(url = "http://sang.example/sang.apk"),
            good.copy(url = "//elsewhere.example/sang.apk"),
            good.copy(url = "https://sang.example@elsewhere.example/x.apk"),
            good.copy(sha256 = "abc"),
            good.copy(bytes = 0),
            good.copy(bytes = MAX_APK + 1),
        )
        bad.forEach { assertTrue("$it", judge(it, 1, site) is Verdict.Refused) }
        assertTrue(judge(null, 1, site) is Verdict.Refused)
    }

    @Test fun `reads the site's answer`() {
        assertNull(Latest.parse("<html>"))
        assertNull(Latest.parse("{}"))
        assertEquals(good, Latest.parse("""{"code":2026122901,"version":"2026.12.29","minCode":1,"bytes":5000000,"sha256":"${"a".repeat(64)}","url":"/app/sang.apk","more":1}"""))
    }

    @Test fun `counts a file's checksum`() {
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", sha256("abc".byteInputStream()))
    }
}

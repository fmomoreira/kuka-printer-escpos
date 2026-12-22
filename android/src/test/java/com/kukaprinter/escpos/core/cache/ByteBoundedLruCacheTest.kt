package com.kukaprinter.escpos.core.cache

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.security.MessageDigest

class ByteBoundedLruCacheTest {
    @Test
    fun hitMissClearAndReplace() {
        val cache = cache(maxBytes = 20)
        assertNull(cache.get("missing"))
        cache.put("k", "hello")
        assertEquals("hello", cache.get("k"))
        assertEquals(1, cache.size)
        assertEquals(5L, cache.byteSize)

        cache.put("k", "hi")
        assertEquals("hi", cache.get("k"))
        assertEquals(2L, cache.byteSize)

        cache.clear()
        assertEquals(0, cache.size)
        assertEquals(0L, cache.byteSize)
        assertNull(cache.get("k"))
    }

    @Test
    fun evictsLeastRecentlyUsedUntilTheByteBudgetFits() {
        val cache = cache(maxBytes = 10)
        cache.put("a", "123456")
        cache.put("b", "1234")
        assertEquals("123456", cache.get("a"))

        cache.put("c", "12345")

        assertNull(cache.get("b"))
        assertNull(cache.get("a"))
        assertEquals("12345", cache.get("c"))
        assertEquals(5L, cache.byteSize)
        assertEquals(1, cache.size)
    }

    @Test
    fun refusesAnEntryLargerThanTheBudgetWithoutEvictingOthers() {
        val cache = cache(maxBytes = 10)
        cache.put("a", "1234")
        cache.put("big", "12345678901")
        assertEquals("1234", cache.get("a"))
        assertNull(cache.get("big"))
        assertEquals(4L, cache.byteSize)
    }

    @Test
    fun streamingSha256MatchesASingleShotDigestIncludingMultiBufferInput() {
        assertPrefix("hello", 32)
        assertPrefix("hello", 12)
        assertPrefix("A".repeat(20_000), 32)
        assertPrefix("", 32)
        assertEquals("2cf24dba5fb0a30e26e83b2a", StreamingSha256.hexPrefix("hello", 12))
    }

    private fun assertPrefix(value: String, prefixBytes: Int) {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(StandardCharsets.UTF_8))
        val expected = digest.take(prefixBytes).joinToString("") { byte ->
            "%02x".format(byte.toInt() and 0xFF)
        }
        assertEquals(expected, StreamingSha256.hexPrefix(value, prefixBytes))
    }

    private fun cache(maxBytes: Long) = ByteBoundedLruCache<String>(maxBytes) { value ->
        value.length.toLong()
    }
}

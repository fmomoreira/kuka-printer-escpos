package com.kukaprinter.escpos.core.cache

import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.Locale

/**
 * SHA-256 over a string without `String.toByteArray()`, which would copy the
 * entire Base64 payload before hashing. The encoder drains an 8 KiB buffer.
 */
object StreamingSha256 {
    private const val BUFFER_BYTES = 8 * 1024

    fun hexPrefix(value: String, prefixBytes: Int = 12): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val input = CharBuffer.wrap(value)
        val encoder = StandardCharsets.UTF_8.newEncoder()
            .onMalformedInput(CodingErrorAction.REPLACE)
            .onUnmappableCharacter(CodingErrorAction.REPLACE)
        val output = ByteBuffer.allocate(BUFFER_BYTES)
        while (input.hasRemaining()) {
            output.clear()
            val result = encoder.encode(input, output, false)
            if (result.isError) result.throwException()
            output.flip()
            digest.update(output)
        }
        output.clear()
        val end = encoder.encode(input, output, true)
        if (end.isError) end.throwException()
        val flush = encoder.flush(output)
        if (flush.isError) flush.throwException()
        output.flip()
        if (output.hasRemaining()) digest.update(output)
        val hash = digest.digest()
        val count = prefixBytes.coerceIn(1, hash.size)
        val builder = StringBuilder(count * 2)
        for (i in 0 until count) {
            builder.append(String.format(Locale.US, "%02x", hash[i].toInt() and 0xFF))
        }
        return builder.toString()
    }
}

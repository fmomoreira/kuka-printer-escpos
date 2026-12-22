package com.kukaprinter.escpos.core.escpos

import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterErrorCode

/**
 * Strict standard Base64 (RFC 4648), implemented in pure Kotlin.
 *
 * `java.util.Base64` and `android.util.Base64` are not used: `java.util.Base64`
 * was added in Android 8.0 (API 26), and this library's minSdk is 24.
 * There is no core-library desugaring, so a JDK Base64 call crashes on
 * Android 7.0/7.1 with `NoClassDefFoundError`.
 *
 * Whitespace (space, tab, CR, LF) is ignored. Every other character outside the
 * standard alphabet, including URL-safe `-`/`_`, is rejected. Padding must be
 * `=` only at the end of a 4-character group, and the unused pad bits must be zero.
 */
object Base64Payloads {
    private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
    private val DECODE_TABLE = IntArray(128) { -1 }

    init {
        for (index in ALPHABET.indices) {
            DECODE_TABLE[ALPHABET[index].code] = index
        }
    }

    fun encode(bytes: ByteArray): String {
        if (bytes.isEmpty()) return ""
        val outputLength = ((bytes.size + 2) / 3) * 4
        val out = CharArray(outputLength)
        var source = 0
        var dest = 0
        while (source + 3 <= bytes.size) {
            val triple = ((bytes[source].toInt() and 0xFF) shl 16) or
                ((bytes[source + 1].toInt() and 0xFF) shl 8) or
                (bytes[source + 2].toInt() and 0xFF)
            out[dest] = ALPHABET[(triple ushr 18) and 0x3F]
            out[dest + 1] = ALPHABET[(triple ushr 12) and 0x3F]
            out[dest + 2] = ALPHABET[(triple ushr 6) and 0x3F]
            out[dest + 3] = ALPHABET[triple and 0x3F]
            source += 3
            dest += 4
        }
        val remaining = bytes.size - source
        if (remaining == 1) {
            val triple = (bytes[source].toInt() and 0xFF) shl 16
            out[dest] = ALPHABET[(triple ushr 18) and 0x3F]
            out[dest + 1] = ALPHABET[(triple ushr 12) and 0x3F]
            out[dest + 2] = '='
            out[dest + 3] = '='
        } else if (remaining == 2) {
            val triple = ((bytes[source].toInt() and 0xFF) shl 16) or
                ((bytes[source + 1].toInt() and 0xFF) shl 8)
            out[dest] = ALPHABET[(triple ushr 18) and 0x3F]
            out[dest + 1] = ALPHABET[(triple ushr 12) and 0x3F]
            out[dest + 2] = ALPHABET[(triple ushr 6) and 0x3F]
            out[dest + 3] = '='
        }
        return String(out)
    }

    fun decode(payload: String, maxDecodedBytes: Int): ByteArray {
        InputValidators.requireBase64WithinLimit(payload, maxDecodedBytes)
        val cleaned = stripWhitespace(payload)
        if (cleaned.isEmpty()) return ByteArray(0)
        val decoded = decodeStrict(cleaned)
        if (decoded.size > maxDecodedBytes) {
            throw KukaPrinterException(
                PrinterErrorCode.PAYLOAD_TOO_LARGE,
                "Decoded payload is ${decoded.size} bytes (limit $maxDecodedBytes)",
            )
        }
        return decoded
    }

    private fun decodeStrict(cleaned: String): ByteArray {
        if (cleaned.length % 4 != 0) invalid()
        var padding = 0
        val end = cleaned.length - 1
        if (cleaned[end] == '=') {
            padding++
            if (cleaned[end - 1] == '=') padding++
        }
        val groups = cleaned.length / 4
        val outputLength = groups * 3 - padding
        if (outputLength < 0) invalid()
        val out = ByteArray(outputLength)
        var dest = 0
        for (group in 0 until groups) {
            val offset = group * 4
            val lastGroup = group == groups - 1
            val c0 = sextet(cleaned[offset])
            val c1 = sextet(cleaned[offset + 1])
            if (c0 < 0 || c1 < 0) invalid()
            val third = cleaned[offset + 2]
            val fourth = cleaned[offset + 3]
            if (!lastGroup || padding == 0) {
                val c2 = sextet(third)
                val c3 = sextet(fourth)
                if (c2 < 0 || c3 < 0) invalid()
                out[dest++] = ((c0 shl 2) or (c1 ushr 4)).toByte()
                out[dest++] = (((c1 and 0x0F) shl 4) or (c2 ushr 2)).toByte()
                out[dest++] = (((c2 and 0x03) shl 6) or c3).toByte()
            } else if (padding == 1) {
                if (fourth != '=') invalid()
                val c2 = sextet(third)
                if (c2 < 0 || (c2 and 0x03) != 0) invalid()
                out[dest++] = ((c0 shl 2) or (c1 ushr 4)).toByte()
                out[dest++] = (((c1 and 0x0F) shl 4) or (c2 ushr 2)).toByte()
            } else {
                if (third != '=' || fourth != '=') invalid()
                if ((c1 and 0x0F) != 0) invalid()
                out[dest++] = ((c0 shl 2) or (c1 ushr 4)).toByte()
            }
        }
        return out
    }

    private fun sextet(char: Char): Int {
        if (char.code >= DECODE_TABLE.size) return -1
        return DECODE_TABLE[char.code]
    }

    private fun invalid(): Nothing {
        throw KukaPrinterException(PrinterErrorCode.INVALID_BASE64, "Invalid Base64 payload")
    }

    private fun stripWhitespace(payload: String): String {
        var needsStrip = false
        for (char in payload) {
            if (isIgnorableWhitespace(char)) {
                needsStrip = true
                break
            }
        }
        if (!needsStrip) return payload
        val out = StringBuilder(payload.length)
        for (char in payload) {
            if (!isIgnorableWhitespace(char)) out.append(char)
        }
        return out.toString()
    }

    private fun isIgnorableWhitespace(char: Char): Boolean =
        char == ' ' || char == '\n' || char == '\r' || char == '\t'
}

package com.kukaprinter.escpos.core.escpos

import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterErrorCode
import java.util.Base64

/** Strict Base64 decode. Whitespace is ignored; any other non-alphabet character fails. */
object Base64Payloads {
    fun decode(payload: String, maxDecodedBytes: Int): ByteArray {
        InputValidators.requireBase64WithinLimit(payload, maxDecodedBytes)
        val cleaned = stripWhitespace(payload)
        val decoded = try {
            Base64.getDecoder().decode(cleaned)
        } catch (e: IllegalArgumentException) {
            throw KukaPrinterException(
                PrinterErrorCode.INVALID_BASE64,
                "Invalid Base64 payload",
                e,
            )
        }
        if (decoded.size > maxDecodedBytes) {
            throw KukaPrinterException(
                PrinterErrorCode.PAYLOAD_TOO_LARGE,
                "Decoded payload is ${decoded.size} bytes (limit $maxDecodedBytes)",
            )
        }
        return decoded
    }

    fun encode(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)

    private fun stripWhitespace(payload: String): String {
        var needsStrip = false
        for (ch in payload) {
            if (isWhitespace(ch)) {
                needsStrip = true
                break
            }
        }
        if (!needsStrip) return payload
        val out = StringBuilder(payload.length)
        for (ch in payload) {
            if (!isWhitespace(ch)) out.append(ch)
        }
        return out.toString()
    }

    private fun isWhitespace(ch: Char): Boolean =
        ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t'
}

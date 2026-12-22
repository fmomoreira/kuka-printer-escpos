package com.kukaprinter.escpos.core.escpos

import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterErrorCode
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.fail
import org.junit.Test

class Base64PayloadsTest {
    @Test
    fun roundTripsLengthsModuloThree() {
        assertRoundTrip(ByteArray(0))
        assertRoundTrip(byteArrayOf(0x66))
        assertRoundTrip(byteArrayOf(0x66, 0x6f))
        assertRoundTrip(byteArrayOf(0x66, 0x6f, 0x6f))
        assertRoundTrip(byteArrayOf(0x66, 0x6f, 0x6f, 0x62))
        assertRoundTrip(byteArrayOf(0x66, 0x6f, 0x6f, 0x62, 0x61))
        assertRoundTrip("foobar".encodeToByteArray())
        assertRoundTrip(ByteArray(256) { index -> index.toByte() })
    }

    @Test
    fun matchesRfc4648VectorsForEachRemainder() {
        assertEquals("", Base64Payloads.encode(ByteArray(0)))
        assertEquals("Zg==", Base64Payloads.encode("f".encodeToByteArray()))
        assertEquals("Zm8=", Base64Payloads.encode("fo".encodeToByteArray()))
        assertEquals("Zm9v", Base64Payloads.encode("foo".encodeToByteArray()))
        assertEquals("Zm9vYg==", Base64Payloads.encode("foob".encodeToByteArray()))
        assertEquals("Zm9vYmE=", Base64Payloads.encode("fooba".encodeToByteArray()))
        assertEquals("Zm9vYmFy", Base64Payloads.encode("foobar".encodeToByteArray()))

        assertEquals("f", decodeText("Zg=="))
        assertEquals("fo", decodeText("Zm8="))
        assertEquals("foo", decodeText("Zm9v"))
        assertEquals("foobar", decodeText("Zm9vYmFy"))
        assertFalse(Base64Payloads.encode(byteArrayOf(0xfb.toByte(), 0xff.toByte(), 0xef.toByte())).contains('\n'))
    }

    @Test
    fun ignoresAsciiWhitespaceButNotOtherPaddingCharacters() {
        assertEquals("foobar", decodeText("Zm9v\nYmFy"))
        assertEquals("foobar", decodeText("Zm 9v\tYmFy"))
        assertEquals("foobar", decodeText("\r\nZm9vYmFy\r\n"))
        assertEquals("ab", decodeText("YWI=\n"))
        assertInvalid("Zm9v\u00A0YmFy")
    }

    @Test
    fun decodesAfterADataUriPrefixIsStripped() {
        val png = byteArrayOf(9, 8, 7)
        val encoded = Base64Payloads.encode(png)
        val dataUri = "data:image/png;base64,$encoded"
        val decoded = Base64Payloads.decode(InputValidators.stripDataUri(dataUri), maxDecodedBytes = 16)
        assertArrayEquals(png, decoded)

        val jpeg = " \ndata:image/jpeg;base64,Zm9vYmFy\n "
        assertEquals(
            "foobar",
            decodeText(InputValidators.stripDataUri(jpeg)),
        )
        assertEquals("abcd", InputValidators.stripDataUri("data:image/webp;base64,abcd"))
    }

    @Test
    fun rejectsMalformedAlphabetAndInvalidPadding() {
        assertInvalid("!!!!")
        assertInvalid("Y")
        assertInvalid("YWI")
        assertInvalid("YQ=")
        assertInvalid("Y===")
        assertInvalid("====")
        assertInvalid("=YW=")
        assertInvalid("YW=I")
        assertInvalid("YQ=AYQ==")
        assertInvalid("YWI===")
        assertInvalid("-Q==")
        assertInvalid("_Q==")
        // Non-zero unused pad bits. "a" is "YQ=="; "YR==" sets a leftover bit.
        assertInvalid("YR==")
        // "ab" is "YWI="; "YWJ=" sets a leftover bit in the one-pad quantum.
        assertInvalid("YWJ=")
        assertEquals(0, Base64Payloads.decode("", maxDecodedBytes = 8).size)
        assertEquals("ab", decodeText("YWI="))
        assertEquals("a", decodeText("YQ=="))
    }

    @Test
    fun rejectsPayloadsOverTheDecodedOrCharacterLimit() {
        try {
            Base64Payloads.decode("Zm9v", maxDecodedBytes = 2)
            fail("expected PAYLOAD_TOO_LARGE")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.PAYLOAD_TOO_LARGE, error.code)
        }

        val overCharacters = "A".repeat(InputValidators.MAX_BASE64_CHARS + 1)
        try {
            Base64Payloads.decode(overCharacters, maxDecodedBytes = Int.MAX_VALUE)
            fail("expected PAYLOAD_TOO_LARGE for the character cap")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.PAYLOAD_TOO_LARGE, error.code)
        }
    }

    private fun assertRoundTrip(bytes: ByteArray) {
        val encoded = Base64Payloads.encode(bytes)
        assertEquals(0, encoded.length % 4)
        // The pre-check estimates 4n/3, which is up to two bytes above the real length.
        val decoded = Base64Payloads.decode(encoded, maxDecodedBytes = bytes.size + 2)
        assertArrayEquals(bytes, decoded)
    }

    private fun decodeText(payload: String): String {
        return Base64Payloads.decode(payload, maxDecodedBytes = 64).decodeToString()
    }

    private fun assertInvalid(payload: String) {
        try {
            Base64Payloads.decode(payload, maxDecodedBytes = 64)
            fail("expected INVALID_BASE64 for '$payload'")
        } catch (error: KukaPrinterException) {
            assertEquals(payload, PrinterErrorCode.INVALID_BASE64, error.code)
        }
    }
}

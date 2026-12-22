package com.kukaprinter.escpos.core.escpos

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class EscPosImageEncoderTest {
    @Test
    fun gsV0PacksMsbFirstAndSlicesStrips() {
        val width = 8
        val height = 5
        val mono = BooleanArray(width * height) { true }
        val encoded = EscPosImageEncoder.encodeGsV0(mono, width, height, stripHeightPx = 2)

        val expected = bytes(
            0x1B, 0x61, 0x00, 0x1B, 0x33, 0x00,
            0x1D, 0x76, 0x30, 0x00, 0x01, 0x00, 0x02, 0x00,
            0xFF, 0xFF,
            0x1D, 0x76, 0x30, 0x00, 0x01, 0x00, 0x02, 0x00,
            0xFF, 0xFF,
            0x1D, 0x76, 0x30, 0x00, 0x01, 0x00, 0x01, 0x00,
            0xFF,
            0x1B, 0x32, 0x0A,
        )
        assertArrayEquals(expected, encoded)
    }

    @Test
    fun gsV0PacksIndividualBitsAndPadsAPartialByte() {
        val mono = BooleanArray(10)
        mono[0] = true
        mono[3] = true
        mono[7] = true
        mono[8] = true
        mono[9] = true
        val encoded = EscPosImageEncoder.encodeGsV0(mono, width = 10, height = 1, stripHeightPx = 16)

        assertEquals(0x1D.toByte(), encoded[6])
        assertEquals(0x76.toByte(), encoded[7])
        assertEquals(0x30.toByte(), encoded[8])
        assertEquals(0x00.toByte(), encoded[9])
        assertEquals(2.toByte(), encoded[10])
        assertEquals(0.toByte(), encoded[11])
        assertEquals(1.toByte(), encoded[12])
        assertEquals(0.toByte(), encoded[13])
        assertEquals(0x91.toByte(), encoded[14])
        assertEquals(0xC0.toByte(), encoded[15])
        assertEquals(0x1B.toByte(), encoded[encoded.size - 3])
        assertEquals(0x32.toByte(), encoded[encoded.size - 2])
        assertEquals(0x0A.toByte(), encoded[encoded.size - 1])
    }

    @Test
    fun gsV0WritesWideWidthBytesInTheHeader() {
        val width = 384
        val mono = BooleanArray(width)
        val encoded = EscPosImageEncoder.encodeGsV0(mono, width, height = 1, stripHeightPx = 16)
        assertEquals(48.toByte(), encoded[10])
        assertEquals(0.toByte(), encoded[11])
    }

    @Test
    fun escStar24EmitsThreeBytesPerColumnAndRestoresLineSpacing() {
        val width = 1
        val height = 24
        val mono = BooleanArray(width * height) { true }
        val encoded = EscPosImageEncoder.encodeEscStar24(mono, width, height)

        val expected = bytes(
            0x1B, 0x61, 0x00, 0x1B, 0x33, 24,
            0x1B, 0x2A, 33, 0x01, 0x00,
            0xFF, 0xFF, 0xFF,
            0x0A,
            0x1B, 0x32, 0x0A,
        )
        assertArrayEquals(expected, encoded)
    }

    @Test
    fun escStar24SplitsAPartialSecondBandAndKeepsTheTopBitAsMsb() {
        val mono = BooleanArray(9)
        mono[0] = true
        mono[8] = true
        val encoded = EscPosImageEncoder.encodeEscStar24(mono, width = 1, height = 9)

        val expected = bytes(
            0x1B, 0x61, 0x00, 0x1B, 0x33, 24,
            0x1B, 0x2A, 33, 0x01, 0x00,
            0x80, 0x80, 0x00,
            0x0A,
            0x1B, 0x32, 0x0A,
        )
        assertArrayEquals(expected, encoded)
    }

    @Test
    fun escStar24EncodesWidthAbove255InNlNh() {
        val width = 256
        val mono = BooleanArray(width)
        val encoded = EscPosImageEncoder.encodeEscStar24(mono, width, height = 1)
        assertEquals(0x1B.toByte(), encoded[6])
        assertEquals(0x2A.toByte(), encoded[7])
        assertEquals(33.toByte(), encoded[8])
        assertEquals(0.toByte(), encoded[9])
        assertEquals(1.toByte(), encoded[10])
        assertEquals(0x1B.toByte(), encoded[encoded.size - 3])
        assertEquals(0x32.toByte(), encoded[encoded.size - 2])
        assertEquals(0x0A.toByte(), encoded[encoded.size - 1])
    }

    private fun bytes(vararg values: Int): ByteArray = ByteArray(values.size) { index ->
        values[index].toByte()
    }
}

package com.kukaprinter.escpos.core.escpos

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ImageDithererTest {
    @Test
    fun floydSteinbergKeepsResidualErrorInsteadOfClampingMidDiffusion() {
        val source = floatArrayOf(128f, 0f, 140f)
        val mono = ImageDitherer.floydSteinberg(width = 3, height = 1, luminance = source)

        // Pixel 0 (128) is white and pushes a large negative error onto pixel 1.
        // Leaving that neighbor below 0 lets the leftover reach pixel 2 and pull 140
        // under the threshold. Clamping pixel 1 back to 0 would drop the error and
        // leave pixel 2 white.
        assertArrayEquals(booleanArrayOf(false, true, true), mono)
        assertEquals(128f, source[0])
        assertEquals(0f, source[1])
        assertEquals(140f, source[2])
    }

    @Test
    fun floydSteinbergThresholdsTheExtremes() {
        assertArrayEquals(
            booleanArrayOf(true, true),
            ImageDitherer.floydSteinberg(2, 1, floatArrayOf(0f, 127f)),
        )
        assertArrayEquals(
            booleanArrayOf(false, false),
            ImageDitherer.floydSteinberg(2, 1, floatArrayOf(128f, 255f)),
        )
    }

    @Test
    fun floydSteinbergDiffusesIntoTheNextRow() {
        val mono = ImageDitherer.floydSteinberg(
            width = 2,
            height = 2,
            luminance = floatArrayOf(0f, 255f, 255f, 255f),
        )
        assertTrue(mono[0])
        assertFalse(mono[1])
        assertFalse(mono[2])
        assertFalse(mono[3])
    }

    @Test
    fun thresholdUses145AndDoesNotTreatTheCutoffAsBlack() {
        val mono = ImageDitherer.threshold(floatArrayOf(0f, 144f, 145f, 255f))
        assertArrayEquals(booleanArrayOf(true, true, false, false), mono)
    }

    @Test
    fun luminanceFromArgbAppliesContrastBeforeTheHardThreshold() {
        val gray140 = 0xFF8C8C8C.toInt()
        val neutral = ImageDitherer.luminanceFromArgb(intArrayOf(gray140), contrast = 1f)
        assertTrue(ImageDitherer.threshold(neutral)[0])

        val boosted = ImageDitherer.luminanceFromArgb(intArrayOf(gray140), contrast = 2f)
        assertFalse(ImageDitherer.threshold(boosted)[0])

        val white = ImageDitherer.luminanceFromArgb(intArrayOf(0xFFFFFFFF.toInt()), contrast = 1f)
        val black = ImageDitherer.luminanceFromArgb(intArrayOf(0xFF000000.toInt()), contrast = 1f)
        assertFalse(ImageDitherer.threshold(white)[0])
        assertTrue(ImageDitherer.threshold(black)[0])
    }
}

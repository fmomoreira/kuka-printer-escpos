package com.kukaprinter.escpos.core.image

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BitmapSamplingTest {
    @Test
    fun sampleSizeKeepsSmallImagesAndCapsLargeOnesToTwoMegapixels() {
        assertEquals(1, BitmapSampling.computeInSampleSize(100, 100))
        assertEquals(4, BitmapSampling.computeInSampleSize(4000, 3000))
        assertEquals(8, BitmapSampling.computeInSampleSize(8000, 8000))
    }

    @Test
    fun transparentCropFindsTheOpaqueBoundsAndIgnoresABlankImage() {
        val pixels = intArrayOf(
            0x00000000,
            0x00101010,
            0x10FFFFFF,
            0xFF112233.toInt(),
        )
        val bounds = TransparentMarginCrop.bounds(pixels, width = 2, height = 2)
        assertEquals(1, bounds?.left)
        assertEquals(1, bounds?.top)
        assertEquals(1, bounds?.width)
        assertEquals(1, bounds?.height)

        val blank = IntArray(4)
        assertNull(TransparentMarginCrop.bounds(blank, width = 2, height = 2))
    }
}

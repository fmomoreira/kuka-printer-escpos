package com.kukaprinter.escpos.core.image

/** Power-of-two [android.graphics.BitmapFactory.Options.inSampleSize] for a pixel cap. */
object BitmapSampling {
    const val MAX_EDGE_PX = 100_000
    const val DEFAULT_MAX_DECODED_PIXELS = 2_000_000

    fun computeInSampleSize(
        width: Int,
        height: Int,
        maxPixels: Int = DEFAULT_MAX_DECODED_PIXELS,
    ): Int {
        if (width <= 0 || height <= 0) return 1
        val limit = maxPixels.toLong().coerceAtLeast(1L)
        var sample = 1
        while (sample < 256) {
            val decodedW = width.toLong() / sample
            val decodedH = height.toLong() / sample
            if (decodedW <= 0L || decodedH <= 0L) break
            if (decodedW * decodedH <= limit) break
            sample *= 2
        }
        return sample
    }
}

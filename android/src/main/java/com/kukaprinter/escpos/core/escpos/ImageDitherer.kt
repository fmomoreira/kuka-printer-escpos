package com.kukaprinter.escpos.core.escpos

/**
 * 1-bit conversion for thermal print heads.
 *
 * Floyd–Steinberg diffuses error through a [FloatArray] and does **not** clamp
 * intermediate samples back into 0..255. Clamping after every neighbor write
 * destroys residual error and changes pixels further along the scanline.
 * Contrast is applied once, up front, and only that input stage is clamped.
 */
object ImageDitherer {
    const val FLOYD_THRESHOLD = 128f
    const val HARD_THRESHOLD = 145f

    fun luminanceFromArgb(pixels: IntArray, contrast: Float): FloatArray {
        val safeContrast = when {
            contrast.isNaN() || contrast.isInfinite() -> 1f
            else -> contrast
        }
        val out = FloatArray(pixels.size)
        for (i in pixels.indices) {
            val pixel = pixels[i]
            val r = (pixel shr 16) and 0xFF
            val g = (pixel shr 8) and 0xFF
            val b = pixel and 0xFF
            val raw = 0.299f * r + 0.587f * g + 0.114f * b
            out[i] = ((raw - 128f) * safeContrast + 128f).coerceIn(0f, 255f)
        }
        return out
    }

    fun floydSteinberg(width: Int, height: Int, luminance: FloatArray): BooleanArray {
        require(width > 0 && height > 0) { "width and height must be positive" }
        require(luminance.size >= width * height) { "luminance buffer is too small" }
        val lum = luminance.copyOf(width * height)
        val mono = BooleanArray(width * height)
        for (y in 0 until height) {
            val row = y * width
            val nextRow = row + width
            for (x in 0 until width) {
                val index = row + x
                val oldValue = lum[index]
                val isBlack = oldValue < FLOYD_THRESHOLD
                val newValue = if (isBlack) 0f else 255f
                val error = oldValue - newValue
                mono[index] = isBlack
                if (x + 1 < width) {
                    lum[index + 1] += error * 7f / 16f
                }
                if (y + 1 < height) {
                    if (x > 0) {
                        lum[nextRow + x - 1] += error * 3f / 16f
                    }
                    lum[nextRow + x] += error * 5f / 16f
                    if (x + 1 < width) {
                        lum[nextRow + x + 1] += error * 1f / 16f
                    }
                }
            }
        }
        return mono
    }

    fun threshold(luminance: FloatArray, cutoff: Float = HARD_THRESHOLD): BooleanArray {
        val mono = BooleanArray(luminance.size)
        for (i in luminance.indices) {
            mono[i] = luminance[i] < cutoff
        }
        return mono
    }
}

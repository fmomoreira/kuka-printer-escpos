package com.kukaprinter.escpos.core.image

/** Alpha bounding box. Pixels with alpha <= [alphaThreshold] count as empty margin. */
object TransparentMarginCrop {
    const val DEFAULT_ALPHA_THRESHOLD = 16

    data class Rect(
        val left: Int,
        val top: Int,
        val width: Int,
        val height: Int,
    )

    fun bounds(
        pixels: IntArray,
        width: Int,
        height: Int,
        alphaThreshold: Int = DEFAULT_ALPHA_THRESHOLD,
    ): Rect? {
        if (width <= 0 || height <= 0 || pixels.size < width * height) return null
        var minX = width
        var minY = height
        var maxX = -1
        var maxY = -1
        for (y in 0 until height) {
            val row = y * width
            for (x in 0 until width) {
                val alpha = (pixels[row + x] ushr 24) and 0xFF
                if (alpha > alphaThreshold) {
                    if (x < minX) minX = x
                    if (x > maxX) maxX = x
                    if (y < minY) minY = y
                    if (y > maxY) maxY = y
                }
            }
        }
        if (maxX < minX || maxY < minY) return null
        return Rect(
            left = minX,
            top = minY,
            width = maxX - minX + 1,
            height = maxY - minY + 1,
        )
    }
}

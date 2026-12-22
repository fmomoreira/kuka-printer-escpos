package com.kukaprinter.escpos.core.escpos

import java.io.ByteArrayOutputStream

/**
 * ESC/POS raster encoders.
 *
 * `GS v 0` slices the bitmap into vertical strips so a slow printer never has to
 * buffer a full image. `ESC * 33` emits 24-dot double-density bands.
 * Both paths bake alignment into the bitmap and force left justification, then
 * restore the default line spacing (`ESC 2`) followed by a line feed.
 *
 * A black pixel is `true` in [mono], row-major.
 */
object EscPosImageEncoder {
    fun encodeGsV0(mono: BooleanArray, width: Int, height: Int, stripHeightPx: Int): ByteArray {
        requireDimensions(mono, width, height)
        val stripHeight = stripHeightPx.coerceAtLeast(1)
        val widthBytes = (width + 7) / 8
        val xL = widthBytes and 0xFF
        val xH = (widthBytes shr 8) and 0xFF
        val out = ByteArrayOutputStream(widthBytes * height + 64)

        // ESC a 0 (left — alignment is already in the canvas) + ESC 3 0 (no extra leading).
        out.write(byteArrayOf(0x1B, 0x61, 0x00, 0x1B, 0x33, 0x00))

        var startY = 0
        while (startY < height) {
            val stripH = minOf(stripHeight, height - startY)
            val yL = stripH and 0xFF
            val yH = (stripH shr 8) and 0xFF
            out.write(
                byteArrayOf(
                    0x1D,
                    0x76,
                    0x30,
                    0x00,
                    xL.toByte(),
                    xH.toByte(),
                    yL.toByte(),
                    yH.toByte(),
                ),
            )
            for (y in startY until startY + stripH) {
                val row = y * width
                for (byteX in 0 until widthBytes) {
                    var packed = 0
                    for (bit in 0 until 8) {
                        val x = byteX * 8 + bit
                        if (x < width && mono[row + x]) {
                            packed = packed or (0x80 shr bit)
                        }
                    }
                    out.write(packed)
                }
            }
            startY += stripH
        }

        // ESC 2 (default line spacing) + LF.
        out.write(byteArrayOf(0x1B, 0x32, 0x0A))
        return out.toByteArray()
    }

    fun encodeEscStar24(mono: BooleanArray, width: Int, height: Int): ByteArray {
        requireDimensions(mono, width, height)
        val nL = width and 0xFF
        val nH = (width shr 8) and 0xFF
        val out = ByteArrayOutputStream(width * 3 * ((height + 23) / 24) + 64)

        // ESC a 0 + ESC 3 24 so 24-dot bands stitch with no gap and no overlap.
        out.write(byteArrayOf(0x1B, 0x61, 0x00, 0x1B, 0x33, 24))

        var bandY = 0
        while (bandY < height) {
            out.write(byteArrayOf(0x1B, 0x2A, 33, nL.toByte(), nH.toByte()))
            for (x in 0 until width) {
                for (sliceIndex in 0 until 3) {
                    var slice = 0
                    val sliceY = bandY + sliceIndex * 8
                    for (bit in 0 until 8) {
                        val y = sliceY + bit
                        if (y < height && mono[y * width + x]) {
                            slice = slice or (0x80 shr bit)
                        }
                    }
                    out.write(slice)
                }
            }
            out.write(0x0A)
            bandY += 24
        }

        out.write(byteArrayOf(0x1B, 0x32, 0x0A))
        return out.toByteArray()
    }

    private fun requireDimensions(mono: BooleanArray, width: Int, height: Int) {
        require(width > 0 && height > 0) { "width and height must be positive" }
        require(mono.size >= width * height) { "mono buffer is smaller than width * height" }
    }
}

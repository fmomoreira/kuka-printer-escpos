package com.kukaprinter.escpos.core.image

import android.content.res.Resources
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import com.kukaprinter.escpos.core.escpos.ImageDitherer
import com.kukaprinter.escpos.core.escpos.InputValidators
import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.MonoImage
import com.kukaprinter.escpos.core.model.NormalizedImageOptions
import com.kukaprinter.escpos.core.model.PrinterErrorCode
import com.kukaprinter.escpos.core.model.TextAlign

/**
 * Decodes and rasterizes bitmaps for thermal output.
 *
 * Decode is two-pass (`inJustDecodeBounds`, then `inSampleSize`) so a huge photo
 * cannot allocate a full-size buffer. Every bitmap this class creates, including
 * [render]'s source, is [Bitmap.recycle]d in a `finally` block. [OutOfMemoryError]
 * is caught and rethrown as [KukaPrinterException] so the caller thread stays alive.
 *
 * [render] always recycles [source]. Callers must not use it afterwards.
 */
class BitmapRasterizer(
    private val maxInputBytes: Int = InputValidators.MAX_IMAGE_DECODED_BYTES,
    private val maxDecodedPixels: Int = BitmapSampling.DEFAULT_MAX_DECODED_PIXELS,
) {
    fun decodeBytes(bytes: ByteArray): Bitmap {
        if (bytes.isEmpty()) {
            throw KukaPrinterException(PrinterErrorCode.DECODE_ERROR, "Unable to decode image.")
        }
        if (bytes.size > maxInputBytes) {
            throw KukaPrinterException(
                PrinterErrorCode.IMAGE_TOO_LARGE,
                "Image file exceeds $maxInputBytes bytes",
            )
        }
        return decodeCatching {
            val bounds = boundsOptions()
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            decodeSampled(bounds.outWidth, bounds.outHeight) { options ->
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
            }
        }
    }

    fun decodeResource(resources: Resources, resId: Int): Bitmap {
        return decodeCatching {
            val bounds = boundsOptions()
            BitmapFactory.decodeResource(resources, resId, bounds)
            decodeSampled(bounds.outWidth, bounds.outHeight) { options ->
                BitmapFactory.decodeResource(resources, resId, options)
            }
        }
    }

    fun render(source: Bitmap, options: NormalizedImageOptions): MonoImage {
        var working: Bitmap? = null
        var scaled: Bitmap? = null
        var canvasBitmap: Bitmap? = null
        try {
            working = if (options.cropTransparent) crop(source) else source
            val paperWidth = options.paperWidthPx
            val targetWidth = options.maxWidthPx.coerceIn(1, paperWidth)
            val targetHeight = InputValidators.targetHeight(working.width, working.height, targetWidth)
            val canvasBitmapLocal = Bitmap.createBitmap(paperWidth, targetHeight, Bitmap.Config.ARGB_8888)
            canvasBitmap = canvasBitmapLocal
            val canvas = Canvas(canvasBitmapLocal)
            canvas.drawColor(Color.WHITE)
            val scaledLocal = Bitmap.createScaledBitmap(working, targetWidth, targetHeight, true)
            scaled = scaledLocal
            canvas.drawBitmap(scaledLocal, leftOffset(options.align, paperWidth, targetWidth), 0f, null)

            val pixels = IntArray(paperWidth * targetHeight)
            canvasBitmapLocal.getPixels(pixels, 0, paperWidth, 0, 0, paperWidth, targetHeight)
            val luminance = ImageDitherer.luminanceFromArgb(pixels, options.contrastBoost.toFloat())
            val black = if (options.dithering) {
                ImageDitherer.floydSteinberg(paperWidth, targetHeight, luminance)
            } else {
                ImageDitherer.threshold(luminance)
            }
            return MonoImage(paperWidth, targetHeight, black)
        } catch (oom: OutOfMemoryError) {
            throw KukaPrinterException(
                PrinterErrorCode.IMAGE_TOO_LARGE,
                "Image exceeded memory limits",
                oom,
            )
        } finally {
            recycleAll(scaled, canvasBitmap, working, source)
        }
    }

    private fun crop(source: Bitmap): Bitmap {
        val width = source.width
        val height = source.height
        if (width <= 0 || height <= 0) return source
        val pixels = IntArray(width * height)
        source.getPixels(pixels, 0, width, 0, 0, width, height)
        val bounds = TransparentMarginCrop.bounds(pixels, width, height) ?: return source
        if (bounds.left == 0 && bounds.top == 0 && bounds.width == width && bounds.height == height) {
            return source
        }
        return Bitmap.createBitmap(source, bounds.left, bounds.top, bounds.width, bounds.height)
    }

    private fun leftOffset(align: TextAlign, paperWidth: Int, targetWidth: Int): Float = when (align) {
        TextAlign.LEFT -> 0f
        TextAlign.RIGHT -> (paperWidth - targetWidth).toFloat()
        TextAlign.CENTER -> (paperWidth - targetWidth) / 2f
    }

    private inline fun decodeCatching(block: () -> Bitmap?): Bitmap {
        try {
            return block() ?: throw KukaPrinterException(
                PrinterErrorCode.DECODE_ERROR,
                "Unable to decode image.",
            )
        } catch (oom: OutOfMemoryError) {
            throw KukaPrinterException(
                PrinterErrorCode.IMAGE_TOO_LARGE,
                "Image decode exceeded memory",
                oom,
            )
        } catch (error: KukaPrinterException) {
            throw error
        } catch (error: Exception) {
            throw KukaPrinterException(
                PrinterErrorCode.DECODE_ERROR,
                error.message ?: "Unable to decode image.",
                error,
            )
        }
    }

    private inline fun decodeSampled(
        width: Int,
        height: Int,
        decode: (BitmapFactory.Options) -> Bitmap?,
    ): Bitmap? {
        if (width <= 0 || height <= 0) {
            throw KukaPrinterException(PrinterErrorCode.DECODE_ERROR, "Unable to decode image.")
        }
        if (width > BitmapSampling.MAX_EDGE_PX || height > BitmapSampling.MAX_EDGE_PX) {
            throw KukaPrinterException(
                PrinterErrorCode.IMAGE_TOO_LARGE,
                "Image dimensions are too large",
            )
        }
        val sample = BitmapSampling.computeInSampleSize(width, height, maxDecodedPixels)
        val decodedArea = (width.toLong() / sample) * (height.toLong() / sample)
        if (decodedArea > maxDecodedPixels.toLong()) {
            throw KukaPrinterException(
                PrinterErrorCode.IMAGE_TOO_LARGE,
                "Image is too large to decode safely",
            )
        }
        val options = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
            inScaled = false
        }
        return decode(options)
    }

    private fun boundsOptions(): BitmapFactory.Options = BitmapFactory.Options().apply {
        inJustDecodeBounds = true
        inScaled = false
    }

    private fun recycleAll(vararg bitmaps: Bitmap?) {
        val seen = HashSet<Bitmap>(bitmaps.size)
        for (bitmap in bitmaps) {
            if (bitmap != null && seen.add(bitmap)) {
                recycleQuietly(bitmap)
            }
        }
    }

    private fun recycleQuietly(bitmap: Bitmap) {
        if (!bitmap.isRecycled) {
            bitmap.recycle()
        }
    }
}

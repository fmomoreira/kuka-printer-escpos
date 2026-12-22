package com.kukaprinter.escpos.core.image

import android.content.Context
import android.graphics.Bitmap
import com.kukaprinter.escpos.core.cache.ByteBoundedLruCache
import com.kukaprinter.escpos.core.cache.StreamingSha256
import com.kukaprinter.escpos.core.escpos.Base64Payloads
import com.kukaprinter.escpos.core.escpos.EscPosImageEncoder
import com.kukaprinter.escpos.core.escpos.InputValidators
import com.kukaprinter.escpos.core.model.ImageEncodeRequest
import com.kukaprinter.escpos.core.model.ImageProtocol
import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.NormalizedImageOptions
import com.kukaprinter.escpos.core.model.PrinterErrorCode
import java.util.Locale

/**
 * Android image pipeline: bounded Base64 cache, subsampled decode, full-width
 * white canvas, dither, then GS v 0 / ESC * 33. Cache keys are a streaming
 * SHA-256 prefix of the payload plus the normalized options.
 */
class AndroidImagePipeline(
    context: Context,
    private val rasterizer: BitmapRasterizer = BitmapRasterizer(),
    private val cache: ByteBoundedLruCache<String> = ByteBoundedLruCache(DEFAULT_CACHE_BYTES) { value ->
        value.length.toLong()
    },
) : EscPosImagePipeline {
    private val resources = context.applicationContext.resources
    private val packageName = context.applicationContext.packageName

    override fun encodeBase64(imageBase64: String, request: ImageEncodeRequest): String {
        try {
            if (imageBase64.length > InputValidators.MAX_BASE64_CHARS) {
                throw KukaPrinterException(
                    PrinterErrorCode.PAYLOAD_TOO_LARGE,
                    "Base64 image exceeds ${InputValidators.MAX_BASE64_CHARS} characters",
                )
            }
            val cleaned = InputValidators.stripDataUri(imageBase64)
            InputValidators.requireBase64WithinLimit(cleaned, InputValidators.MAX_IMAGE_DECODED_BYTES)
            val options = InputValidators.normalizeImageRequest(request)
            val key = cacheKey("b64:${StreamingSha256.hexPrefix(cleaned)}", options)
            cache.get(key)?.let { return it }
            val bytes = Base64Payloads.decode(cleaned, InputValidators.MAX_IMAGE_DECODED_BYTES)
            val bitmap = rasterizer.decodeBytes(bytes)
            return finish(bitmap, options, key)
        } catch (oom: OutOfMemoryError) {
            throw KukaPrinterException(
                PrinterErrorCode.IMAGE_TOO_LARGE,
                "Image exceeded memory limits",
                oom,
            )
        }
    }

    override fun encodeDrawable(drawableName: String, request: ImageEncodeRequest): String {
        try {
            InputValidators.requireDrawableName(drawableName)
            val options = InputValidators.normalizeImageRequest(request)
            val key = cacheKey("res:$drawableName", options)
            cache.get(key)?.let { return it }
            val resId = resources.getIdentifier(drawableName, "drawable", packageName)
            if (resId == 0) {
                throw KukaPrinterException(
                    PrinterErrorCode.DRAWABLE_NOT_FOUND,
                    "Android drawable '$drawableName' not found.",
                )
            }
            val bitmap = rasterizer.decodeResource(resources, resId)
            return finish(bitmap, options, key)
        } catch (oom: OutOfMemoryError) {
            throw KukaPrinterException(
                PrinterErrorCode.IMAGE_TOO_LARGE,
                "Drawable exceeded memory limits",
                oom,
            )
        }
    }

    override fun clearCache() {
        cache.clear()
    }

    override fun close() {
        cache.clear()
    }

    private fun finish(bitmap: Bitmap, options: NormalizedImageOptions, key: String): String {
        val mono = rasterizer.render(bitmap, options)
        val encoded = when (options.protocol) {
            ImageProtocol.GS_V_0 -> EscPosImageEncoder.encodeGsV0(
                mono.black,
                mono.width,
                mono.height,
                options.stripHeightPx,
            )
            ImageProtocol.ESC_STAR -> EscPosImageEncoder.encodeEscStar24(
                mono.black,
                mono.width,
                mono.height,
            )
        }
        val payload = Base64Payloads.encode(encoded)
        cache.put(key, payload)
        return payload
    }

    private fun cacheKey(id: String, options: NormalizedImageOptions): String {
        val contrast = String.format(Locale.US, "%.4f", options.contrastBoost)
        return listOf(
            id,
            options.maxWidthPx.toString(),
            options.paperWidthPx.toString(),
            options.align.wire(),
            options.dithering.toString(),
            options.cropTransparent.toString(),
            contrast,
            options.protocol.wire(),
            options.stripHeightPx.toString(),
        ).joinToString("|")
    }

    companion object {
        const val DEFAULT_CACHE_BYTES = 4L * 1024L * 1024L
    }
}

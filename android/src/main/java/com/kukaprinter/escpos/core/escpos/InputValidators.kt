package com.kukaprinter.escpos.core.escpos

import com.kukaprinter.escpos.core.model.ImageEncodeRequest
import com.kukaprinter.escpos.core.model.ImageProtocol
import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.NormalizedImageOptions
import com.kukaprinter.escpos.core.model.PrinterErrorCode
import com.kukaprinter.escpos.core.model.TextAlign
import com.kukaprinter.escpos.core.model.WriteConfig
import java.util.Locale

/**
 * Pure input normalization shared by every platform adapter.
 * No Android or React Native types.
 */
object InputValidators {
    const val MIN_PAPER_WIDTH_PX = 192
    const val MAX_PAPER_WIDTH_PX = 640
    const val MIN_TARGET_WIDTH_PX = 64
    const val MIN_STRIP_HEIGHT_PX = 16
    const val MAX_STRIP_HEIGHT_PX = 255
    const val MAX_TARGET_HEIGHT_PX = 2048
    const val MIN_CONTRAST = 0.5
    const val MAX_CONTRAST = 2.5
    const val DEFAULT_CONTRAST = 1.0
    const val MIN_DISCOVERY_MS = 2_000
    const val MAX_DISCOVERY_MS = 15_000
    const val MIN_CHUNK_SIZE = 64
    const val MAX_CHUNK_SIZE = 4_096
    const val MAX_WRITE_DELAY_MS = 200
    const val MAX_BASE64_CHARS = 18 * 1024 * 1024
    const val MAX_IMAGE_DECODED_BYTES = 12 * 1024 * 1024
    const val MAX_WRITE_DECODED_BYTES = 8 * 1024 * 1024

    private val DRAWABLE_NAME = Regex("^[a-z0-9_]+$")
    private val COLON_MAC = Regex("^[0-9A-F]{2}(:[0-9A-F]{2}){5}$")
    private val DASH_MAC = Regex("^[0-9A-F]{2}(-[0-9A-F]{2}){5}$")
    private val BARE_MAC = Regex("^[0-9A-F]{12}$")

    fun normalizeMac(input: String): String {
        val raw = input.trim().uppercase(Locale.US)
        return when {
            COLON_MAC.matches(raw) -> raw
            DASH_MAC.matches(raw) -> raw.replace('-', ':')
            BARE_MAC.matches(raw) -> raw.chunked(2).joinToString(":")
            else -> throw KukaPrinterException(
                PrinterErrorCode.INVALID_MAC,
                "Invalid Bluetooth MAC address",
            )
        }
    }

    fun isValidMac(input: String): Boolean = try {
        normalizeMac(input)
        true
    } catch (_: KukaPrinterException) {
        false
    }

    fun requireDrawableName(name: String) {
        if (!DRAWABLE_NAME.matches(name)) {
            throw KukaPrinterException(
                PrinterErrorCode.INVALID_DRAWABLE_NAME,
                "Drawable resource name must match ^[a-z0-9_]+$",
            )
        }
    }

    fun isValidDrawableName(name: String): Boolean = DRAWABLE_NAME.matches(name)

    fun requireBase64WithinLimit(payload: String, maxDecodedBytes: Int) {
        if (payload.length > MAX_BASE64_CHARS) {
            throw KukaPrinterException(
                PrinterErrorCode.PAYLOAD_TOO_LARGE,
                "Base64 payload exceeds $MAX_BASE64_CHARS characters",
            )
        }
        val estimated = (payload.length.toLong() * 3L) / 4L
        if (estimated > maxDecodedBytes.toLong()) {
            throw KukaPrinterException(
                PrinterErrorCode.PAYLOAD_TOO_LARGE,
                "Decoded payload exceeds $maxDecodedBytes bytes",
            )
        }
    }

    fun stripDataUri(input: String): String {
        val trimmed = input.trim()
        if (!trimmed.startsWith("data:")) return trimmed
        val comma = trimmed.indexOf(',')
        if (comma < 0 || comma + 1 > trimmed.length) return trimmed
        return trimmed.substring(comma + 1).trim()
    }

    fun snapPaperWidth(paperWidthPx: Int): Int {
        val coerced = paperWidthPx.coerceIn(MIN_PAPER_WIDTH_PX, MAX_PAPER_WIDTH_PX)
        return (coerced / 8) * 8
    }

    fun snapTargetWidth(maxWidthPx: Int, paperWidthPx: Int): Int {
        val paper = snapPaperWidth(paperWidthPx)
        val coerced = maxWidthPx.coerceIn(MIN_TARGET_WIDTH_PX, paper)
        return (coerced / 8) * 8
    }

    fun snapStripHeight(stripHeightPx: Int): Int =
        stripHeightPx.coerceIn(MIN_STRIP_HEIGHT_PX, MAX_STRIP_HEIGHT_PX)

    fun snapContrast(contrastBoost: Double): Double {
        if (contrastBoost.isNaN() || contrastBoost.isInfinite()) return DEFAULT_CONTRAST
        return contrastBoost.coerceIn(MIN_CONTRAST, MAX_CONTRAST)
    }

    fun snapDiscoveryDuration(durationMs: Int): Int =
        durationMs.coerceIn(MIN_DISCOVERY_MS, MAX_DISCOVERY_MS)

    fun normalizeWrite(chunkSize: Int, delayMs: Int): WriteConfig = WriteConfig(
        chunkSize = chunkSize.coerceIn(MIN_CHUNK_SIZE, MAX_CHUNK_SIZE),
        delayMs = delayMs.coerceIn(0, MAX_WRITE_DELAY_MS),
    )

    fun targetHeight(sourceWidth: Int, sourceHeight: Int, targetWidth: Int): Int {
        if (sourceWidth <= 0 || sourceHeight <= 0 || targetWidth <= 0) return 1
        val scaled = (sourceHeight.toDouble() * targetWidth.toDouble()) / sourceWidth.toDouble()
        if (scaled.isNaN() || scaled.isInfinite()) return 1
        return scaled.toInt().coerceIn(1, MAX_TARGET_HEIGHT_PX)
    }

    fun normalizeImageRequest(request: ImageEncodeRequest): NormalizedImageOptions {
        val paper = snapPaperWidth(request.paperWidthPx)
        return NormalizedImageOptions(
            maxWidthPx = snapTargetWidth(request.maxWidthPx, paper),
            paperWidthPx = paper,
            align = TextAlign.fromWire(request.align),
            dithering = request.dithering,
            cropTransparent = request.cropTransparent,
            contrastBoost = snapContrast(request.contrastBoost),
            protocol = ImageProtocol.fromWire(request.protocol),
            stripHeightPx = snapStripHeight(request.stripHeightPx),
        )
    }
}

package com.kukaprinter.escpos.core.model

/**
 * Bluetooth device as seen by discovery or the paired-device list.
 * [mac] is always uppercase and colon-separated (`AA:BB:CC:DD:EE:FF`).
 */
data class PrinterDevice(
    val name: String,
    val mac: String,
    val bonded: Boolean,
)

enum class TextAlign {
    LEFT,
    CENTER,
    RIGHT,
    ;

    fun wire(): String = when (this) {
        LEFT -> "left"
        CENTER -> "center"
        RIGHT -> "right"
    }

    companion object {
        fun fromWire(value: String): TextAlign = when (value.lowercase()) {
            "left" -> LEFT
            "right" -> RIGHT
            else -> CENTER
        }
    }
}

enum class ImageProtocol {
    GS_V_0,
    ESC_STAR,
    ;

    fun wire(): String = when (this) {
        GS_V_0 -> "gs_v_0"
        ESC_STAR -> "esc_star"
    }

    companion object {
        fun fromWire(value: String): ImageProtocol = when (value) {
            "esc_star" -> ESC_STAR
            else -> GS_V_0
        }
    }
}

/** Raw image-encode arguments as they arrive from a platform channel. */
data class ImageEncodeRequest(
    val maxWidthPx: Int,
    val paperWidthPx: Int,
    val align: String,
    val dithering: Boolean,
    val cropTransparent: Boolean,
    val contrastBoost: Double,
    val protocol: String,
    val stripHeightPx: Int,
)

/** Image-encode arguments after snapping, clamping, and enum parsing. */
data class NormalizedImageOptions(
    val maxWidthPx: Int,
    val paperWidthPx: Int,
    val align: TextAlign,
    val dithering: Boolean,
    val cropTransparent: Boolean,
    val contrastBoost: Double,
    val protocol: ImageProtocol,
    val stripHeightPx: Int,
)

/** 1-bit raster. `true` means a black thermal dot. Row-major, length >= width * height. */
class MonoImage(
    val width: Int,
    val height: Int,
    val black: BooleanArray,
) {
    init {
        require(width > 0 && height > 0) { "MonoImage dimensions must be positive" }
        require(black.size >= width * height) { "MonoImage buffer is smaller than width * height" }
    }
}

/** Chunk size and inter-chunk delay for a raw Bluetooth write. */
data class WriteConfig(
    val chunkSize: Int,
    val delayMs: Int,
)

enum class PrinterErrorCode(val wire: String) {
    PERMISSION_DENIED("PERMISSION_DENIED"),
    BLUETOOTH_UNAVAILABLE("BLUETOOTH_UNAVAILABLE"),
    BLUETOOTH_DISABLED("BLUETOOTH_DISABLED"),
    INVALID_MAC("INVALID_MAC"),
    CONNECT_FAILED("CONNECT_FAILED"),
    CONNECT_TIMEOUT("CONNECT_TIMEOUT"),
    NOT_CONNECTED("NOT_CONNECTED"),
    WRITE_ERROR("WRITE_ERROR"),
    PAYLOAD_TOO_LARGE("PAYLOAD_TOO_LARGE"),
    INVALID_BASE64("INVALID_BASE64"),
    DECODE_ERROR("DECODE_ERROR"),
    IMAGE_ENCODE_ERROR("IMAGE_ENCODE_ERROR"),
    IMAGE_TOO_LARGE("IMAGE_TOO_LARGE"),
    DRAWABLE_NOT_FOUND("DRAWABLE_NOT_FOUND"),
    INVALID_DRAWABLE_NAME("INVALID_DRAWABLE_NAME"),
    DRAWABLE_ENCODE_ERROR("DRAWABLE_ENCODE_ERROR"),
    CANCELLED("CANCELLED"),
}

/**
 * Structured failure from the printer core. Platform adapters map [code] onto
 * their own error channel (React Native `Promise.reject`, Flutter `PlatformException`, …).
 */
class KukaPrinterException(
    val code: PrinterErrorCode,
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause)

object PrinterErrors {
    fun wrap(throwable: Throwable, fallback: PrinterErrorCode): KukaPrinterException = when (throwable) {
        is KukaPrinterException -> throwable
        is OutOfMemoryError -> KukaPrinterException(
            PrinterErrorCode.IMAGE_TOO_LARGE,
            "Operation exceeded memory limits",
            throwable,
        )
        else -> KukaPrinterException(
            fallback,
            throwable.message ?: fallback.wire,
            throwable,
        )
    }
}

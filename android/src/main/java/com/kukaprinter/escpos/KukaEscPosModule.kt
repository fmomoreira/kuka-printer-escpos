package com.kukaprinter.escpos

import android.content.Intent
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableArray
import com.kukaprinter.escpos.core.KukaEscPosEngine
import com.kukaprinter.escpos.core.KukaPrinterRuntime
import com.kukaprinter.escpos.core.model.ImageEncodeRequest
import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterDevice
import com.kukaprinter.escpos.core.model.PrinterErrorCode

/**
 * Thin React Native adapter. Protocol, transport, and bitmap work live in
 * [KukaEscPosEngine], which has no `com.facebook.react` dependency.
 */
class KukaEscPosModule(
    private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {
    private val engine: KukaEscPosEngine = KukaPrinterRuntime.create(reactContext)

    override fun getName(): String = NAME

    override fun invalidate() {
        engine.close()
        super.invalidate()
    }

    @ReactMethod
    fun isBluetoothEnabled(promise: Promise) {
        promise.resolve(engine.isBluetoothEnabled())
    }

    @ReactMethod
    fun getPairedDevices(promise: Promise) {
        engine.getPairedDevices { result ->
            result.fold(
                onSuccess = { devices -> promise.resolve(toArray(devices)) },
                onFailure = { error ->
                    val printer = error as? KukaPrinterException
                    promise.reject(
                        printer?.code?.wire ?: PrinterErrorCode.PERMISSION_DENIED.wire,
                        error.message,
                        error,
                    )
                },
            )
        }
    }

    @ReactMethod
    fun discoverDevices(durationMs: Int, promise: Promise) {
        engine.discover(durationMs) { result ->
            result.fold(
                onSuccess = { devices -> promise.resolve(toArray(devices)) },
                onFailure = { promise.resolve(Arguments.createArray()) },
            )
        }
    }

    @ReactMethod
    fun openBluetoothSettings(promise: Promise) {
        try {
            val intent = Intent(Settings.ACTION_BLUETOOTH_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun isConnected(promise: Promise) {
        promise.resolve(engine.isConnected())
    }

    @ReactMethod
    fun connect(mac: String, promise: Promise) {
        if (mac.isBlank()) {
            promise.resolve(false)
            return
        }
        if (!engine.hasConnectPermission()) {
            promise.reject(
                PrinterErrorCode.PERMISSION_DENIED.wire,
                "BLUETOOTH_CONNECT permission not granted.",
            )
            return
        }
        engine.connect(mac) { result ->
            promise.resolve(result.getOrDefault(false))
        }
    }

    @ReactMethod
    fun disconnect(promise: Promise) {
        engine.disconnect { result ->
            promise.resolve(result.getOrDefault(true))
        }
    }

    @ReactMethod
    fun writeRawBase64(base64Payload: String, chunkSize: Int, delayMs: Int, promise: Promise) {
        engine.writeRawBase64(base64Payload, chunkSize, delayMs) { result ->
            result.fold(
                onSuccess = { promise.resolve(true) },
                onFailure = { error -> settleWrite(promise, error) },
            )
        }
    }

    @ReactMethod
    fun encodeImageBase64ToEscPos(
        imageBase64: String,
        maxWidthPx: Int,
        paperWidthPx: Int,
        align: String,
        dithering: Boolean,
        cropTransparent: Boolean,
        contrastBoost: Double,
        protocol: String,
        stripHeightPx: Int,
        promise: Promise,
    ) {
        engine.encodeImageBase64(
            imageBase64,
            imageRequest(
                maxWidthPx,
                paperWidthPx,
                align,
                dithering,
                cropTransparent,
                contrastBoost,
                protocol,
                stripHeightPx,
            ),
        ) { result ->
            result.fold(
                onSuccess = { encoded -> promise.resolve(encoded) },
                onFailure = { error -> rejectImage(promise, error, PrinterErrorCode.IMAGE_ENCODE_ERROR.wire) },
            )
        }
    }

    @ReactMethod
    fun encodeDrawableToEscPos(
        drawableName: String,
        maxWidthPx: Int,
        paperWidthPx: Int,
        align: String,
        dithering: Boolean,
        cropTransparent: Boolean,
        contrastBoost: Double,
        protocol: String,
        stripHeightPx: Int,
        promise: Promise,
    ) {
        engine.encodeDrawable(
            drawableName,
            imageRequest(
                maxWidthPx,
                paperWidthPx,
                align,
                dithering,
                cropTransparent,
                contrastBoost,
                protocol,
                stripHeightPx,
            ),
        ) { result ->
            result.fold(
                onSuccess = { encoded -> promise.resolve(encoded) },
                onFailure = { error -> rejectImage(promise, error, PrinterErrorCode.DRAWABLE_ENCODE_ERROR.wire) },
            )
        }
    }

    @ReactMethod
    fun clearImageCache(promise: Promise) {
        engine.clearImageCache {
            promise.resolve(true)
        }
    }

    private fun settleWrite(promise: Promise, error: Throwable) {
        val printer = when (error) {
            is OutOfMemoryError -> KukaPrinterException(
                PrinterErrorCode.PAYLOAD_TOO_LARGE,
                "Payload exceeded memory limits",
                error,
            )
            is KukaPrinterException -> error
            else -> KukaPrinterException(PrinterErrorCode.WRITE_ERROR, error.message ?: "Write failed", error)
        }
        when (printer.code) {
            PrinterErrorCode.INVALID_BASE64 ->
                promise.reject(PrinterErrorCode.WRITE_ERROR.wire, printer.message, printer)
            PrinterErrorCode.PAYLOAD_TOO_LARGE ->
                promise.reject(printer.code.wire, printer.message, printer)
            PrinterErrorCode.NOT_CONNECTED,
            PrinterErrorCode.WRITE_ERROR,
            PrinterErrorCode.CONNECT_FAILED,
            PrinterErrorCode.CONNECT_TIMEOUT,
            PrinterErrorCode.BLUETOOTH_DISABLED,
            PrinterErrorCode.BLUETOOTH_UNAVAILABLE,
            PrinterErrorCode.CANCELLED,
            -> promise.resolve(false)
            else -> promise.reject(PrinterErrorCode.WRITE_ERROR.wire, printer.message, printer)
        }
    }

    private fun rejectImage(promise: Promise, error: Throwable, fallbackCode: String) {
        val printer = when (error) {
            is OutOfMemoryError -> KukaPrinterException(
                PrinterErrorCode.IMAGE_TOO_LARGE,
                "Image exceeded memory limits",
                error,
            )
            is KukaPrinterException -> error
            else -> KukaPrinterException(
                PrinterErrorCode.IMAGE_ENCODE_ERROR,
                error.message ?: fallbackCode,
                error,
            )
        }
        val code = when (printer.code) {
            PrinterErrorCode.DECODE_ERROR -> PrinterErrorCode.DECODE_ERROR.wire
            PrinterErrorCode.DRAWABLE_NOT_FOUND -> PrinterErrorCode.DRAWABLE_NOT_FOUND.wire
            PrinterErrorCode.INVALID_DRAWABLE_NAME -> PrinterErrorCode.INVALID_DRAWABLE_NAME.wire
            PrinterErrorCode.IMAGE_TOO_LARGE -> PrinterErrorCode.IMAGE_TOO_LARGE.wire
            PrinterErrorCode.PAYLOAD_TOO_LARGE -> PrinterErrorCode.PAYLOAD_TOO_LARGE.wire
            else -> fallbackCode
        }
        promise.reject(code, printer.message, printer)
    }

    private fun imageRequest(
        maxWidthPx: Int,
        paperWidthPx: Int,
        align: String,
        dithering: Boolean,
        cropTransparent: Boolean,
        contrastBoost: Double,
        protocol: String,
        stripHeightPx: Int,
    ): ImageEncodeRequest = ImageEncodeRequest(
        maxWidthPx = maxWidthPx,
        paperWidthPx = paperWidthPx,
        align = align,
        dithering = dithering,
        cropTransparent = cropTransparent,
        contrastBoost = contrastBoost,
        protocol = protocol,
        stripHeightPx = stripHeightPx,
    )

    private fun toArray(devices: List<PrinterDevice>): WritableArray {
        val array = Arguments.createArray()
        for (device in devices) {
            val map = Arguments.createMap()
            map.putString("name", device.name)
            map.putString("mac", device.mac)
            map.putBoolean("bonded", device.bonded)
            array.pushMap(map)
        }
        return array
    }

    companion object {
        const val NAME = "KukaEscPos"
    }
}

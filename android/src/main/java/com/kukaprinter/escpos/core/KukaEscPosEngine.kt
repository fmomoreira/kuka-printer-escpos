package com.kukaprinter.escpos.core

import com.kukaprinter.escpos.core.bluetooth.BluetoothDiscoveryService
import com.kukaprinter.escpos.core.bluetooth.BluetoothPermissionChecker
import com.kukaprinter.escpos.core.bluetooth.BluetoothRadio
import com.kukaprinter.escpos.core.bluetooth.BluetoothTransport
import com.kukaprinter.escpos.core.concurrent.daemonExecutor
import com.kukaprinter.escpos.core.escpos.Base64Payloads
import com.kukaprinter.escpos.core.escpos.InputValidators
import com.kukaprinter.escpos.core.image.EscPosImagePipeline
import com.kukaprinter.escpos.core.model.ImageEncodeRequest
import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterDevice
import com.kukaprinter.escpos.core.model.PrinterErrorCode
import com.kukaprinter.escpos.core.model.PrinterErrors
import java.io.Closeable
import java.util.concurrent.ExecutorService
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean

/**
 * React-Native-free facade. Bluetooth I/O and image encoding each have their
 * own single-thread executor, so a stalled connect cannot block dithering and
 * a large decode cannot block the socket.
 *
 * [OutOfMemoryError] is caught inside the image executor. It becomes
 * [PrinterErrorCode.IMAGE_TOO_LARGE] instead of killing the worker thread.
 */
class KukaEscPosEngine(
    private val radio: BluetoothRadio,
    private val permissions: BluetoothPermissionChecker,
    private val transport: BluetoothTransport,
    private val discovery: BluetoothDiscoveryService,
    private val images: EscPosImagePipeline,
    btExecutor: ExecutorService? = null,
    imageExecutor: ExecutorService? = null,
    private val ownsExecutors: Boolean = btExecutor == null && imageExecutor == null,
) : Closeable {
    private val btExecutor: ExecutorService = btExecutor ?: daemonExecutor("kuka-bt")
    private val imageExecutor: ExecutorService = imageExecutor ?: daemonExecutor("kuka-image")
    private val closed = AtomicBoolean(false)

    fun isBluetoothEnabled(): Boolean = radio.isEnabled()

    fun hasConnectPermission(): Boolean = permissions.canConnect()

    fun hasScanPermission(): Boolean = permissions.canScan()

    fun isConnected(): Boolean = try {
        transport.isConnected()
    } catch (_: Exception) {
        false
    }

    fun getPairedDevices(callback: (Result<List<PrinterDevice>>) -> Unit) {
        if (!permissions.canConnect()) {
            callback(Result.success(emptyList()))
            return
        }
        submit(btExecutor, PrinterErrorCode.BLUETOOTH_UNAVAILABLE, callback) {
            try {
                radio.bondedDevices()
            } catch (error: SecurityException) {
                throw KukaPrinterException(
                    PrinterErrorCode.PERMISSION_DENIED,
                    error.message ?: "BLUETOOTH_CONNECT permission not granted.",
                    error,
                )
            }
        }
    }

    fun discover(durationMs: Int, callback: (Result<List<PrinterDevice>>) -> Unit) {
        if (!permissions.canScan() || !permissions.canConnect() || !radio.isEnabled()) {
            callback(Result.success(emptyList()))
            return
        }
        if (closed.get()) {
            callback(Result.success(emptyList()))
            return
        }
        val duration = InputValidators.snapDiscoveryDuration(durationMs).toLong()
        try {
            discovery.start(duration) { devices ->
                callback(Result.success(devices))
            }
        } catch (error: Throwable) {
            callback(Result.failure(PrinterErrors.wrap(error, PrinterErrorCode.BLUETOOTH_UNAVAILABLE)))
        }
    }

    fun connect(mac: String, callback: (Result<Boolean>) -> Unit) {
        submit(btExecutor, PrinterErrorCode.CONNECT_FAILED, callback) {
            transport.connect(mac)
            true
        }
    }

    fun disconnect(callback: (Result<Boolean>) -> Unit) {
        // Close the in-flight socket immediately. Queuing this behind a blocked
        // connect() is what deadlocks a single-thread Bluetooth executor.
        transport.disconnect()
        submit(btExecutor, PrinterErrorCode.CONNECT_FAILED, callback) {
            transport.disconnect()
            true
        }
    }

    fun writeRawBase64(
        payload: String,
        chunkSize: Int,
        delayMs: Int,
        callback: (Result<Boolean>) -> Unit,
    ) {
        submit(btExecutor, PrinterErrorCode.WRITE_ERROR, callback) {
            val bytes = Base64Payloads.decode(payload, InputValidators.MAX_WRITE_DECODED_BYTES)
            if (bytes.isNotEmpty()) {
                transport.write(bytes, InputValidators.normalizeWrite(chunkSize, delayMs))
            }
            true
        }
    }

    fun encodeImageBase64(
        imageBase64: String,
        request: ImageEncodeRequest,
        callback: (Result<String>) -> Unit,
    ) {
        submit(imageExecutor, PrinterErrorCode.IMAGE_ENCODE_ERROR, callback) {
            images.encodeBase64(imageBase64, request)
        }
    }

    fun encodeDrawable(
        drawableName: String,
        request: ImageEncodeRequest,
        callback: (Result<String>) -> Unit,
    ) {
        submit(imageExecutor, PrinterErrorCode.DRAWABLE_ENCODE_ERROR, callback) {
            images.encodeDrawable(drawableName, request)
        }
    }

    fun clearImageCache(callback: (Result<Boolean>) -> Unit) {
        submit(imageExecutor, PrinterErrorCode.IMAGE_ENCODE_ERROR, callback) {
            images.clearCache()
            true
        }
    }

    override fun close() {
        if (!closed.compareAndSet(false, true)) return
        runCatching { discovery.close() }
        runCatching { transport.close() }
        runCatching { images.close() }
        if (ownsExecutors) {
            btExecutor.shutdownNow()
            imageExecutor.shutdownNow()
        }
    }

    private fun <T> submit(
        executor: ExecutorService,
        fallback: PrinterErrorCode,
        callback: (Result<T>) -> Unit,
        block: () -> T,
    ) {
        if (closed.get()) {
            callback(Result.failure(KukaPrinterException(PrinterErrorCode.CANCELLED, "Printer engine is closed")))
            return
        }
        try {
            executor.execute {
                val result = try {
                    Result.success(block())
                } catch (oom: OutOfMemoryError) {
                    Result.failure(
                        KukaPrinterException(
                            PrinterErrorCode.IMAGE_TOO_LARGE,
                            "Operation exceeded memory limits",
                            oom,
                        ),
                    )
                } catch (error: Throwable) {
                    Result.failure(PrinterErrors.wrap(error, fallback))
                }
                callback(result)
            }
        } catch (error: RejectedExecutionException) {
            callback(Result.failure(KukaPrinterException(PrinterErrorCode.CANCELLED, "Printer engine is closed", error)))
        }
    }
}

package com.kukaprinter.escpos

import android.Manifest
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Base64
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import java.security.MessageDigest
import java.util.Collections
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Native Android Bluetooth Classic (SPP/RFCOMM) & ESC/POS 1-bit raster engine
 * for @kuka-printer/escpos.
 *
 * Key guarantees:
 * - Writes exact raw binary bytes without injecting stray '\n' bytes mid-stream.
 * - Connects via standard SPP UUID with automatic insecure RFCOMM fallback.
 * - Renders Base64 / drawable images onto a full 384px (58mm) or 576px (80mm) white canvas
 *   so left/center/right alignment works on 100% of ESC/POS printers.
 * - Supports both GS v 0 (raster bit-image) and ESC * 33 (24-dot double-density bit-image).
 */
class KukaEscPosModule(
    private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "KukaEscPos"
        private const val MAX_CACHE_ENTRIES = 32
        private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    }

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    private val imageCache: MutableMap<String, String> = Collections.synchronizedMap(
        object : LinkedHashMap<String, String>(MAX_CACHE_ENTRIES, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?): Boolean {
                return size > MAX_CACHE_ENTRIES
            }
        },
    )

    @Volatile
    private var bluetoothSocket: BluetoothSocket? = null

    @Volatile
    private var outputStream: OutputStream? = null

    private var activeDiscoveryReceiver: BroadcastReceiver? = null
    private var activeDiscoveryTimeout: Runnable? = null

    override fun getName(): String = NAME

    override fun invalidate() {
        stopActiveDiscovery()
        disconnectSync()
        ioExecutor.shutdownNow()
        super.invalidate()
    }

    @ReactMethod
    fun isBluetoothEnabled(promise: Promise) {
        val adapter = getBluetoothAdapter()
        promise.resolve(adapter?.isEnabled == true)
    }

    @ReactMethod
    fun getPairedDevices(promise: Promise) {
        if (!hasBluetoothConnectPermission()) {
            promise.resolve(Arguments.createArray())
            return
        }
        try {
            val adapter = getBluetoothAdapter()
            val list = Arguments.createArray()
            adapter?.bondedDevices?.forEach { device ->
                val map = Arguments.createMap().apply {
                    putString("name", device.name ?: "")
                    putString("mac", device.address ?: "")
                    putBoolean("bonded", true)
                }
                list.pushMap(map)
            }
            promise.resolve(list)
        } catch (e: SecurityException) {
            promise.reject("PERMISSION_DENIED", e.message, e)
        }
    }

    @ReactMethod
    fun discoverDevices(durationMs: Int, promise: Promise) {
        val safeDuration = durationMs.coerceIn(2000, 15000).toLong()
        mainHandler.post {
            startBluetoothDiscovery(safeDuration, promise)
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
        val connected = try {
            bluetoothSocket?.isConnected == true && outputStream != null
        } catch (_: Exception) {
            false
        }
        promise.resolve(connected)
    }

    @ReactMethod
    fun connect(mac: String, promise: Promise) {
        if (mac.isBlank()) {
            promise.resolve(false)
            return
        }
        if (!hasBluetoothConnectPermission()) {
            promise.reject("PERMISSION_DENIED", "BLUETOOTH_CONNECT permission not granted.")
            return
        }

        ioExecutor.execute {
            val ok = connectSync(mac.trim())
            promise.resolve(ok)
        }
    }

    @ReactMethod
    fun disconnect(promise: Promise) {
        ioExecutor.execute {
            disconnectSync()
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun writeRawBase64(base64Payload: String, chunkSize: Int, delayMs: Int, promise: Promise) {
        val safeChunk = chunkSize.coerceIn(64, 4096)
        val safeDelay = delayMs.coerceIn(0, 200)

        ioExecutor.execute {
            try {
                val data = Base64.decode(base64Payload, Base64.DEFAULT)
                if (data.isEmpty()) {
                    promise.resolve(true)
                    return@execute
                }
                val ok = writeRawBytesSync(data, safeChunk, safeDelay)
                promise.resolve(ok)
            } catch (e: Exception) {
                promise.reject("WRITE_ERROR", e.message, e)
            }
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
        ioExecutor.execute {
            try {
                val cleaned = stripDataUriPrefix(imageBase64)
                val cacheKey = buildCacheKey(
                    "b64:${sha256Short(cleaned)}",
                    maxWidthPx,
                    paperWidthPx,
                    align,
                    dithering,
                    cropTransparent,
                    contrastBoost,
                    protocol,
                    stripHeightPx,
                )
                imageCache[cacheKey]?.let { cached ->
                    promise.resolve(cached)
                    return@execute
                }

                val rawBytes = Base64.decode(cleaned, Base64.DEFAULT)
                val bitmap = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size)
                if (bitmap == null) {
                    promise.reject("DECODE_ERROR", "Unable to decode Base64 image.")
                    return@execute
                }

                val encoded = encodeBitmapToEscPosBase64(
                    rawBitmap = bitmap,
                    maxWidthPx = maxWidthPx,
                    paperWidthPx = paperWidthPx,
                    align = align,
                    dithering = dithering,
                    cropTransparent = cropTransparent,
                    contrastBoost = contrastBoost,
                    protocol = protocol,
                    stripHeightPx = stripHeightPx,
                )
                imageCache[cacheKey] = encoded
                promise.resolve(encoded)
            } catch (e: Exception) {
                promise.reject("IMAGE_ENCODE_ERROR", e.message, e)
            }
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
        ioExecutor.execute {
            try {
                val cacheKey = buildCacheKey(
                    "res:$drawableName",
                    maxWidthPx,
                    paperWidthPx,
                    align,
                    dithering,
                    cropTransparent,
                    contrastBoost,
                    protocol,
                    stripHeightPx,
                )
                imageCache[cacheKey]?.let { cached ->
                    promise.resolve(cached)
                    return@execute
                }

                val resId = reactContext.resources.getIdentifier(
                    drawableName,
                    "drawable",
                    reactContext.packageName,
                )
                if (resId == 0) {
                    promise.reject("DRAWABLE_NOT_FOUND", "Android drawable '$drawableName' not found.")
                    return@execute
                }

                val opts = BitmapFactory.Options().apply { inScaled = false }
                val bitmap = BitmapFactory.decodeResource(reactContext.resources, resId, opts)
                if (bitmap == null) {
                    promise.reject("DECODE_ERROR", "Unable to decode drawable '$drawableName'.")
                    return@execute
                }

                val encoded = encodeBitmapToEscPosBase64(
                    rawBitmap = bitmap,
                    maxWidthPx = maxWidthPx,
                    paperWidthPx = paperWidthPx,
                    align = align,
                    dithering = dithering,
                    cropTransparent = cropTransparent,
                    contrastBoost = contrastBoost,
                    protocol = protocol,
                    stripHeightPx = stripHeightPx,
                )
                imageCache[cacheKey] = encoded
                promise.resolve(encoded)
            } catch (e: Exception) {
                promise.reject("DRAWABLE_ENCODE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun clearImageCache(promise: Promise) {
        imageCache.clear()
        promise.resolve(true)
    }

    private fun encodeBitmapToEscPosBase64(
        rawBitmap: Bitmap,
        maxWidthPx: Int,
        paperWidthPx: Int,
        align: String,
        dithering: Boolean,
        cropTransparent: Boolean,
        contrastBoost: Double,
        protocol: String,
        stripHeightPx: Int,
    ): String {
        val safePaperW = ((paperWidthPx.coerceIn(192, 640)) / 8) * 8
        val safeTargetW = ((maxWidthPx.coerceIn(64, safePaperW)) / 8) * 8
        val safeStrip = stripHeightPx.coerceIn(16, 255)
        val safeContrast = contrastBoost.coerceIn(0.5, 2.5)

        val working = if (cropTransparent) cropTransparentMargins(rawBitmap) else rawBitmap
        if (working !== rawBitmap) rawBitmap.recycle()

        val targetHeight = ((working.height.toDouble() * safeTargetW) / working.width)
            .toInt()
            .coerceIn(1, 2048)

        // Draw onto a full paper-width white canvas so alignment (left/center/right)
        // is guaranteed even on printers that ignore ESC a 1 for raster graphics.
        val canvasBitmap = Bitmap.createBitmap(safePaperW, targetHeight, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(canvasBitmap)
        canvas.drawColor(Color.WHITE)

        val scaled = Bitmap.createScaledBitmap(working, safeTargetW, targetHeight, true)
        val leftOffset = when (align) {
            "left" -> 0f
            "right" -> (safePaperW - safeTargetW).toFloat()
            else -> (safePaperW - safeTargetW) / 2f
        }
        canvas.drawBitmap(scaled, leftOffset, 0f, null)

        if (scaled !== working) scaled.recycle()
        working.recycle()

        val monoPixels = if (dithering) {
            floydSteinbergToMono(canvasBitmap, safeContrast)
        } else {
            thresholdToMono(canvasBitmap, safeContrast)
        }

        val w = canvasBitmap.width
        val h = canvasBitmap.height
        canvasBitmap.recycle()

        val escPosBytes = if (protocol == "esc_star") {
            encodeEscStar24(monoPixels, w, h)
        } else {
            encodeGsV0(monoPixels, w, h, safeStrip)
        }

        return Base64.encodeToString(escPosBytes, Base64.NO_WRAP)
    }

    private fun stripDataUriPrefix(input: String): String {
        val trimmed = input.trim()
        val comma = trimmed.indexOf(',')
        return if (trimmed.startsWith("data:") && comma != -1) {
            trimmed.substring(comma + 1)
        } else {
            trimmed
        }
    }

    private fun sha256Short(value: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(value.toByteArray())
        return digest.take(12).joinToString("") { "%02x".format(it) }
    }

    private fun buildCacheKey(
        id: String,
        maxWidthPx: Int,
        paperWidthPx: Int,
        align: String,
        dithering: Boolean,
        cropTransparent: Boolean,
        contrastBoost: Double,
        protocol: String,
        stripHeightPx: Int,
    ): String {
        return "$id|$maxWidthPx|$paperWidthPx|$align|$dithering|$cropTransparent|$contrastBoost|$protocol|$stripHeightPx"
    }

    private fun getBluetoothAdapter(): BluetoothAdapter? {
        val manager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return manager?.adapter
    }

    private fun hasBluetoothConnectPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(
                reactContext,
                Manifest.permission.BLUETOOTH_CONNECT,
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun hasBluetoothScanPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(
                reactContext,
                Manifest.permission.BLUETOOTH_SCAN,
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            ContextCompat.checkSelfPermission(
                reactContext,
                Manifest.permission.ACCESS_FINE_LOCATION,
            ) == PackageManager.PERMISSION_GRANTED
        }
    }

    private fun startBluetoothDiscovery(durationMs: Long, promise: Promise) {
        val adapter = getBluetoothAdapter()
        if (adapter == null || !adapter.isEnabled || !hasBluetoothScanPermission() || !hasBluetoothConnectPermission()) {
            promise.resolve(Arguments.createArray())
            return
        }

        stopActiveDiscovery()

        val found = linkedMapOf<String, Triple<String, String, Boolean>>()
        var replied = false

        fun finishDiscovery() {
            if (replied) return
            replied = true
            stopActiveDiscovery()
            val arr = Arguments.createArray()
            found.values.forEach { (name, mac, bonded) ->
                val map = Arguments.createMap().apply {
                    putString("name", name)
                    putString("mac", mac)
                    putBoolean("bonded", bonded)
                }
                arr.pushMap(map)
            }
            promise.resolve(arr)
        }

        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                when (intent?.action) {
                    BluetoothDevice.ACTION_FOUND -> {
                        val device: BluetoothDevice? =
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                intent.getParcelableExtra(
                                    BluetoothDevice.EXTRA_DEVICE,
                                    BluetoothDevice::class.java,
                                )
                            } else {
                                @Suppress("DEPRECATION")
                                intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
                            }
                        if (device != null) {
                            try {
                                val mac = device.address ?: return
                                val name = device.name ?: ""
                                val bonded = device.bondState == BluetoothDevice.BOND_BONDED
                                if (name.isNotEmpty() || !found.containsKey(mac)) {
                                    found[mac] = Triple(name, mac, bonded)
                                }
                            } catch (_: SecurityException) {
                            }
                        }
                    }

                    BluetoothAdapter.ACTION_DISCOVERY_FINISHED -> finishDiscovery()
                }
            }
        }

        val filter = IntentFilter().apply {
            addAction(BluetoothDevice.ACTION_FOUND)
            addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED)
        }

        activeDiscoveryReceiver = receiver
        ContextCompat.registerReceiver(
            reactContext,
            receiver,
            filter,
            ContextCompat.RECEIVER_EXPORTED,
        )

        val timeoutRunnable = Runnable { finishDiscovery() }
        activeDiscoveryTimeout = timeoutRunnable
        mainHandler.postDelayed(timeoutRunnable, durationMs)

        try {
            if (adapter.isDiscovering) {
                adapter.cancelDiscovery()
            }
            if (!adapter.startDiscovery()) {
                finishDiscovery()
            }
        } catch (_: SecurityException) {
            finishDiscovery()
        }
    }

    private fun stopActiveDiscovery() {
        activeDiscoveryTimeout?.let { mainHandler.removeCallbacks(it) }
        activeDiscoveryTimeout = null

        activeDiscoveryReceiver?.let { receiver ->
            try {
                reactContext.unregisterReceiver(receiver)
            } catch (_: Exception) {
            }
        }
        activeDiscoveryReceiver = null

        try {
            val adapter = getBluetoothAdapter()
            if (adapter != null && adapter.isDiscovering) {
                adapter.cancelDiscovery()
            }
        } catch (_: SecurityException) {
        }
    }

    private fun connectSync(mac: String): Boolean {
        disconnectSync()
        val adapter = getBluetoothAdapter() ?: return false
        if (!adapter.isEnabled) return false

        return try {
            val device = adapter.getRemoteDevice(mac)
            try {
                if (adapter.isDiscovering) {
                    adapter.cancelDiscovery()
                }
            } catch (_: SecurityException) {
            }

            var socket: BluetoothSocket? = null
            try {
                socket = device.createRfcommSocketToServiceRecord(SPP_UUID)
                socket.connect()
            } catch (_: Exception) {
                try {
                    socket?.close()
                } catch (_: Exception) {
                }
                socket = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID)
                socket.connect()
            }

            if (socket != null && socket.isConnected) {
                bluetoothSocket = socket
                outputStream = socket.outputStream
                true
            } else {
                disconnectSync()
                false
            }
        } catch (_: Exception) {
            disconnectSync()
            false
        }
    }

    private fun writeRawBytesSync(data: ByteArray, chunkSize: Int, delayMs: Int): Boolean {
        val stream = outputStream ?: return false
        val socket = bluetoothSocket ?: return false
        if (!socket.isConnected) {
            disconnectSync()
            return false
        }

        return try {
            var offset = 0
            while (offset < data.size) {
                val len = minOf(chunkSize, data.size - offset)
                stream.write(data, offset, len)
                stream.flush()
                offset += len
                if (offset < data.size && delayMs > 0) {
                    Thread.sleep(delayMs.toLong())
                }
            }
            true
        } catch (_: IOException) {
            disconnectSync()
            false
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        }
    }

    private fun disconnectSync() {
        try {
            outputStream?.close()
        } catch (_: Exception) {
        }
        try {
            bluetoothSocket?.close()
        } catch (_: Exception) {
        }
        outputStream = null
        bluetoothSocket = null
    }

    private fun cropTransparentMargins(src: Bitmap): Bitmap {
        val w = src.width
        val h = src.height
        val pixels = IntArray(w * h)
        src.getPixels(pixels, 0, w, 0, 0, w, h)

        var minX = w
        var minY = h
        var maxX = -1
        var maxY = -1

        for (y in 0 until h) {
            val rowOffset = y * w
            for (x in 0 until w) {
                val alpha = (pixels[rowOffset + x] ushr 24) and 0xFF
                if (alpha > 16) {
                    if (x < minX) minX = x
                    if (x > maxX) maxX = x
                    if (y < minY) minY = y
                    if (y > maxY) maxY = y
                }
            }
        }

        if (maxX < minX || maxY < minY) return src
        val cropW = (maxX - minX + 1).coerceAtLeast(1)
        val cropH = (maxY - minY + 1).coerceAtLeast(1)
        if (cropW == w && cropH == h) return src
        return Bitmap.createBitmap(src, minX, minY, cropW, cropH)
    }

    private fun floydSteinbergToMono(bitmap: Bitmap, contrastBoost: Double): BooleanArray {
        val w = bitmap.width
        val h = bitmap.height
        val pixels = IntArray(w * h)
        bitmap.getPixels(pixels, 0, w, 0, 0, w, h)

        val lum = DoubleArray(w * h)
        for (i in pixels.indices) {
            val c = pixels[i]
            val r = (c shr 16) and 0xFF
            val g = (c shr 8) and 0xFF
            val b = c and 0xFF
            val rawLum = 0.299 * r + 0.587 * g + 0.114 * b
            lum[i] = ((rawLum - 128.0) * contrastBoost + 128.0).coerceIn(0.0, 255.0)
        }

        val mono = BooleanArray(w * h)
        for (y in 0 until h) {
            for (x in 0 until w) {
                val idx = y * w + x
                val oldVal = lum[idx]
                val isBlack = oldVal < 128.0
                val newVal = if (isBlack) 0.0 else 255.0
                val err = oldVal - newVal
                mono[idx] = isBlack

                if (x + 1 < w) {
                    lum[idx + 1] = (lum[idx + 1] + err * 7.0 / 16.0).coerceIn(0.0, 255.0)
                }
                if (y + 1 < h) {
                    if (x - 1 >= 0) {
                        val i1 = (y + 1) * w + (x - 1)
                        lum[i1] = (lum[i1] + err * 3.0 / 16.0).coerceIn(0.0, 255.0)
                    }
                    val i2 = (y + 1) * w + x
                    lum[i2] = (lum[i2] + err * 5.0 / 16.0).coerceIn(0.0, 255.0)
                    if (x + 1 < w) {
                        val i3 = (y + 1) * w + (x + 1)
                        lum[i3] = (lum[i3] + err * 1.0 / 16.0).coerceIn(0.0, 255.0)
                    }
                }
            }
        }
        return mono
    }

    private fun thresholdToMono(bitmap: Bitmap, contrastBoost: Double): BooleanArray {
        val w = bitmap.width
        val h = bitmap.height
        val pixels = IntArray(w * h)
        bitmap.getPixels(pixels, 0, w, 0, 0, w, h)

        val mono = BooleanArray(w * h)
        for (i in pixels.indices) {
            val c = pixels[i]
            val r = (c shr 16) and 0xFF
            val g = (c shr 8) and 0xFF
            val b = c and 0xFF
            val rawLum = 0.299 * r + 0.587 * g + 0.114 * b
            val adjusted = ((rawLum - 128.0) * contrastBoost + 128.0).coerceIn(0.0, 255.0)
            mono[i] = adjusted < 145.0
        }
        return mono
    }

    private fun encodeGsV0(mono: BooleanArray, width: Int, height: Int, stripHeightPx: Int): ByteArray {
        val widthBytes = (width + 7) / 8
        val xL = widthBytes and 0xFF
        val xH = (widthBytes shr 8) and 0xFF
        val out = ByteArrayOutputStream()

        // ESC a 0 (left — alignment is already baked into the full paper-width canvas) + ESC 3 0
        out.write(byteArrayOf(0x1B, 0x61, 0x00, 0x1B, 0x33, 0x00))

        var startY = 0
        while (startY < height) {
            val stripH = minOf(stripHeightPx, height - startY)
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

            for (y in startY until (startY + stripH)) {
                val rowOffset = y * width
                for (byteX in 0 until widthBytes) {
                    var b = 0
                    for (bit in 0 until 8) {
                        val x = byteX * 8 + bit
                        if (x < width && mono[rowOffset + x]) {
                            b = b or (0x80 shr bit)
                        }
                    }
                    out.write(b)
                }
            }
            startY += stripH
        }

        // Restore default line spacing (ESC 2) + LF
        out.write(byteArrayOf(0x1B, 0x32, 0x0A))
        return out.toByteArray()
    }

    private fun encodeEscStar24(mono: BooleanArray, width: Int, height: Int): ByteArray {
        val nL = width and 0xFF
        val nH = (width shr 8) and 0xFF
        val out = ByteArrayOutputStream()

        // ESC a 0 + ESC 3 24 (exact 24-dot line spacing so bands stitch seamlessly)
        out.write(byteArrayOf(0x1B, 0x61, 0x00, 0x1B, 0x33, 24))

        var bandY = 0
        while (bandY < height) {
            out.write(byteArrayOf(0x1B, 0x2A, 33, nL.toByte(), nH.toByte()))
            for (x in 0 until width) {
                for (k in 0 until 3) {
                    var slice = 0
                    for (bit in 0 until 8) {
                        val y = bandY + k * 8 + bit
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
}

package com.kukaprinter.escpos.core.bluetooth

import com.kukaprinter.escpos.core.concurrent.daemonExecutor
import com.kukaprinter.escpos.core.concurrent.daemonScheduler
import com.kukaprinter.escpos.core.model.PrinterDevice
import java.io.Closeable
import java.util.concurrent.Executor
import java.util.concurrent.ExecutorService
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

fun interface DiscoveryCallback {
    fun onResult(devices: List<PrinterDevice>)
}

interface ScanListener {
    fun onFound(device: PrinterDevice)
    fun onFinished()
}

/**
 * Platform scanner. [start] / [stop] perform the blocking Bluetooth IPC and
 * must be called off the main thread. [stop] cancels the radio scan; it must
 * not itself invoke [ScanListener].
 */
interface BluetoothScanner {
    val isEnabled: Boolean
    fun start(listener: ScanListener)
    fun stop()
    fun close() {}
}

/**
 * Discovery session that always settles the previous callback.
 *
 * Starting a new scan or calling [close] resolves the in-flight callback with
 * whatever has been found so far. The React Native (or Flutter) promise is
 * therefore never left pending. Radio IPC is posted to [ipcExecutor].
 */
class BluetoothDiscoveryService(
    private val scanner: BluetoothScanner,
    private val ipcExecutor: ExecutorService = daemonExecutor("kuka-bt-scan"),
    private val callbackExecutor: Executor = Executor { command -> command.run() },
    private val scheduler: ScheduledExecutorService = daemonScheduler("kuka-bt-scan-timer"),
    private val ownsExecutors: Boolean = true,
) : Closeable {
    private val lock = Any()
    private var active: ActiveScan? = null
    private val closed = AtomicBoolean(false)

    fun start(durationMs: Long, callback: DiscoveryCallback) {
        if (closed.get()) {
            callbackExecutor.execute { callback.onResult(emptyList()) }
            return
        }
        val scan = ActiveScan(callback)
        val previous: ActiveScan?
        synchronized(lock) {
            previous = active
            active = scan
        }
        if (previous != null) {
            settle(previous)
        }
        try {
            ipcExecutor.execute { runScan(scan, durationMs) }
        } catch (_: RuntimeException) {
            settle(scan)
        }
    }

    override fun close() {
        if (!closed.compareAndSet(false, true)) return
        val previous: ActiveScan?
        synchronized(lock) {
            previous = active
            active = null
        }
        if (previous != null) {
            settle(previous)
        }
        runCatching { ipcExecutor.execute { runCatching { scanner.stop() } } }
        runCatching { scanner.close() }
        if (ownsExecutors) {
            ipcExecutor.shutdown()
            scheduler.shutdown()
        }
    }

    private fun runScan(scan: ActiveScan, durationMs: Long) {
        if (!isCurrent(scan)) return
        runCatching { scanner.stop() }
        if (!isCurrent(scan)) return
        if (!scanner.isEnabled) {
            settle(scan)
            return
        }
        try {
            scanner.start(object : ScanListener {
                override fun onFound(device: PrinterDevice) = offer(scan, device)
                override fun onFinished() = settle(scan)
            })
        } catch (_: Throwable) {
            settle(scan)
            return
        }
        if (!isCurrent(scan)) {
            runCatching { scanner.stop() }
            return
        }
        val timeout = scheduler.schedule(
            { settle(scan) },
            durationMs.coerceIn(1L, 60_000L),
            TimeUnit.MILLISECONDS,
        )
        synchronized(lock) {
            if (scan.settled) timeout.cancel(false) else scan.timeout = timeout
        }
    }

    private fun isCurrent(scan: ActiveScan): Boolean = synchronized(lock) {
        active === scan && !scan.settled && !closed.get()
    }

    private fun offer(scan: ActiveScan, device: PrinterDevice) {
        if (device.mac.isBlank()) return
        synchronized(lock) {
            if (scan.settled || active !== scan) return
            val existing = scan.found[device.mac]
            if (existing == null || device.name.isNotEmpty()) {
                scan.found[device.mac] = device
            }
        }
    }

    private fun settle(scan: ActiveScan) {
        val devices = synchronized(lock) {
            if (scan.settled) return
            scan.settled = true
            scan.timeout?.cancel(false)
            scan.timeout = null
            if (active === scan) active = null
            scan.found.values.toList()
        }
        callbackExecutor.execute { scan.callback.onResult(devices) }
        runCatching { ipcExecutor.execute { runCatching { scanner.stop() } } }
    }

    private class ActiveScan(val callback: DiscoveryCallback) {
        val found: LinkedHashMap<String, PrinterDevice> = LinkedHashMap()
        var settled: Boolean = false
        var timeout: ScheduledFuture<*>? = null
    }
}

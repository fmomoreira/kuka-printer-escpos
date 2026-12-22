package com.kukaprinter.escpos.core.bluetooth

import com.kukaprinter.escpos.core.escpos.InputValidators
import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterErrorCode
import com.kukaprinter.escpos.core.model.WriteConfig
import java.io.IOException
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/**
 * Bluetooth Classic SPP/RFCOMM transport.
 *
 * `socket.connect()` runs on [attemptExecutor], not on the caller. [disconnect]
 * closes the in-flight socket from any thread, which unblocks `connect()` so a
 * dead printer cannot deadlock a later disconnect. When [allowInsecureFallback]
 * is true (the default, matching existing printers such as MTP-II and PT-210),
 * a failed secure handshake is retried once with insecure RFCOMM.
 */
class SppBluetoothTransport(
    private val connector: SppConnector,
    private val allowInsecureFallback: Boolean = true,
    connectTimeoutMs: Long = DEFAULT_CONNECT_TIMEOUT_MS,
    attemptExecutor: ExecutorService? = null,
    private val writer: ChunkedByteWriter = ChunkedByteWriter(),
) : BluetoothTransport {
    private val timeoutMs = connectTimeoutMs.coerceAtLeast(1L)
    private val ownsExecutor = attemptExecutor == null
    private val attemptExecutor: ExecutorService = attemptExecutor ?: Executors.newCachedThreadPool { runnable ->
        Thread(runnable, "kuka-bt-connect").apply { isDaemon = true }
    }

    private val sessionLock = Any()
    private val connectionEpoch = AtomicInteger()
    private val connectingSession = AtomicReference<RfcommSession?>(null)
    private val activeSession = AtomicReference<RfcommSession?>(null)

    @Volatile
    override var state: TransportState = TransportState.IDLE
        private set

    override fun isConnected(): Boolean {
        val session = activeSession.get() ?: return false
        return try {
            session.isConnected
        } catch (_: Exception) {
            false
        }
    }

    override fun connect(mac: String) {
        val normalized = InputValidators.normalizeMac(mac)
        val (epoch, stale) = beginAttempt()
        stale.forEach { session -> runCatching { session.close() } }

        var lastError: KukaPrinterException? = null
        val secureModes = if (allowInsecureFallback) listOf(true, false) else listOf(true)
        try {
            for (secure in secureModes) {
                if (connectionEpoch.get() != epoch) {
                    throw cancelled()
                }
                val session = try {
                    connector.open(normalized, secure)
                } catch (error: KukaPrinterException) {
                    throw error
                } catch (error: Throwable) {
                    lastError = KukaPrinterException(
                        PrinterErrorCode.CONNECT_FAILED,
                        error.message ?: "Unable to open RFCOMM socket",
                        error,
                    )
                    continue
                }
                try {
                    connectSession(session, epoch)
                    return
                } catch (error: KukaPrinterException) {
                    if (!isRetryable(error.code)) throw error
                    lastError = error
                }
            }
            throw lastError ?: KukaPrinterException(
                PrinterErrorCode.CONNECT_FAILED,
                "Unable to connect to $normalized",
            )
        } catch (error: KukaPrinterException) {
            markDisconnected(epoch)
            throw error
        }
    }

    override fun disconnect() {
        val stale = synchronized(sessionLock) {
            connectionEpoch.incrementAndGet()
            state = TransportState.DISCONNECTED
            takeSessionsLocked()
        }
        stale.forEach { session -> runCatching { session.close() } }
    }

    override fun write(data: ByteArray, config: WriteConfig) {
        if (data.isEmpty()) return
        val session = activeSession.get()
        if (session == null || !session.isConnected) {
            throw KukaPrinterException(PrinterErrorCode.NOT_CONNECTED, "Printer is not connected")
        }
        val normalized = InputValidators.normalizeWrite(config.chunkSize, config.delayMs)
        try {
            writer.write(session.output, data, normalized)
        } catch (error: IOException) {
            disconnect()
            throw KukaPrinterException(
                PrinterErrorCode.WRITE_ERROR,
                error.message ?: "Write failed",
                error,
            )
        } catch (error: InterruptedException) {
            Thread.currentThread().interrupt()
            throw KukaPrinterException(PrinterErrorCode.WRITE_ERROR, "Write interrupted", error)
        }
    }

    override fun close() {
        disconnect()
        if (ownsExecutor) {
            attemptExecutor.shutdownNow()
        }
    }

    private fun connectSession(session: RfcommSession, epoch: Int) {
        synchronized(sessionLock) {
            if (connectionEpoch.get() != epoch) {
                runCatching { session.close() }
                throw cancelled()
            }
            connectingSession.set(session)
        }
        try {
            awaitConnected(session, epoch)
            synchronized(sessionLock) {
                if (connectionEpoch.get() != epoch) {
                    throw cancelled()
                }
                connectingSession.compareAndSet(session, null)
                activeSession.set(session)
                state = TransportState.CONNECTED
            }
        } catch (error: KukaPrinterException) {
            synchronized(sessionLock) {
                connectingSession.compareAndSet(session, null)
                if (activeSession.get() === session) {
                    activeSession.set(null)
                }
            }
            runCatching { session.close() }
            throw error
        }
    }

    private fun awaitConnected(session: RfcommSession, epoch: Int) {
        val future: Future<*> = try {
            attemptExecutor.submit(Callable {
                session.connect()
                null
            })
        } catch (error: RejectedExecutionException) {
            throw KukaPrinterException(PrinterErrorCode.CANCELLED, "Connect executor is closed", error)
        }
        try {
            future.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (error: TimeoutException) {
            runCatching { session.close() }
            future.cancel(true)
            if (connectionEpoch.get() != epoch) throw cancelled()
            throw KukaPrinterException(
                PrinterErrorCode.CONNECT_TIMEOUT,
                "Bluetooth connect timed out after ${timeoutMs}ms",
                error,
            )
        } catch (error: ExecutionException) {
            runCatching { session.close() }
            future.cancel(true)
            if (connectionEpoch.get() != epoch) throw cancelled()
            val cause = error.cause
            throw KukaPrinterException(
                PrinterErrorCode.CONNECT_FAILED,
                cause?.message ?: "Bluetooth connect failed",
                cause,
            )
        } catch (error: InterruptedException) {
            runCatching { session.close() }
            future.cancel(true)
            Thread.currentThread().interrupt()
            throw KukaPrinterException(PrinterErrorCode.CANCELLED, "Connect interrupted", error)
        }
        if (connectionEpoch.get() != epoch) {
            throw cancelled()
        }
        if (!session.isConnected) {
            throw KukaPrinterException(PrinterErrorCode.CONNECT_FAILED, "Socket did not connect")
        }
    }

    private fun beginAttempt(): Pair<Int, List<RfcommSession>> = synchronized(sessionLock) {
        val epoch = connectionEpoch.incrementAndGet()
        val stale = takeSessionsLocked()
        state = TransportState.CONNECTING
        epoch to stale
    }

    private fun takeSessionsLocked(): List<RfcommSession> = listOfNotNull(
        connectingSession.getAndSet(null),
        activeSession.getAndSet(null),
    )

    private fun markDisconnected(epoch: Int) {
        synchronized(sessionLock) {
            if (connectionEpoch.get() == epoch && state == TransportState.CONNECTING) {
                state = TransportState.DISCONNECTED
            }
        }
    }

    private fun isRetryable(code: PrinterErrorCode): Boolean = when (code) {
        PrinterErrorCode.CONNECT_FAILED,
        PrinterErrorCode.CONNECT_TIMEOUT,
        -> true
        else -> false
    }

    private fun cancelled(): KukaPrinterException =
        KukaPrinterException(PrinterErrorCode.CANCELLED, "Connect cancelled")

    companion object {
        const val DEFAULT_CONNECT_TIMEOUT_MS = 12_000L
    }
}

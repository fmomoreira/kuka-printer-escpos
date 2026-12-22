package com.kukaprinter.escpos.core.bluetooth

import com.kukaprinter.escpos.core.concurrent.daemonScheduler
import com.kukaprinter.escpos.core.model.PrinterDevice
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit

class BluetoothDiscoveryServiceTest {
    private val direct = Executor { command -> command.run() }
    private val scheduler = daemonScheduler("kuka-discovery-test")
    private val scanner = FakeScanner()
    private val service = BluetoothDiscoveryService(
        scanner = scanner,
        ipcExecutor = DirectExecutorService(direct),
        callbackExecutor = direct,
        scheduler = scheduler,
        ownsExecutors = false,
    )

    @After
    fun tearDown() {
        service.close()
        scheduler.shutdownNow()
    }

    @Test
    fun startingANewScanSettlesThePreviousCallbackOnce() {
        val first = mutableListOf<List<PrinterDevice>>()
        val second = mutableListOf<List<PrinterDevice>>()
        service.start(10_000) { first.add(it) }
        scanner.emit(PrinterDevice("Alpha", MAC_A, bonded = false))
        service.start(10_000) { second.add(it) }

        assertEquals(1, first.size)
        assertEquals("Alpha", first[0].single().name)
        assertEquals(0, second.size)

        scanner.emit(PrinterDevice("Beta", MAC_B, bonded = true))
        scanner.emit(PrinterDevice("", MAC_B, bonded = true))
        scanner.finish()

        assertEquals(1, first.size)
        assertEquals(1, second.size)
        assertEquals("Beta", second[0].single().name)
        assertEquals(MAC_B, second[0].single().mac)
        assertTrue(second[0].single().bonded)
    }

    @Test
    fun closeSettlesAnInFlightScanAndFurtherEventsDoNotResolveAgain() {
        val results = mutableListOf<List<PrinterDevice>>()
        service.start(10_000) { results.add(it) }
        scanner.emit(PrinterDevice("Alpha", MAC_A, bonded = false))
        val inFlight = scanner.listener
        service.close()
        assertEquals(1, results.size)
        assertEquals(MAC_A, results[0].single().mac)
        inFlight?.onFinished()
        assertEquals(1, results.size)
        service.close()
        assertEquals(1, results.size)
    }

    @Test
    fun timeoutSettlesWhenTheRadioNeverFinishes() {
        val latch = CountDownLatch(1)
        var delivered = -1
        service.start(80) { devices ->
            delivered = devices.size
            latch.countDown()
        }
        assertTrue(latch.await(2, TimeUnit.SECONDS))
        assertEquals(0, delivered)
    }

    private class FakeScanner : BluetoothScanner {
        var listener: ScanListener? = null
        override val isEnabled: Boolean = true

        override fun start(listener: ScanListener) {
            this.listener = listener
        }

        override fun stop() {
            listener = null
        }

        fun emit(device: PrinterDevice) {
            listener?.onFound(device)
        }

        fun finish() {
            listener?.onFinished()
        }
    }

    /**
     * Runs tasks inline but still implements [java.util.concurrent.ExecutorService]
     * enough for the discovery service to queue stop/start work.
     */
    private class DirectExecutorService(
        private val delegate: Executor,
    ) : java.util.concurrent.AbstractExecutorService() {
        @Volatile
        private var stopped = false

        override fun execute(command: Runnable) {
            if (!stopped) delegate.execute(command)
        }

        override fun shutdown() {
            stopped = true
        }

        override fun shutdownNow(): MutableList<Runnable> {
            stopped = true
            return mutableListOf()
        }

        override fun isShutdown(): Boolean = stopped
        override fun isTerminated(): Boolean = stopped
        override fun awaitTermination(timeout: Long, unit: TimeUnit): Boolean = true
    }

    companion object {
        private const val MAC_A = "AA:BB:CC:DD:EE:01"
        private const val MAC_B = "AA:BB:CC:DD:EE:02"
    }
}

package com.kukaprinter.escpos.core.bluetooth

import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterErrorCode
import com.kukaprinter.escpos.core.model.WriteConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class SppBluetoothTransportTest {
    private val mac = "AA:BB:CC:DD:EE:FF"

    @Test
    fun chunkedWriterFlushesEveryChunkAndSleepsOnlyBetweenThem() {
        val sleeps = mutableListOf<Long>()
        val sink = RecordingSink()
        ChunkedByteWriter { delay -> sleeps.add(delay) }
            .write(sink, ByteArray(100), WriteConfig(chunkSize = 64, delayMs = 5))

        assertEquals(listOf(64, 36), sink.lengths)
        assertEquals(2, sink.flushes)
        assertEquals(listOf(5L), sleeps)
    }

    @Test
    fun transportChunksWritesAndNormalizesTinyChunks() {
        val connector = FakeConnector()
        val sleeps = mutableListOf<Long>()
        val transport = SppBluetoothTransport(
            connector = connector,
            writer = ChunkedByteWriter { delay -> sleeps.add(delay) },
        )
        transport.connect(mac.lowercase())
        assertEquals(TransportState.CONNECTED, transport.state)
        assertTrue(transport.isConnected())

        transport.write(ByteArray(130), WriteConfig(chunkSize = 8, delayMs = 5))

        val session = connector.sessions.single()
        assertEquals(listOf(64, 64, 2), session.chunks.map { it.size })
        assertEquals(listOf(5L, 5L), sleeps)
        transport.close()
    }

    @Test
    fun writeFailureClosesTheSocketAndDropsTheConnection() {
        val connector = FakeConnector()
        connector.failOnWriteChunk = 2
        val transport = SppBluetoothTransport(connector)
        transport.connect(mac)
        try {
            transport.write(ByteArray(130), WriteConfig(chunkSize = 64, delayMs = 0))
            fail("expected WRITE_ERROR")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.WRITE_ERROR, error.code)
        }
        val session = connector.sessions.single()
        assertTrue(session.closed)
        assertEquals(1, session.chunks.size)
        assertFalse(transport.isConnected())
        assertEquals(TransportState.DISCONNECTED, transport.state)
        transport.close()
    }

    @Test
    fun writeWithoutAConnectionThrowsNotConnected() {
        val transport = SppBluetoothTransport(FakeConnector())
        try {
            transport.write(byteArrayOf(1), WriteConfig(64, 0))
            fail("expected NOT_CONNECTED")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.NOT_CONNECTED, error.code)
        }
        transport.close()
    }

    @Test
    fun insecureFallbackRunsOnlyAfterTheSecureSocketIsClosed() {
        val connector = FakeConnector(failSecureConnect = true)
        val transport = SppBluetoothTransport(connector, allowInsecureFallback = true)
        transport.connect(mac)
        assertEquals(1, connector.openedSecure)
        assertEquals(1, connector.openedInsecure)
        assertTrue(connector.sessions[0].closed)
        assertTrue(connector.sessions[1].isConnected)
        assertTrue(transport.isConnected())
        transport.close()
    }

    @Test
    fun insecureFallbackCanBeDisabled() {
        val connector = FakeConnector(failSecureConnect = true)
        val transport = SppBluetoothTransport(connector, allowInsecureFallback = false)
        try {
            transport.connect(mac)
            fail("expected CONNECT_FAILED")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.CONNECT_FAILED, error.code)
        }
        assertEquals(1, connector.openedSecure)
        assertEquals(0, connector.openedInsecure)
        assertTrue(connector.sessions.single().closed)
        assertEquals(TransportState.DISCONNECTED, transport.state)
        transport.close()
    }

    @Test
    fun invalidMacNeverOpensASocket() {
        val connector = FakeConnector()
        val transport = SppBluetoothTransport(connector)
        try {
            transport.connect("not-a-mac")
            fail("expected INVALID_MAC")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.INVALID_MAC, error.code)
        }
        assertTrue(connector.sessions.isEmpty())
        assertEquals(TransportState.IDLE, transport.state)
        transport.close()
    }

    @Test
    fun connectTimeoutClosesTheStalledSocket() {
        val session = BlockingSession()
        val transport = SppBluetoothTransport(
            connector = SingleSessionConnector(session),
            allowInsecureFallback = false,
            connectTimeoutMs = 200,
        )
        val startedAt = System.nanoTime()
        try {
            transport.connect(mac)
            fail("expected CONNECT_TIMEOUT")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.CONNECT_TIMEOUT, error.code)
        }
        val elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt)
        assertTrue("timed out too slowly: ${elapsedMs}ms", elapsedMs < 3_000)
        assertTrue(session.closed)
        assertFalse(transport.isConnected())
        transport.close()
    }

    @Test
    fun disconnectUnblocksAStalledConnect() {
        val session = BlockingSession()
        val transport = SppBluetoothTransport(
            connector = SingleSessionConnector(session),
            allowInsecureFallback = false,
            connectTimeoutMs = 5_000,
        )
        val pool = Executors.newSingleThreadExecutor()
        val startedAt = System.nanoTime()
        val future = pool.submit(Callable {
            try {
                transport.connect(mac)
                "ok"
            } catch (error: KukaPrinterException) {
                error.code.name
            }
        })
        assertTrue(session.awaitStarted(2, TimeUnit.SECONDS))
        transport.disconnect()
        assertEquals(PrinterErrorCode.CANCELLED.name, future.get(3, TimeUnit.SECONDS))
        val elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt)
        assertTrue("disconnect did not unblock connect: ${elapsedMs}ms", elapsedMs < 3_000)
        assertTrue(session.closed)
        assertFalse(transport.isConnected())
        pool.shutdownNow()
        transport.close()
    }

    private class RecordingSink : ByteSink {
        val lengths = mutableListOf<Int>()
        var flushes = 0
        override fun write(buffer: ByteArray, offset: Int, length: Int) {
            lengths.add(length)
        }
        override fun flush() {
            flushes += 1
        }
    }

    private class FakeConnector(
        private val failSecureConnect: Boolean = false,
        var failOnWriteChunk: Int = -1,
    ) : SppConnector {
        val sessions = mutableListOf<FakeSession>()
        var openedSecure = 0
        var openedInsecure = 0

        override fun open(mac: String, secure: Boolean): RfcommSession {
            if (secure) openedSecure += 1 else openedInsecure += 1
            val session = FakeSession(
                failOnConnect = secure && failSecureConnect,
                failOnWriteChunk = failOnWriteChunk,
            )
            sessions.add(session)
            return session
        }
    }

    private class SingleSessionConnector(
        private val session: RfcommSession,
    ) : SppConnector {
        override fun open(mac: String, secure: Boolean): RfcommSession = session
    }

    private class FakeSession(
        private val failOnConnect: Boolean = false,
        private val failOnWriteChunk: Int = -1,
    ) : RfcommSession {
        var closed = false
        var connected = false
        val chunks = mutableListOf<ByteArray>()
        private var writes = 0

        override fun connect() {
            if (closed) throw IOException("closed")
            if (failOnConnect) throw IOException("connect failed")
            connected = true
        }

        override val isConnected: Boolean
            get() = connected && !closed

        override val output: ByteSink = object : ByteSink {
            override fun write(buffer: ByteArray, offset: Int, length: Int) {
                writes += 1
                if (writes == failOnWriteChunk) throw IOException("write failed")
                chunks.add(buffer.copyOfRange(offset, offset + length))
            }
            override fun flush() {}
        }

        override fun close() {
            closed = true
            connected = false
        }
    }

    private class BlockingSession : RfcommSession {
        private val started = CountDownLatch(1)
        private val released = CountDownLatch(1)

        @Volatile
        var closed = false
        private var connected = false

        override fun connect() {
            started.countDown()
            if (!released.await(10, TimeUnit.SECONDS)) {
                throw IOException("latch timed out")
            }
            if (closed) throw IOException("closed")
            connected = true
        }

        fun awaitStarted(timeout: Long, unit: TimeUnit): Boolean = started.await(timeout, unit)

        override val isConnected: Boolean
            get() = connected && !closed

        override val output: ByteSink
            get() = error("unused")

        override fun close() {
            closed = true
            connected = false
            released.countDown()
        }
    }
}

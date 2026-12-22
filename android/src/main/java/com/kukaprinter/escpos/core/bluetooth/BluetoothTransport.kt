package com.kukaprinter.escpos.core.bluetooth

import com.kukaprinter.escpos.core.model.WriteConfig
import java.io.Closeable

enum class TransportState {
    IDLE,
    CONNECTING,
    CONNECTED,
    DISCONNECTED,
}

/** Byte sink used by the chunked writer. Implementations must not inject extra bytes. */
interface ByteSink : Closeable {
    fun write(buffer: ByteArray, offset: Int, length: Int)
    fun flush()
    override fun close() {}
}

/** One RFCOMM session. [connect] may block until [close] unblocks it. */
interface RfcommSession : Closeable {
    fun connect()
    val isConnected: Boolean
    val output: ByteSink
}

/** Opens Classic Bluetooth RFCOMM sockets. Secure is tried before insecure. */
interface SppConnector {
    fun open(mac: String, secure: Boolean): RfcommSession
}

/**
 * Bluetooth Classic transport. [disconnect] and [close] are safe to call from
 * a thread other than the one blocked inside [connect], so a stalled
 * `socket.connect()` cannot pin the caller forever.
 */
interface BluetoothTransport : Closeable {
    val state: TransportState
    fun isConnected(): Boolean
    fun connect(mac: String)
    fun disconnect()
    fun write(data: ByteArray, config: WriteConfig)
}

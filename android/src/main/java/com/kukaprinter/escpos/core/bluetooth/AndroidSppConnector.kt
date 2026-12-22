package com.kukaprinter.escpos.core.bluetooth

import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothSocket
import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterErrorCode
import java.io.IOException
import java.util.UUID

class AndroidSppConnector(
    private val adapterProvider: () -> BluetoothAdapter?,
) : SppConnector {
    override fun open(mac: String, secure: Boolean): RfcommSession {
        val adapter = adapterProvider() ?: throw KukaPrinterException(
            PrinterErrorCode.BLUETOOTH_UNAVAILABLE,
            "Bluetooth is not available on this device",
        )
        val enabled = try {
            adapter.isEnabled
        } catch (error: SecurityException) {
            throw KukaPrinterException(
                PrinterErrorCode.PERMISSION_DENIED,
                "BLUETOOTH_CONNECT permission not granted",
                error,
            )
        }
        if (!enabled) {
            throw KukaPrinterException(PrinterErrorCode.BLUETOOTH_DISABLED, "Bluetooth is turned off")
        }
        val device = try {
            adapter.getRemoteDevice(mac)
        } catch (error: IllegalArgumentException) {
            throw KukaPrinterException(PrinterErrorCode.INVALID_MAC, "Invalid Bluetooth MAC address", error)
        }
        try {
            if (adapter.isDiscovering) adapter.cancelDiscovery()
        } catch (_: SecurityException) {
            // Discovery is best-effort; connecting still proceeds.
        }
        val socket = try {
            if (secure) {
                device.createRfcommSocketToServiceRecord(SPP_UUID)
            } else {
                device.createInsecureRfcommSocketToServiceRecord(SPP_UUID)
            }
        } catch (error: SecurityException) {
            throw KukaPrinterException(
                PrinterErrorCode.PERMISSION_DENIED,
                "BLUETOOTH_CONNECT permission not granted",
                error,
            )
        } catch (error: IOException) {
            throw KukaPrinterException(
                PrinterErrorCode.CONNECT_FAILED,
                error.message ?: "Unable to open RFCOMM socket",
                error,
            )
        }
        return AndroidRfcommSession(socket)
    }

    private class AndroidRfcommSession(
        private val socket: BluetoothSocket,
    ) : RfcommSession {
        private var sink: ByteSink? = null

        override fun connect() {
            socket.connect()
        }

        override val isConnected: Boolean
            get() = try {
                socket.isConnected
            } catch (_: Exception) {
                false
            }

        override val output: ByteSink
            get() {
                sink?.let { return it }
                val stream = socket.outputStream
                val created = object : ByteSink {
                    override fun write(buffer: ByteArray, offset: Int, length: Int) {
                        stream.write(buffer, offset, length)
                    }

                    override fun flush() {
                        stream.flush()
                    }

                    override fun close() {
                        try {
                            stream.close()
                        } catch (_: IOException) {
                        }
                    }
                }
                sink = created
                return created
            }

        override fun close() {
            try {
                sink?.close()
            } catch (_: Exception) {
            }
            try {
                socket.close()
            } catch (_: IOException) {
            }
        }
    }

    companion object {
        val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    }
}

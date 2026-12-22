package com.kukaprinter.escpos.core.bluetooth

import com.kukaprinter.escpos.core.model.PrinterDevice

/** Paired-device list and radio power. Platform code supplies the adapter. */
interface BluetoothRadio {
    fun isEnabled(): Boolean
    fun bondedDevices(): List<PrinterDevice>
}

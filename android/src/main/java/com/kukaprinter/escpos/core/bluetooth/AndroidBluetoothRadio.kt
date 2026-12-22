package com.kukaprinter.escpos.core.bluetooth

import android.bluetooth.BluetoothAdapter
import com.kukaprinter.escpos.core.escpos.InputValidators
import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterDevice

class AndroidBluetoothRadio(
    private val adapterProvider: () -> BluetoothAdapter?,
) : BluetoothRadio {
    override fun isEnabled(): Boolean = try {
        adapterProvider()?.isEnabled == true
    } catch (_: SecurityException) {
        false
    }

    override fun bondedDevices(): List<PrinterDevice> {
        val adapter = adapterProvider() ?: return emptyList()
        val bonded = try {
            adapter.bondedDevices ?: return emptyList()
        } catch (error: SecurityException) {
            throw SecurityException("BLUETOOTH_CONNECT permission not granted", error)
        }
        val devices = ArrayList<PrinterDevice>(bonded.size)
        for (device in bonded) {
            val mac = try {
                val raw = device.address ?: continue
                InputValidators.normalizeMac(raw)
            } catch (_: KukaPrinterException) {
                continue
            } catch (error: SecurityException) {
                throw SecurityException("BLUETOOTH_CONNECT permission not granted", error)
            }
            val name = try {
                device.name ?: ""
            } catch (error: SecurityException) {
                throw SecurityException("BLUETOOTH_CONNECT permission not granted", error)
            }
            devices.add(PrinterDevice(name = name, mac = mac, bonded = true))
        }
        return devices
    }
}

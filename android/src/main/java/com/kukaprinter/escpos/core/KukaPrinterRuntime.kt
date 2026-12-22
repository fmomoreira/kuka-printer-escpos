package com.kukaprinter.escpos.core

import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.Context
import com.kukaprinter.escpos.core.bluetooth.AndroidBluetoothRadio
import com.kukaprinter.escpos.core.bluetooth.AndroidBluetoothScanner
import com.kukaprinter.escpos.core.bluetooth.AndroidPermissionQuery
import com.kukaprinter.escpos.core.bluetooth.AndroidSppConnector
import com.kukaprinter.escpos.core.bluetooth.BluetoothDiscoveryService
import com.kukaprinter.escpos.core.bluetooth.BluetoothPermissionChecker
import com.kukaprinter.escpos.core.bluetooth.SppBluetoothTransport
import com.kukaprinter.escpos.core.image.AndroidImagePipeline

/** Wires the Android Bluetooth stack and bitmap pipeline into [KukaEscPosEngine]. */
object KukaPrinterRuntime {
    fun create(context: Context): KukaEscPosEngine {
        val appContext = context.applicationContext
        val adapterProvider = { bluetoothAdapter(appContext) }
        return KukaEscPosEngine(
            radio = AndroidBluetoothRadio(adapterProvider),
            permissions = BluetoothPermissionChecker(AndroidPermissionQuery(appContext)),
            transport = SppBluetoothTransport(AndroidSppConnector(adapterProvider)),
            discovery = BluetoothDiscoveryService(AndroidBluetoothScanner(appContext, adapterProvider)),
            images = AndroidImagePipeline(appContext),
        )
    }

    private fun bluetoothAdapter(context: Context): BluetoothAdapter? {
        val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return manager?.adapter
    }
}

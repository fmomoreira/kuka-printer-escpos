package com.kukaprinter.escpos.core.bluetooth

import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import androidx.core.content.ContextCompat
import com.kukaprinter.escpos.core.escpos.InputValidators
import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterDevice

/**
 * Classic discovery on a dedicated handler thread so `startDiscovery` /
 * `cancelDiscovery` never run on the main thread.
 *
 * `cancelDiscovery()` posts [BluetoothAdapter.ACTION_DISCOVERY_FINISHED]. That
 * stale broadcast is ignored while a newer scan is still running
 * (`isDiscovering == true`), otherwise it would resolve the new scan empty.
 */
class AndroidBluetoothScanner(
    private val context: Context,
    private val adapterProvider: () -> BluetoothAdapter?,
) : BluetoothScanner {
    private val handlerThread = HandlerThread("kuka-bt-discovery").apply {
        isDaemon = true
        start()
    }
    private val handler = Handler(handlerThread.looper)
    private var receiver: BroadcastReceiver? = null
    private var listener: ScanListener? = null

    override val isEnabled: Boolean
        get() = try {
            adapterProvider()?.isEnabled == true
        } catch (_: SecurityException) {
            false
        }

    override fun start(listener: ScanListener) {
        if (!handlerThread.isAlive) {
            listener.onFinished()
            return
        }
        if (Looper.myLooper() != handlerThread.looper) {
            handler.post { start(listener) }
            return
        }
        stopOnLooper()
        val adapter = adapterProvider()
        if (adapter == null || !isAdapterEnabled(adapter)) {
            listener.onFinished()
            return
        }
        this.listener = listener
        val registered = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                if (listener !== this@AndroidBluetoothScanner.listener) return
                when (intent?.action) {
                    BluetoothDevice.ACTION_FOUND -> dispatchFound(intent, listener)
                    BluetoothAdapter.ACTION_DISCOVERY_FINISHED -> {
                        if (!isDiscovering(adapter)) listener.onFinished()
                    }
                }
            }
        }
        receiver = registered
        register(registered)
        try {
            if (adapter.isDiscovering) adapter.cancelDiscovery()
            if (!adapter.startDiscovery()) listener.onFinished()
        } catch (_: SecurityException) {
            listener.onFinished()
        }
    }

    override fun stop() {
        if (!handlerThread.isAlive) return
        if (Looper.myLooper() == handlerThread.looper) {
            stopOnLooper()
        } else {
            handler.post { stopOnLooper() }
        }
    }

    override fun close() {
        if (!handlerThread.isAlive) return
        handler.post {
            stopOnLooper()
            handlerThread.quitSafely()
        }
    }

    private fun stopOnLooper() {
        val current = receiver
        receiver = null
        listener = null
        if (current != null) {
            try {
                context.unregisterReceiver(current)
            } catch (_: IllegalArgumentException) {
            }
        }
        try {
            val adapter = adapterProvider() ?: return
            if (adapter.isDiscovering) adapter.cancelDiscovery()
        } catch (_: SecurityException) {
        }
    }

    private fun register(current: BroadcastReceiver) {
        val filter = IntentFilter().apply {
            addAction(BluetoothDevice.ACTION_FOUND)
            addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED)
        }
        ContextCompat.registerReceiver(
            context,
            current,
            filter,
            null,
            handler,
            ContextCompat.RECEIVER_EXPORTED,
        )
    }

    private fun dispatchFound(intent: Intent, listener: ScanListener) {
        val device = readDevice(intent) ?: return
        try {
            val raw = device.address ?: return
            val mac = try {
                InputValidators.normalizeMac(raw)
            } catch (_: KukaPrinterException) {
                return
            }
            val name = device.name ?: ""
            val bonded = device.bondState == BluetoothDevice.BOND_BONDED
            listener.onFound(PrinterDevice(name = name, mac = mac, bonded = bonded))
        } catch (_: SecurityException) {
        }
    }

    private fun readDevice(intent: Intent): BluetoothDevice? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
        }
    }

    private fun isAdapterEnabled(adapter: BluetoothAdapter): Boolean = try {
        adapter.isEnabled
    } catch (_: SecurityException) {
        false
    }

    private fun isDiscovering(adapter: BluetoothAdapter): Boolean = try {
        adapter.isDiscovering
    } catch (_: SecurityException) {
        false
    }
}

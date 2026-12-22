package com.kukaprinter.escpos.core.bluetooth

/**
 * Bluetooth permission rules without an Android SDK dependency.
 *
 * Android 12 (API 31) replaced location-gated discovery with BLUETOOTH_SCAN /
 * BLUETOOTH_CONNECT. Older releases still require ACCESS_FINE_LOCATION to scan
 * and do not have a runtime connect permission.
 */
interface PermissionQuery {
    fun sdkInt(): Int
    fun hasPermission(permission: String): Boolean
}

object BluetoothPermissions {
    const val API_S = 31
    const val CONNECT = "android.permission.BLUETOOTH_CONNECT"
    const val SCAN = "android.permission.BLUETOOTH_SCAN"
    const val FINE_LOCATION = "android.permission.ACCESS_FINE_LOCATION"
}

class BluetoothPermissionChecker(
    private val query: PermissionQuery,
) {
    fun canConnect(): Boolean {
        if (query.sdkInt() < BluetoothPermissions.API_S) return true
        return query.hasPermission(BluetoothPermissions.CONNECT)
    }

    fun canScan(): Boolean {
        return if (query.sdkInt() >= BluetoothPermissions.API_S) {
            query.hasPermission(BluetoothPermissions.SCAN)
        } else {
            query.hasPermission(BluetoothPermissions.FINE_LOCATION)
        }
    }
}

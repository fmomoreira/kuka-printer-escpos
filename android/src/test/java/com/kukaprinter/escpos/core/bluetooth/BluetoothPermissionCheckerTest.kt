package com.kukaprinter.escpos.core.bluetooth

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BluetoothPermissionCheckerTest {
    @Test
    fun android12RequiresRuntimeConnectAndScan() {
        val denied = checker(sdk = 31, granted = emptySet())
        assertFalse(denied.canConnect())
        assertFalse(denied.canScan())

        val granted = checker(
            sdk = 34,
            granted = setOf(BluetoothPermissions.CONNECT, BluetoothPermissions.SCAN),
        )
        assertTrue(granted.canConnect())
        assertTrue(granted.canScan())

        val connectOnly = checker(sdk = 31, granted = setOf(BluetoothPermissions.CONNECT))
        assertTrue(connectOnly.canConnect())
        assertFalse(connectOnly.canScan())
    }

    @Test
    fun legacyScanUsesFineLocationAndConnectIsImplicit() {
        val noLocation = checker(sdk = 30, granted = emptySet())
        assertTrue(noLocation.canConnect())
        assertFalse(noLocation.canScan())

        val withLocation = checker(sdk = 29, granted = setOf(BluetoothPermissions.FINE_LOCATION))
        assertTrue(withLocation.canConnect())
        assertTrue(withLocation.canScan())
    }

    private fun checker(sdk: Int, granted: Set<String>) = BluetoothPermissionChecker(
        object : PermissionQuery {
            override fun sdkInt(): Int = sdk
            override fun hasPermission(permission: String): Boolean = permission in granted
        },
    )
}

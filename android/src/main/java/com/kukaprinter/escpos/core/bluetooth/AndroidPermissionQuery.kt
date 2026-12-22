package com.kukaprinter.escpos.core.bluetooth

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat

class AndroidPermissionQuery(
    private val context: Context,
) : PermissionQuery {
    override fun sdkInt(): Int = Build.VERSION.SDK_INT

    override fun hasPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    }
}

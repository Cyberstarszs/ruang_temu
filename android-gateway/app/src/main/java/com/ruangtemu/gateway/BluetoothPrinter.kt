package com.ruangtemu.gateway

import android.Manifest
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import java.io.IOException
import java.util.UUID

/** Direct ESC/POS transport for paired Bluetooth Classic printers. */
object BluetoothPrinter {
    private val sppUuid: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

    fun pairedDevices(context: Context): List<Pair<String, String>> {
        if (!hasConnectPermission(context)) return emptyList()
        val adapter = BluetoothAdapter.getDefaultAdapter() ?: return emptyList()
        return try {
            adapter.bondedDevices
                .sortedBy { it.name ?: it.address }
                .map { (it.name ?: "Printer Bluetooth") to it.address }
        } catch (_: SecurityException) {
            emptyList()
        }
    }

    fun send(context: Context, address: String, data: ByteArray): Result<Unit> {
        if (!hasConnectPermission(context)) return Result.failure(SecurityException("Izin Bluetooth belum diberikan."))
        if (address.isBlank() || data.isEmpty()) return Result.failure(IllegalArgumentException("Printer Bluetooth atau data cetak kosong."))
        val adapter = BluetoothAdapter.getDefaultAdapter()
            ?: return Result.failure(IOException("Perangkat ini tidak mendukung Bluetooth."))
        if (!adapter.isEnabled) return Result.failure(IOException("Bluetooth Android belum aktif."))

        var socket: android.bluetooth.BluetoothSocket? = null
        return try {
            val device: BluetoothDevice = adapter.getRemoteDevice(address)
            try { adapter.cancelDiscovery() } catch (_: SecurityException) { }
            socket = try {
                device.createRfcommSocketToServiceRecord(sppUuid)
            } catch (_: IOException) {
                device.createInsecureRfcommSocketToServiceRecord(sppUuid)
            }
            var activeSocket = requireNotNull(socket)
            try {
                activeSocket.connect()
            } catch (secureError: IOException) {
                try { activeSocket.close() } catch (_: Exception) { }
                activeSocket = device.createInsecureRfcommSocketToServiceRecord(sppUuid)
                socket = activeSocket
                activeSocket.connect()
            }
            activeSocket.outputStream.use { output ->
                output.write(data)
                output.flush()
            }
            Result.success(Unit)
        } catch (error: Exception) {
            Result.failure(error)
        } finally {
            try { socket?.close() } catch (_: Exception) { }
        }
    }

    private fun hasConnectPermission(context: Context): Boolean =
        android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.S ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
}

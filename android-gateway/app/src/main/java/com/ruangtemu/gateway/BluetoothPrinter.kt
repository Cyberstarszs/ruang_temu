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
    private val connectionLock = Any()
    private var connectedAddress: String? = null
    private var connectedSocket: android.bluetooth.BluetoothSocket? = null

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

        synchronized(connectionLock) {
            return try {
                val device: BluetoothDevice = adapter.getRemoteDevice(address)
                try { adapter.cancelDiscovery() } catch (_: SecurityException) { }

                // Reuse the RFCOMM connection when possible. Reconnecting for every
                // receipt is a noticeable source of delay on thermal printers.
                val socket = getConnectedSocket(device, address)
                try {
                    socket.outputStream.write(data)
                    socket.outputStream.flush()
                } catch (writeError: IOException) {
                    closeConnection()
                    val retrySocket = getConnectedSocket(device, address)
                    retrySocket.outputStream.write(data)
                    retrySocket.outputStream.flush()
                }
                Result.success(Unit)
            } catch (error: Exception) {
                closeConnection()
                Result.failure(error)
            }
        }
    }

    /** Opens the saved printer connection in the background so the first receipt is not delayed. */
    fun warmUp(context: Context, address: String): Result<Unit> {
        if (!hasConnectPermission(context)) return Result.failure(SecurityException("Izin Bluetooth belum diberikan."))
        if (address.isBlank()) return Result.failure(IllegalArgumentException("Printer Bluetooth belum dipilih."))
        val adapter = BluetoothAdapter.getDefaultAdapter()
            ?: return Result.failure(IOException("Perangkat ini tidak mendukung Bluetooth."))
        if (!adapter.isEnabled) return Result.failure(IOException("Bluetooth Android belum aktif."))

        synchronized(connectionLock) {
            return try {
                try { adapter.cancelDiscovery() } catch (_: SecurityException) { }
                getConnectedSocket(adapter.getRemoteDevice(address), address)
                Result.success(Unit)
            } catch (error: Exception) {
                closeConnection()
                Result.failure(error)
            }
        }
    }

    private fun getConnectedSocket(device: BluetoothDevice, address: String): android.bluetooth.BluetoothSocket {
        val existing = connectedSocket
        if (existing != null && existing.isConnected && connectedAddress == address) return existing

        closeConnection()
        val socketFactories = listOf<() -> android.bluetooth.BluetoothSocket>(
            { device.createInsecureRfcommSocketToServiceRecord(sppUuid) },
            { device.createRfcommSocketToServiceRecord(sppUuid) },
            { createChannelOneSocket(device) },
        )

        var lastError: Exception? = null
        var activeSocket: android.bluetooth.BluetoothSocket? = null
        for (factory in socketFactories) {
            val candidate = try {
                factory()
            } catch (error: Exception) {
                lastError = error
                null
            } ?: continue

            try {
                candidate.connect()
                activeSocket = candidate
                break
            } catch (error: Exception) {
                lastError = error
                try { candidate.close() } catch (_: Exception) { }
            }
        }

        val connected = activeSocket ?: throw (lastError ?: IOException("Printer Bluetooth menolak koneksi."))
        connectedAddress = address
        connectedSocket = connected
        return connected
    }

    /** Fallback used by low-cost thermal printers that expose SPP only on RFCOMM channel 1. */
    private fun createChannelOneSocket(device: BluetoothDevice): android.bluetooth.BluetoothSocket {
        val method = device.javaClass.getMethod("createRfcommSocket", Int::class.javaPrimitiveType)
        return method.invoke(device, 1) as android.bluetooth.BluetoothSocket
    }

    private fun closeConnection() {
        try { connectedSocket?.close() } catch (_: Exception) { }
        connectedSocket = null
        connectedAddress = null
    }

    private fun hasConnectPermission(context: Context): Boolean =
        android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.S ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
}

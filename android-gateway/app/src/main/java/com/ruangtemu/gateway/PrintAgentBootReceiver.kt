package com.ruangtemu.gateway

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

class PrintAgentBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action == Intent.ACTION_BOOT_COMPLETED ||
            intent?.action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            if (GatewayConfig.isPrintAgentEnabled(context) && GatewayConfig.getPrintAgentToken(context).isNotEmpty()) {
                try {
                    PrintAgentService.start(context)
                } catch (error: Exception) {
                    // Android may block foreground-service startup from a boot receiver.
                    // Keep the receiver from crashing; opening the APK will start it again.
                    Log.w("RuangTemuPrintAgent", "Agent belum dapat dimulai setelah boot: ${error.message}")
                }
            }
        }
    }
}

package com.ruangtemu.gateway

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class PrintAgentBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action == Intent.ACTION_BOOT_COMPLETED ||
            intent?.action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            if (GatewayConfig.isPrintAgentEnabled(context) && GatewayConfig.getPrintAgentToken(context).isNotEmpty()) {
                PrintAgentService.start(context)
            }
        }
    }
}

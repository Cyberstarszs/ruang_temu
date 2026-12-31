import { eventBus } from '../../core/eventBus';
import { ORDER_EVENTS, OrderPaidEvent, OrderVoidedEvent } from '../orders/orderEvents';
import {
  buildOpenCashDrawerBuffer,
  formatEscPosCustomerReceipt,
  getActivePrinterConfig,
  initializePrintAckSubscription,
  queueAndSendCashierBuffer,
  queueAndSendPrintJob,
} from '../../services/printService';

export function initializePrintListener() {
  initializePrintAckSubscription();

  // 1. ORDER PAID -> PRINT PRODUCTION CHECKERS + OPTIONAL WIFI CASHIER RECEIPT & RJ11 DRAWER
  eventBus.on(ORDER_EVENTS.ORDER_PAID, async (event: OrderPaidEvent) => {
    try {
      if (event.suppressPrint) return;
      const cfg = await getActivePrinterConfig();
      if (cfg.mode === 'CASHIER_ONLY') return;

      const hasCashPayment = Array.isArray(event.payments)
        ? event.payments.some((p: any) => String(p?.method || '').toUpperCase() === 'CASH')
        : true;
      const shouldKickDrawer = cfg.openCashDrawerOnCash && hasCashPayment;

      if (cfg.cashierConnectionMode === 'WIFI_BRIDGE' && !event.suppressCashierPrint) {
        if (cfg.autoPrintReceipt) {
          const cashLeg = Array.isArray(event.payments)
            ? event.payments.find((p: any) => String(p?.method || '').toUpperCase() === 'CASH')
            : null;
          const formatted = formatEscPosCustomerReceipt(
            {
              orderNumber: event.orderNumber,
              queueNumber: event.queueNumber,
              orderType: event.orderType,
              tableNumber: event.displayTableNumber,
              cashierName: event.cashierName || 'Kasir',
              customerName: event.customerName || undefined,
              createdAt: event.createdAt,
              items: event.items.map((i) => ({
                productName: i.productName,
                quantity: i.quantity,
                subtotal: i.subtotal,
                notes: i.notes || undefined,
              })),
              subtotal: Number(event.subtotal ?? event.totalAmount),
              discountAmount: Number(event.discountAmount || 0),
              referralCodeUsed: event.referralCodeUsed || null,
              claimedDownPayment: Number(event.claimedDownPayment || 0),
              taxRate: Number(event.taxRate || 0),
              taxAmount: Number(event.taxAmount || 0),
              serviceChargeRate: Number(event.serviceChargeRate || 0),
              serviceChargeAmount: Number(event.serviceChargeAmount || 0),
              roundingAmount: Number(event.roundingAmount || 0),
              totalAmount: Number(event.totalAmount || 0),
              paymentMethod: event.payments?.[0]?.method || 'CASH',
              cashReceived: cashLeg?.cashReceived ?? null,
              cashChange: cashLeg?.cashChange ?? null,
              payments: event.payments,
              notes: event.notes || undefined,
            },
            cfg,
            shouldKickDrawer
          );

          queueAndSendCashierBuffer(
            event.orderId,
            event.orderNumber,
            'RECEIPT_CASHIER',
            formatted.buffer,
            formatted.plainText,
            cfg
          ).catch((err) => console.error('[Print Listener Cashier Error]', err.message));
        } else if (shouldKickDrawer) {
          queueAndSendCashierBuffer(
            event.orderId,
            event.orderNumber,
            'CASH_DRAWER',
            buildOpenCashDrawerBuffer(),
            '[OPEN CASH DRAWER RJ11]',
            cfg
          ).catch((err) => console.error('[Print Listener Drawer Error]', err.message));
        }
      }

      const barItems = cfg.autoPrintBar
        ? event.items
            .map((i) => ({ ...i, printQuantity: i.pendingPrintQuantity ?? i.quantity }))
            .filter((i) => i.printTarget === 'BAR_PRINTER' && i.printQuantity > 0)
            .map((i) => ({
              name: i.productName,
              quantity: i.printQuantity,
              notes: i.notes || undefined,
              modifiers: i.modifiers?.map((m: any) => m.name || m),
            }))
        : [];

      const kitchenItems = cfg.autoPrintKitchen
        ? event.items
            .map((i) => ({ ...i, printQuantity: i.pendingPrintQuantity ?? i.quantity }))
            .filter((i) => i.printTarget === 'KITCHEN_PRINTER' && i.printQuantity > 0)
            .map((i) => ({
              name: i.productName,
              quantity: i.printQuantity,
              notes: i.notes || undefined,
              modifiers: i.modifiers?.map((m: any) => m.name || m),
            }))
        : [];

      if (barItems.length > 0) {
        queueAndSendPrintJob(
          event.orderId,
          'CHECKER_BAR',
          cfg.barPrinterIp,
          cfg.barPrinterPort,
          {
            orderId: event.orderId,
            orderNumber: event.orderNumber,
            queueNumber: event.queueNumber,
            orderCreatedAt: event.createdAt,
            tableNumber: event.displayTableNumber,
            orderType: event.orderType === 'DINE_IN' ? 'DINE-IN' : 'TAKEAWAY',
            items: barItems,
            docType: 'CHECKER_BAR',
            specialNotes: event.notes || undefined,
          },
          cfg
        ).catch((err) => console.error('[Print Listener Bar Error]', err.message));
      }

      if (kitchenItems.length > 0) {
        queueAndSendPrintJob(
          event.orderId,
          'CHECKER_KITCHEN',
          cfg.kitchenPrinterIp,
          cfg.kitchenPrinterPort,
          {
            orderId: event.orderId,
            orderNumber: event.orderNumber,
            queueNumber: event.queueNumber,
            orderCreatedAt: event.createdAt,
            tableNumber: event.displayTableNumber,
            orderType: event.orderType === 'DINE_IN' ? 'DINE-IN' : 'TAKEAWAY',
            items: kitchenItems,
            docType: 'CHECKER_KITCHEN',
            specialNotes: event.notes || undefined,
          },
          cfg
        ).catch((err) => console.error('[Print Listener Kitchen Error]', err.message));
      }
    } catch (err: any) {
      console.error('[Print Listener Error]', err.message);
    }
  });

  // 2. ORDER VOIDED -> PRINT CANCEL TICKET
  eventBus.on(ORDER_EVENTS.ORDER_VOIDED, async (event: OrderVoidedEvent) => {
    try {
      const cfg = await getActivePrinterConfig();
      if (cfg.mode === 'CASHIER_ONLY') return;

      const barItems = cfg.autoPrintBar
        ? event.items
            .filter((i) => i.printTarget === 'BAR_PRINTER')
            .map((i) => ({ name: i.name, quantity: i.quantity }))
        : [];

      const kitchenItems = cfg.autoPrintKitchen
        ? event.items
            .filter((i) => i.printTarget === 'KITCHEN_PRINTER')
            .map((i) => ({ name: i.name, quantity: i.quantity }))
        : [];

      if (barItems.length > 0) {
        queueAndSendPrintJob(
          event.orderId,
          'VOID_BAR',
          cfg.barPrinterIp,
          cfg.barPrinterPort,
          {
            orderId: event.orderId,
            orderNumber: event.orderNumber,
            queueNumber: event.queueNumber,
            orderCreatedAt: event.orderCreatedAt,
            tableNumber: event.displayTableNumber,
            orderType: event.orderType,
            items: barItems,
            docType: 'VOID_BAR',
            specialNotes: `BATAL: ${event.reason}`,
          },
          cfg
        ).catch((err) => console.error('[Print Void Bar Error]', err.message));
      }

      if (kitchenItems.length > 0) {
        queueAndSendPrintJob(
          event.orderId,
          'VOID_KITCHEN',
          cfg.kitchenPrinterIp,
          cfg.kitchenPrinterPort,
          {
            orderId: event.orderId,
            orderNumber: event.orderNumber,
            queueNumber: event.queueNumber,
            orderCreatedAt: event.orderCreatedAt,
            tableNumber: event.displayTableNumber,
            orderType: event.orderType,
            items: kitchenItems,
            docType: 'VOID_KITCHEN',
            specialNotes: `BATAL: ${event.reason}`,
          },
          cfg
        ).catch((err) => console.error('[Print Void Kitchen Error]', err.message));
      }
    } catch (err: any) {
      console.error('[Print Void Listener Error]', err.message);
    }
  });
}

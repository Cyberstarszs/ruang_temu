import { eventBus } from '../../core/eventBus';
import { ORDER_EVENTS, OrderPaidEvent, OrderVoidedEvent } from '../orders/orderEvents';
import {
  getActivePrinterConfig,
  initializePrintAckSubscription,
  queueAndSendPrintJob,
} from '../../services/printService';

export function initializePrintListener() {
  initializePrintAckSubscription();

  // 1. ORDER PAID -> PRINT PRODUCTION CHECKERS
  eventBus.on(ORDER_EVENTS.ORDER_PAID, async (event: OrderPaidEvent) => {
    try {
      const cfg = await getActivePrinterConfig();
      if (cfg.mode === 'CASHIER_ONLY') return;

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

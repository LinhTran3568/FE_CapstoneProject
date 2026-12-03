import type { CancelEventResponse } from '@ticketshield/api-client';

const vnd = (amount: number) => `${Math.round(amount).toLocaleString('vi-VN')} ₫`;

/** BR-L06: the admin's summary after cancelling an event. Paid-out orders are a known limitation. */
export const cancelEventSummary = (result: CancelEventResponse): string => {
  const refunded = result.refundedOrders.reduce((sum, order) => sum + order.totalBuyerPaid, 0);
  const parts = [
    `"${result.eventName}" is cancelled${result.wasAlreadyCancelled ? ' (was already cancelled)' : ''}.`,
    `${result.unlistedListings} listing(s) removed, ${result.cancelledHolds} hold(s) cancelled,`,
    `${result.refundedOrders.length} paid order(s) refunded in full (${vnd(refunded)}, simulated refund).`,
  ];
  if (result.paidOutOrders.length > 0) {
    const codes = result.paidOutOrders.map((order) => order.paymentReference || order.orderId.slice(0, 8)).join(', ');
    parts.push(`${result.paidOutOrders.length} order(s) were already paid to the seller and need handling by hand: ${codes}.`);
  }
  if (result.organizerFailures.length > 0) {
    parts.push(`The organizer did not confirm giving back: ${result.organizerFailures.join(', ')}.`);
  }
  return parts.join(' ');
};

export const isEventCancelled = (status?: string | null) => (status ?? '').toUpperCase() === 'CANCELLED';

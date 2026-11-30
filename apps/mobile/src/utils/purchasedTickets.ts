import type { PurchasedTicketDto, PurchasedTicketItemDto } from '@ticketshield/types';

/** Gate statuses that make a pass unusable. */
const GATE_BLOCKED = new Set(['USED', 'LOCKED_FOR_RESALE', 'EXPIRED', 'TRANSFERRED', 'CANCELLED']);

const isBlocked = (status?: string | null) => GATE_BLOCKED.has((status || '').trim().toUpperCase());

/**
 * The gate status wins only when it makes the pass unusable. A VALID pass keeps its order status,
 * otherwise IN_ESCROW and DISPUTED orders look paid out and lose their report button.
 */
export const withGateStatus = (ticket: PurchasedTicketDto, gateStatus?: string): PurchasedTicketDto =>
  gateStatus && isBlocked(gateStatus) ? { ...ticket, status: gateStatus } : ticket;

/** Tickets of a combo that can still be reported: issued, not scanned and not listed for resale. */
export const reportableItems = (ticket: Pick<PurchasedTicketDto, 'bundleItems'>): PurchasedTicketItemDto[] =>
  (ticket.bundleItems ?? []).filter((item) => item.ticketCode && !isBlocked(item.status));

/** Expand each backend bundle item into its own ticket pass and QR. */
export const expandPurchasedTickets = (tickets: PurchasedTicketDto[]): PurchasedTicketDto[] =>
  tickets.flatMap((ticket) => {
    if (!ticket.bundleItems?.length) return [ticket];

    return ticket.bundleItems.map((item) => ({
      ...ticket,
      listingId: item.listingId || ticket.listingId,
      ticketPassCode: item.ticketCode || item.qrCodeData || ticket.ticketPassCode,
      status: item.status || ticket.status,
      seatZone: item.seatZone || ticket.seatZone,
      qrCodeData: item.qrCodeData || ticket.qrCodeData,
      qrCodeImageUrl: item.qrCodeImageUrl || ticket.qrCodeImageUrl,
      bundleItems: undefined,
    }));
  });

/** Use the exact QR issued by BE; never generate a different client-only token. */
export const getIssuedQrImageUrl = (
  ticket: Pick<PurchasedTicketDto, 'qrCodeImageUrl' | 'qrCodeData' | 'ticketPassCode'>
) => {
  if (ticket.qrCodeImageUrl?.trim()) return ticket.qrCodeImageUrl.trim();
  const payload = ticket.qrCodeData?.trim() || ticket.ticketPassCode?.trim();
  return payload
    ? `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(payload)}`
    : '';
};

import type { PurchasedTicketDto } from '@ticketshield/types';

export const mergePurchasedTicketStatus = (purchaseStatus: string, gateStatus?: string): string => {
  switch (gateStatus) {
    case 'REVOKED':
      return 'CANCELLED';
    case 'USED':
    case 'LOCKED_FOR_RESALE':
    case 'EXPIRED':
    case 'TRANSFERRED':
    case 'CANCELLED':
      return gateStatus;
    default:
      return purchaseStatus;
  }
};

const isHeld = (status?: string) => {
  const normalized = status?.trim().toUpperCase();
  return normalized === 'IN_ESCROW' || normalized === 'LOCKED';
};

export const getDisputableTickets = (ticket: Pick<PurchasedTicketDto,
  'escrowId' | 'disputeId' | 'disputeWaived' | 'bundleItems' | 'status' | 'ticketPassCode' | 'seatZone' | 'listingId'
>) => {
  if (!ticket.escrowId || ticket.disputeId || ticket.disputeWaived) return [];

  if (ticket.bundleItems?.length) {
    return ticket.bundleItems
      .map((item, index) => ({ ...item, position: index + 1 }))
      .filter((item) => item.ticketCode?.trim() && isHeld(item.status || ticket.status));
  }

  return ticket.ticketPassCode?.trim() && isHeld(ticket.status)
    ? [{ ticketCode: ticket.ticketPassCode, seatZone: ticket.seatZone, listingId: ticket.listingId, position: 1 }]
    : [];
};

import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mockTicketsApi, resaleListingsApi } from '@ticketshield/api-client';
import type { PurchasedTicketDto } from '@ticketshield/types';
import { useAuthStore } from '../stores/authStore';
import { withGateStatuses } from '../utils/purchasedPass';

export const myPurchasedTicketsQueryKey = ['resale-listings', 'my-purchased-tickets'] as const;

const unpaidOrRefundedStatuses = new Set(['PENDING_PAYMENT', 'REFUNDED', 'REFUNDQUEUED', 'REFUND_QUEUED']);

const isPaidPurchasedPass = (ticket: PurchasedTicketDto) => {
  const status = (ticket.status || '').trim().toUpperCase();
  return !unpaidOrRefundedStatuses.has(status);
};

/** A sale refunded through a dispute: no ticket any more, but the buyer still needs to read the result. */
const isRefundedWithDispute = (ticket: PurchasedTicketDto) =>
  ['REFUNDED', 'REFUND_QUEUED'].includes(ticket.status.trim().toUpperCase()) && Boolean(ticket.disputeId);

interface UseMyTicketsOptions {
  /** Also keep refunded sales that have a dispute. Only the "My tickets" page wants them. */
  includeDisputeHistory?: boolean;
}

/**
 * The signed-in buyer's tickets. The cache holds every row the backend returns; each caller
 * filters it with `select`, so the sell page and the profile never see a refunded sale as a ticket.
 */
export const useMyTickets = ({ includeDisputeHistory = false }: UseMyTicketsOptions = {}) => {
  const { isAuthenticated } = useAuthStore();

  const select = useCallback(
    (tickets: PurchasedTicketDto[]) =>
      tickets.filter(
        (ticket) => isPaidPurchasedPass(ticket) || (includeDisputeHistory && isRefundedWithDispute(ticket))
      ),
    [includeDisputeHistory]
  );

  return useQuery<PurchasedTicketDto[], Error, PurchasedTicketDto[]>({
    queryKey: myPurchasedTicketsQueryKey,
    queryFn: async () => {
      const tickets = (await resaleListingsApi.getMyPurchasedTickets()) ?? [];
      const ticketCodes = tickets.flatMap((ticket) => [
        ticket.ticketPassCode,
        ...(ticket.bundleItems || []).map((item) => item.ticketCode),
      ]);
      const [liveStatuses, myListingsRaw] = await Promise.all([
        mockTicketsApi.getTicketStatuses(ticketCodes),
        resaleListingsApi.getMyListings().catch(() => []),
      ]);

      const mergedStatuses = new Map<string, string>(liveStatuses);
      const myListings: any[] = Array.isArray(myListingsRaw)
        ? myListingsRaw
        : (myListingsRaw as any)?.data || (myListingsRaw as any)?.items || [];
      for (const listing of myListings) {
        const code = String(listing?.originalTicketCode || '').trim();
        if (!code) continue;
        const rawStatus = String(listing?.listingStatus || '').trim().toLowerCase();
        if (rawStatus === 'sold') {
          mergedStatuses.set(code, 'TRANSFERRED');
          mergedStatuses.set(code.toUpperCase(), 'TRANSFERRED');
        } else if (
          (rawStatus === 'verified' || rawStatus === 'active' || rawStatus === 'transacting') &&
          mergedStatuses.get(code) !== 'TRANSFERRED'
        ) {
          mergedStatuses.set(code, 'LOCKED_FOR_RESALE');
          mergedStatuses.set(code.toUpperCase(), 'LOCKED_FOR_RESALE');
        }
      }

      return tickets.map((ticket) => withGateStatuses(ticket, mergedStatuses));
    },
    select,
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
    enabled: isAuthenticated,
  });
};

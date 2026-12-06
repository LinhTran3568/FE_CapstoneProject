import type { MyPayoutDto, SellerListingDto } from '@ticketshield/types';

export interface SellerRevenueEntry {
  id: string;
  createdAt: string;
  payout?: MyPayoutDto;
  disputes: SellerListingDto[];
}

/** A case exists before a bank transfer. Group combo tickets by case and attach cases to their actual payout. */
export function sellerRevenueEntries(listings: SellerListingDto[], payouts: MyPayoutDto[]): SellerRevenueEntry[] {
  const cases = new Map<string, SellerListingDto[]>();
  for (const listing of listings) {
    if (!listing.disputeId) continue;
    cases.set(listing.disputeId, [...(cases.get(listing.disputeId) ?? []), listing]);
  }
  const matched = new Set<string>();
  const entries: SellerRevenueEntry[] = payouts.map((payout) => {
    const codes = new Set([payout.originalTicketCode, ...(payout.ticketCodes ?? [])].filter(Boolean));
    const disputes: SellerListingDto[] = [];
    for (const [caseId, tickets] of cases) {
      if (tickets.some((ticket) => ticket.payoutCode
        ? ticket.payoutCode === payout.payoutCode
        : codes.has(ticket.originalTicketCode))) {
        matched.add(caseId);
        disputes.push(...tickets);
      }
    }
    return { id: `payout-${payout.payoutId}`, createdAt: payout.createdAt, payout, disputes };
  });
  for (const [caseId, tickets] of cases) {
    if (!matched.has(caseId)) entries.push({ id: `dispute-${caseId}`, createdAt: tickets[0].createdAt, disputes: tickets });
  }
  return entries.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function filterSellerRevenueEntries(entries: SellerRevenueEntry[], status: string, keyword: string) {
  const query = keyword.trim().toLowerCase();
  return entries.filter(({ payout, disputes }) => {
    const matchesStatus = status === 'all' || (status === 'Dispute' ? disputes.some((listing) => listing.escrowStatus === 'Disputed') :
      payout?.status === status || (status === 'Pending' && payout?.status === 'Processing'));
    const text = [payout?.eventName, payout?.originalTicketCode, ...(payout?.ticketCodes ?? []),
      payout?.payoutCode, payout?.bankReferenceCode, payout?.recipientBankCode,
      ...disputes.flatMap((ticket) => [ticket.eventName, ticket.originalTicketCode])].join(' ').toLowerCase();
    return matchesStatus && text.includes(query);
  });
}

/** Successful bank transfers are counted once per payout, including combo transfers. */
export function sellerRevenueSummary(listings: SellerListingDto[], payouts: MyPayoutDto[]) {
  const successful = payouts.filter((payout) => payout.status === 'Success');
  const holding = listings.filter((listing) => isMoneyOnHold(listing) && listing.escrowStatus !== 'RefundQueued');
  const refunded = listings.filter((listing) => listing.escrowStatus === 'Refunded');
  const sumExpected = (rows: SellerListingDto[]) => rows.some((row) => row.netSellerPayout == null)
    ? null
    : rows.reduce((sum, row) => sum + (row.netSellerPayout ?? 0), 0);
  return {
    paidOut: successful.reduce((sum, payout) => sum + payout.amount, 0),
    refundedSellerProceeds: refunded.some((listing) => listing.sellerRefundAmount == null)
      ? null : refunded.reduce((sum, listing) => sum + (listing.sellerRefundAmount ?? 0), 0),
    successfulPayouts: successful.length,
    inEscrow: sumExpected(holding),
    inDispute: sumExpected(holding.filter((listing) => listing.escrowStatus === 'Disputed')),
    escrowTickets: holding.length,
    disputedTickets: holding.filter((listing) => listing.escrowStatus === 'Disputed').length,
  };
}

/**
 * Orders whose buyer money is on the platform and not settled yet. Same list as the backend
 * `OrderMoney.IsOpen`, so the seller's "On hold" and the admin's "Held" count the same orders.
 */
export const OPEN_ESCROW_STATUSES = ['Locked', 'Releasing', 'Disputed', 'RefundQueued', 'TransferNeedsReview'] as const;

type HoldListing = Pick<
  SellerListingDto,
  'escrowStatus' | 'unlockAt' | 'netSellerPayout' | 'payoutRetrying' | 'payoutErrorMessage'
>;

export function isMoneyOnHold(listing: Pick<SellerListingDto, 'escrowStatus'>): boolean {
  return (OPEN_ESCROW_STATUSES as readonly string[]).includes(listing.escrowStatus ?? '');
}

/** Held orders, the ones that pay out soonest first; orders without a payout time go last. */
export function selectHoldingListings<T extends HoldListing>(listings: T[]): T[] {
  const time = (listing: T) => {
    const at = listing.unlockAt ? new Date(listing.unlockAt).getTime() : NaN;
    return Number.isNaN(at) ? Number.POSITIVE_INFINITY : at;
  };
  return listings.filter(isMoneyOnHold).slice().sort((a, b) => time(a) - time(b));
}

export type HoldState =
  /** Counting down to the payout */
  | { kind: 'countdown'; unlockAt: string }
  /** No countdown: a sentence says why the money is waiting */
  | { kind: 'note'; tone: 'amber' | 'rose'; text: string };

/** What the seller sees next to money on hold. */
export function holdState(listing: HoldListing): HoldState {
  if (listing.payoutRetrying) {
    const reason = listing.payoutErrorMessage?.trim();
    return {
      kind: 'note',
      tone: 'rose',
      text: reason ? `Payout retrying: ${reason}` : 'Payout retrying. We try again every hour.',
    };
  }
  switch (listing.escrowStatus) {
    case 'Locked':
      return listing.unlockAt
        ? { kind: 'countdown', unlockAt: listing.unlockAt }
        : { kind: 'note', tone: 'amber', text: 'Payment held in escrow.' };
    case 'Releasing':
      return { kind: 'note', tone: 'amber', text: 'Hold ended. Payout is being sent.' };
    case 'Disputed':
      return { kind: 'note', tone: 'amber', text: 'Frozen while the buyer dispute is reviewed.' };
    case 'RefundQueued':
      return { kind: 'note', tone: 'rose', text: 'Being refunded to the buyer. No payout for this ticket.' };
    case 'TransferNeedsReview':
      return { kind: 'note', tone: 'amber', text: 'Confirming the ticket transfer with the organizer.' };
    default:
      return { kind: 'note', tone: 'amber', text: 'Payment held in escrow.' };
  }
}

/** The amount the seller can still expect from a held order. Nothing when it goes back to the buyer. */
export function expectedPayout(listing: Pick<SellerListingDto, 'escrowStatus' | 'netSellerPayout'>): number | null {
  if (listing.escrowStatus === 'RefundQueued') return null;
  return listing.netSellerPayout ?? null;
}

/** What the bank actually sent for this ticket. Never the sale price: fees and disputes lower it. */
export function paidOutAmount(listing: Pick<SellerListingDto, 'payoutAmount' | 'netSellerPayout'>): number | null {
  return listing.payoutAmount ?? listing.netSellerPayout ?? null;
}

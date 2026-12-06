import type { MyPayoutDto, SellerListingDto } from '@ticketshield/types';

/** Successful bank transfers are counted once per payout, including combo transfers. */
export function sellerRevenueSummary(listings: SellerListingDto[], payouts: MyPayoutDto[]) {
  const successful = payouts.filter((payout) => payout.status === 'Success');
  const holding = listings.filter((listing) => isMoneyOnHold(listing) && listing.escrowStatus !== 'RefundQueued');
  const sumExpected = (rows: SellerListingDto[]) => rows.some((row) => row.netSellerPayout == null)
    ? null
    : rows.reduce((sum, row) => sum + (row.netSellerPayout ?? 0), 0);
  return {
    paidOut: successful.reduce((sum, payout) => sum + payout.amount, 0),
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

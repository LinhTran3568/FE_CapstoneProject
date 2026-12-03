/**
 * D7 / item 31: when a hold window ends the seller page asks the backend for the payout. It used to ask
 * every 1.5 seconds without end, also when the payout could not be made (failed payout, no bank account).
 * Now it asks a few times with growing gaps, then stops and says the payout is being processed.
 */
export const SETTLE_POLL_DELAYS_MS = [1500, 3000, 6000, 12000, 24000, 30000] as const;

/** Wait before the next check after `attempt` checks; null means stop asking. */
export const settlePollDelay = (attempt: number): number | null =>
  attempt >= 0 && attempt < SETTLE_POLL_DELAYS_MS.length ? SETTLE_POLL_DELAYS_MS[attempt] : null;

/** What the seller reads once the hold window is over. */
export const settleWaitText = (gaveUp: boolean, retrying?: boolean, reason?: string | null): string => {
  if (retrying) {
    const why = reason?.trim();
    return why ? `Payout retrying: ${why}` : 'Payout retrying. We try again every hour.';
  }
  return gaveUp
    ? 'Processing your payout. This can take a few minutes; the page updates when it is sent.'
    : 'Hold ended. Sending your payout...';
};

interface PollableListing {
  listingStatus?: string | null;
  escrowStatus?: string | null;
  unlockAt?: string | null;
  inSettlementBuffer?: boolean | null;
}

/**
 * How often the seller's listings are refreshed in the background (milliseconds). A held order counts
 * down on the page itself, so the list only needs a slow refresh; a buyer holding a listing is the case
 * worth following closely. Ended holds are followed by the backoff above, not by this interval.
 */
export const listingsPollInterval = (listings: PollableListing[], nowMs: number): number => {
  if (listings.some((l) => l.listingStatus === 'Transacting' && l.escrowStatus !== 'Locked')) return 3000;
  if (listings.some((l) => l.escrowStatus === 'Releasing')) return 5000;
  if (listings.some((l) => l.listingStatus === 'Verified')) return 10000;
  if (
    listings.some(
      (l) => (l.escrowStatus === 'Locked' || l.inSettlementBuffer) && l.unlockAt && new Date(l.unlockAt).getTime() > nowMs
    )
  ) {
    return 15000;
  }
  return 30000;
};

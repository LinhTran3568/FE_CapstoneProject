/**
 * BR-D06 (amended): staff have 72 hours to decide a dispute. At 48 hours admins are warned; at 72 hours the
 * system decides from the gate log (entered the event: seller paid; otherwise buyer refunded).
 */
export interface DisputeSlaFields {
  status: string;
  recommendation?: string | null;
  resolvedBySystem?: boolean;
  escalatedAt?: string | null;
  autoResolveAt?: string | null;
  autoResolveError?: string | null;
}

export interface DisputeSlaNote {
  tone: 'info' | 'warning' | 'danger';
  text: string;
}

const outcomeOf = (recommendation?: string | null) =>
  recommendation === 'RECOMMEND_REJECT_FRAUD' ? 'the seller is paid' : 'the buyer is refunded';

const hoursLeft = (iso: string, now: Date) => Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / 3_600_000));

export const disputeSlaNote = (d: DisputeSlaFields, now: Date): DisputeSlaNote | null => {
  if (d.status.toUpperCase() !== 'OPEN') {
    return d.resolvedBySystem
      ? { tone: 'info', text: 'Decided automatically by the system: nobody decided within 72 hours.' }
      : null;
  }
  if (d.autoResolveError) {
    return { tone: 'danger', text: `The automatic decision could not be applied: ${d.autoResolveError} Please decide it by hand.` };
  }
  if (!d.autoResolveAt || Number.isNaN(new Date(d.autoResolveAt).getTime())) return null;
  const left = hoursLeft(d.autoResolveAt, now);
  const when = left <= 0 ? 'at the next check' : `in about ${left} hour${left === 1 ? '' : 's'}`;
  return {
    tone: d.escalatedAt ? 'warning' : 'info',
    text: `${d.escalatedAt ? 'Waiting more than 48 hours. ' : ''}If nobody decides, the system decides ${when}: ${outcomeOf(d.recommendation)}.`,
  };
};

/** D10: a payout amount is never shown without its status. */
export const PAYOUT_STATUS_TEXT: Record<string, string> = {
  Pending: 'waiting to be sent',
  Processing: 'being sent',
  Success: 'paid',
  Failed: 'failed, being retried',
};

export const payoutStatusText = (status?: string | null): string | null =>
  status ? PAYOUT_STATUS_TEXT[status] ?? status : null;

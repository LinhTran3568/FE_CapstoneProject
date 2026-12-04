import type { IncomingTransferDto } from '@ticketshield/api-client';
import type { PillTone } from '../components/admin/AdminOpsUi';

/**
 * BR-E07: what each ledger row means for the admin. Every SePay transfer is recorded; the page lists the
 * ones that are not a plain exact payment of one order.
 */
export const INCOMING_STATUS_LABEL: Record<string, string> = {
  Unmatched: 'No order found',
  Duplicate: 'Paid twice',
  Overpaid: 'Paid too much',
  Underpaid: 'Paid too little',
  Late: 'Paid after the hold',
  PendingVerification: 'Checking with SePay',
  Rejected: 'Rejected by SePay',
  Received: 'Processing',
  Matched: 'Matched',
};

const INCOMING_TONE: Record<string, PillTone> = {
  Unmatched: 'amber',
  Duplicate: 'violet',
  Overpaid: 'sky',
  Underpaid: 'orange',
  Late: 'orange',
  PendingVerification: 'slate',
  Rejected: 'rose',
  Received: 'slate',
  Matched: 'emerald',
};

export const incomingTone = (status?: string | null): PillTone => (status && INCOMING_TONE[status]) || 'slate';

export const INCOMING_FILTER_OPTIONS = [
  { value: '', label: 'Everything to review' },
  ...['Unmatched', 'Duplicate', 'Overpaid', 'Underpaid', 'Late', 'PendingVerification', 'Rejected'].map((value) => ({
    value,
    label: INCOMING_STATUS_LABEL[value],
  })),
];

export const REFUND_STATUS_LABEL: Record<string, string> = {
  None: 'Nothing to return',
  Queued: 'Return queued',
  Refunded: 'Returned',
};

/** "Returned automatically in 5h 12m" for an unmatched row; null when there is no deadline. */
export const matchDeadlineLabel = (row: Pick<IncomingTransferDto, 'matchDeadline' | 'canMatch'>, now: Date): string | null => {
  if (!row.matchDeadline) return null;
  const left = new Date(row.matchDeadline).getTime() - now.getTime();
  if (Number.isNaN(left)) return null;
  if (left <= 0 || !row.canMatch) return 'Being returned to the sender';
  const hours = Math.floor(left / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  return `Returned automatically in ${hours}h ${minutes}m`;
};

/**
 * The payment code the admin types to match a transfer (from the buyer's receipt), cleaned up, or an
 * error message. Codes look like TS followed by letters and digits.
 */
export const normalizeMatchReference = (value: string): { reference: string | null; error: string | null } => {
  const reference = value.trim().toUpperCase().replace(/\s+/g, '');
  if (!reference) return { reference: null, error: 'Type the payment code from the buyer’s receipt.' };
  if (!/^TS[A-Z0-9-]{4,48}$/.test(reference)) {
    return { reference: null, error: 'A payment code starts with TS, followed by letters and digits.' };
  }
  return { reference, error: null };
};

/**
 * D2 / item 26: holding a listing again extends the hold at most a set number of times (admin setting
 * Hold_MaxExtensions, default 1). An extension keeps the amount and the payment code, so the QR stays
 * valid; the backend returns how many extensions were used.
 */
export interface HoldExtensionInfo {
  holdExtensionCount?: number | null;
  maxHoldExtensions?: number | null;
  unlockAt?: string | null;
  /** TC-PAY-15: sent by the backend; when present they decide the message (works after a page reload too). */
  isRenewal?: boolean | null;
  holdExtended?: boolean | null;
}

const timeOf = (iso?: string | null): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
};

/**
 * The message after a hold call. `previousCount` is the extension count of the hold the buyer already
 * had on screen (undefined for a first hold).
 */
export function holdExtensionMessage(hold: HoldExtensionInfo, previousCount?: number | null): string {
  const count = hold.holdExtensionCount ?? 0;
  const max = hold.maxHoldExtensions ?? 0;
  const ends = timeOf(hold.unlockAt);
  const endsText = ends ? ` It ends at ${ends}.` : '';

  if (hold.isRenewal === false) {
    return 'Ticket reserved for 10 minutes! Please scan the VietQR code to pay.';
  }
  if (hold.isRenewal === true && !hold.holdExtended) {
    return `This hold cannot be extended any more.${endsText} The amount and payment code stay the same.`;
  }
  if (previousCount != null && count === previousCount && count >= max) {
    return `This hold cannot be extended any more.${endsText} The amount and payment code stay the same.`;
  }
  if (count > 0) {
    const left = Math.max(0, max - count);
    return `Hold extended (${count} of ${max}). The amount and payment code stay the same.` +
      (left === 0 ? ' It cannot be extended again.' : '') + endsText;
  }
  return 'Ticket reserved for 10 minutes! Please scan the VietQR code to pay.';
}

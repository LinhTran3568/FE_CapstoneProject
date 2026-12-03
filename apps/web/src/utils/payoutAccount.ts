/**
 * BR-E04: a payout account number is 6 to 19 digits, nothing else. The same rule runs in Identity
 * (when the account is saved), in Core (when a listing is published) and at the bank gateway, so a wrong
 * number is refused while the seller is typing it instead of failing the payout after the sale.
 */
export const PAYOUT_ACCOUNT_NUMBER_MIN = 6;
export const PAYOUT_ACCOUNT_NUMBER_MAX = 19;
export const PAYOUT_ACCOUNT_NUMBER_HINT = 'Account number must be 6 to 19 digits (numbers only).';

export function isValidPayoutAccountNumber(value: string | null | undefined): boolean {
  const digits = (value ?? '').trim();
  return /^\d+$/.test(digits)
    && digits.length >= PAYOUT_ACCOUNT_NUMBER_MIN
    && digits.length <= PAYOUT_ACCOUNT_NUMBER_MAX;
}

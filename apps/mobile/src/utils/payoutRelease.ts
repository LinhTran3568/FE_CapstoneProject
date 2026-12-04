import { formatPrice } from './format';

export interface PayoutInfo {
  type?: 'BUY' | 'SELL';
  escrowStatus?: string | null;
  /** When the held money goes to the seller by itself */
  unlockAt?: string | null;
  /** VND the seller receives */
  netPayout?: number | null;
  payoutCode?: string | null;
  /** VND the bank actually sent (seller's share); preferred over netPayout once paid */
  payoutAmount?: number | null;
  /** The payout failed and is retried every hour */
  payoutRetrying?: boolean;
  payoutErrorMessage?: string | null;
  /** The screen stopped asking for this payout (D7); say it is being processed instead of "being sent". */
  checkStopped?: boolean;
}

/**
 * D7 / item 31: after a hold ends or a payout starts, the screen asks again after these gaps, then stops
 * (it used to ask every 5 seconds without end).
 */
export const PAYOUT_CHECK_DELAYS_MS = [3000, 6000, 12000, 24000, 30000] as const;

/** Wait before the next check after `attempt` checks; null means stop asking. */
export function nextPayoutCheckDelay(attempt: number): number | null {
  return attempt >= 0 && attempt < PAYOUT_CHECK_DELAYS_MS.length ? PAYOUT_CHECK_DELAYS_MS[attempt] : null;
}

/** The money of this order is on its way to the seller (or should be): worth checking again. */
export function isPayoutInProgress(info: PayoutInfo | undefined, now: Date): boolean {
  if (!info || info.payoutRetrying) return false;
  if (info.escrowStatus === 'Releasing') return true;
  if (info.escrowStatus !== 'Locked' || !info.unlockAt) return false;
  const unlockAt = new Date(info.unlockAt).getTime();
  return !Number.isNaN(unlockAt) && unlockAt <= now.getTime();
}

export interface PayoutLine {
  tone: 'warning' | 'success' | 'danger';
  text: string;
  /** The text changes every second */
  ticking: boolean;
}

/** HH:MM:SS, hours may go past 24. */
export function formatReleaseCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const part = (value: number) => String(value).padStart(2, '0');
  return `${part(Math.floor(safe / 3600))}:${part(Math.floor((safe % 3600) / 60))}:${part(safe % 60)}`;
}

/** One line about where the money of an order is. `null` when there is nothing to say. */
export function payoutLine(info: PayoutInfo, now: Date): PayoutLine | null {
  const isSeller = info.type === 'SELL';
  const amount = isSeller && info.netPayout ? `${formatPrice(info.netPayout)} ` : '';
  const sending: PayoutLine = info.checkStopped
    ? {
        tone: 'warning',
        text: isSeller
          ? `Payout ${amount}is being processed. Pull down to refresh.`
          : 'Payment to the seller is being processed.',
        ticking: false,
      }
    : {
        tone: 'warning',
        text: isSeller ? `Payout ${amount}is being sent...` : 'Releasing payment to the seller...',
        ticking: false,
      };

  if (isSeller && info.payoutRetrying) {
    const reason = info.payoutErrorMessage?.trim();
    return {
      tone: 'danger',
      text: reason ? `Payout retrying: ${reason}` : 'Payout retrying. We try again every hour.',
      ticking: false,
    };
  }

  switch (info.escrowStatus) {
    case 'Locked': {
      const unlockAt = info.unlockAt ? new Date(info.unlockAt).getTime() : NaN;
      if (Number.isNaN(unlockAt)) return { tone: 'warning', text: 'Payment held in escrow', ticking: false };
      const seconds = (unlockAt - now.getTime()) / 1000;
      if (seconds <= 0) return sending;
      const countdown = formatReleaseCountdown(seconds);
      return {
        tone: 'warning',
        text: isSeller ? `Payout ${amount}in ${countdown}` : `Payment held. Released to the seller in ${countdown}`,
        ticking: true,
      };
    }
    case 'Releasing':
      return sending;
    case 'Released': {
      const paid = isSeller ? info.payoutAmount ?? info.netPayout : null;
      const paidText = paid ? `${formatPrice(paid)} ` : '';
      return {
        tone: 'success',
        text: isSeller
          ? `Payout ${paidText}sent${info.payoutCode ? ` · ${info.payoutCode}` : ''}`
          : 'Payment released to the seller',
        ticking: false,
      };
    }
    case 'Disputed':
      return { tone: 'danger', text: 'Payment frozen while the dispute is reviewed', ticking: false };
    case 'Refunded':
      return { tone: 'danger', text: 'Payment refunded to the buyer', ticking: false };
    default:
      return null;
  }
}

// Trang Giao dịch và Dashboard admin (thiết kế lại 4/12): tiền của mỗi đơn đang ở đâu, bước tự động tiếp theo
// là gì, lúc nào, và các việc đang chờ trên Dashboard. Logic thuần, test bằng run-admin-ops-test.
import type { AdminAttentionItemDto, AdminTransactionDto } from '@ticketshield/api-client';
import { formatEventDateTime, formatVND } from './formatters';

/** Thứ tự tab trên trang Giao dịch. Rỗng là tất cả. Cùng tên với MoneyStage của BE. */
export const MONEY_STAGE_KEYS = ['Held', 'PayingOut', 'PaidOut', 'Refund', 'Dispute', 'Review', 'NotPaid'] as const;
export type MoneyStageKey = (typeof MONEY_STAGE_KEYS)[number];

export const MONEY_STAGE_TAB: Record<MoneyStageKey, string> = {
  Held: 'Held',
  PayingOut: 'Paying out',
  PaidOut: 'Paid to seller',
  Refund: 'Refunds',
  Dispute: 'Disputes',
  Review: 'Organizer check',
  NotPaid: 'Not paid',
};

/** Chép quy tắc MoneyStages.Of của BE, cho dòng BE cũ chưa gửi `stage`. */
export const moneyStageOf = (tx: Pick<AdminTransactionDto, 'status' | 'payoutStatus'> & { stage?: string }): MoneyStageKey => {
  if (tx.stage && (MONEY_STAGE_KEYS as readonly string[]).includes(tx.stage)) return tx.stage as MoneyStageKey;
  switch (tx.status) {
    case 'Locked':
      return tx.payoutStatus === 'Failed' ? 'PayingOut' : 'Held';
    case 'Releasing':
      return 'PayingOut';
    case 'Released':
      return 'PaidOut';
    case 'RefundQueued':
    case 'Refunded':
      return 'Refund';
    case 'Disputed':
      return 'Dispute';
    case 'TransferNeedsReview':
      return 'Review';
    default:
      return 'NotPaid';
  }
};

export type LocationTone = 'held' | 'toSeller' | 'seller' | 'toBuyer' | 'buyer' | 'none';

/** Cột "Money is": một cụm ngắn, tông màu theo chỗ tiền đang nằm. */
export const moneyLocation = (
  tx: Pick<AdminTransactionDto, 'status' | 'payoutStatus'> & { stage?: string }
): { label: string; tone: LocationTone } => {
  switch (moneyStageOf(tx)) {
    case 'Held':
      return { label: 'Held by platform', tone: 'held' };
    case 'PayingOut':
      return { label: 'Going to seller', tone: 'toSeller' };
    case 'PaidOut':
      return { label: 'With seller', tone: 'seller' };
    case 'Refund':
      return tx.status === 'Refunded'
        ? { label: 'Back with buyer', tone: 'buyer' }
        : { label: 'Going back to buyer', tone: 'toBuyer' };
    case 'Dispute':
      return { label: 'Held: dispute', tone: 'held' };
    case 'Review':
      return { label: 'Held: organizer check', tone: 'held' };
    default:
      return { label: 'Not received', tone: 'none' };
  }
};

const MINUTE_MS = 60 * 1000;

/** "in 3h 20m", "in 2d 4h", "in <1m"; đã tới giờ thì "due now". */
export const relativeTime = (at: string | null | undefined, now: Date): string | null => {
  if (!at) return null;
  const time = new Date(at).getTime();
  if (Number.isNaN(time)) return null;
  const diff = time - now.getTime();
  if (diff <= 0) return 'due now';
  const totalMinutes = Math.floor(diff / MINUTE_MS);
  if (totalMinutes < 1) return 'in <1m';
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `in ${days}d ${hours}h`;
  if (hours > 0) return `in ${hours}h ${minutes}m`;
  return `in ${minutes}m`;
};

export interface NextStep {
  /** Câu ngắn: hệ thống sẽ làm gì. */
  text: string;
  /** Lúc nào, dạng "in 3h 20m"; null khi không có giờ cụ thể. */
  when: string | null;
  /** Ngày giờ đầy đủ cho tooltip. */
  at: string | null;
  /** Đơn đã xong: không còn bước nào. */
  done: boolean;
}

type NextStepFields = Pick<
  AdminTransactionDto,
  'status' | 'payoutStatus' | 'unlockAt' | 'transferReviewDecideAt' | 'disputeAutoDecideAt' | 'payoutNextRetryAt' | 'organizerRevokePending'
> & { stage?: string };

const step = (text: string, at: string | null | undefined, now: Date): NextStep => ({
  text,
  when: relativeTime(at, now),
  at: at ?? null,
  done: false,
});

/**
 * BR-G07: mỗi khoản tiền đang giữ có một việc mặc định và một hạn. Cột "Next step" ghi đúng việc đó,
 * để admin thấy tiền không kẹt: đơn nào cũng có bước tiếp theo, hoặc đã xong.
 */
export const nextStep = (tx: NextStepFields, now: Date): NextStep => {
  switch (tx.status) {
    case 'Pending':
      return step('Waiting for the buyer to pay', null, now);
    case 'Locked':
      if (tx.payoutStatus === 'Failed') return step('Retries the payout', tx.payoutNextRetryAt, now);
      return tx.unlockAt ? step('Pays the seller', tx.unlockAt, now) : step('Waiting for the ticket transfer', null, now);
    case 'Releasing':
      return step('Sending the money to the seller', null, now);
    case 'Disputed':
      return tx.disputeAutoDecideAt
        ? step('Decided automatically', tx.disputeAutoDecideAt, now)
        : step('Waiting for a moderator', null, now);
    case 'TransferNeedsReview':
      return tx.transferReviewDecideAt
        ? step('Refunds in full unless the organizer confirms', tx.transferReviewDecideAt, now)
        : step('Asking the organizer', null, now);
    case 'RefundQueued':
      return step('Sending the refund to the buyer', null, now);
    case 'Refunded':
      return tx.organizerRevokePending
        ? step('Asking the organizer to revoke the ticket', null, now)
        : { text: 'Done', when: null, at: null, done: true };
    case 'Released':
      return { text: 'Done', when: null, at: null, done: true };
    default:
      return { text: 'Nothing received', when: null, at: null, done: true };
  }
};

// ── Dashboard: các việc đang chờ ──

export interface AttentionLine {
  key: string;
  /** "2 disputes open" */
  title: string;
  /** Hệ thống sẽ làm gì, lúc nào. */
  detail: string;
  /** Mở đúng danh sách. */
  to: string;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const at = (value: string | null, now: Date): string => {
  const rel = relativeTime(value, now);
  if (!value || !rel) return '';
  return rel === 'due now' ? 'now' : `${rel} (${formatEventDateTime(value)})`;
};

/** Một dòng cho mỗi loại việc BE trả. Loại lạ vẫn hiện, ghi nguyên tên. */
export const attentionLine = (item: AdminAttentionItemDto, now: Date): AttentionLine => {
  const money = formatVND(item.amount);
  const when = at(item.nextActionAt, now);
  switch (item.key) {
    case 'disputes':
      return {
        key: item.key,
        title: `${plural(item.count, 'dispute', 'disputes')} open · ${money}`,
        detail: when ? `The oldest is decided automatically ${when}` : 'Waiting for a moderator',
        to: '/admin/disputes',
      };
    case 'unmatchedMoney':
      return {
        key: item.key,
        title: `${plural(item.count, 'transfer', 'transfers')} without an order · ${money}`,
        detail: when ? `Match it to an order, or it goes back to the sender ${when}` : 'Match it to an order',
        to: '/admin/transactions?view=incoming',
      };
    case 'unverifiedMoney':
      return {
        key: item.key,
        title: `${plural(item.count, 'transfer', 'transfers')} being confirmed with SePay · ${money}`,
        detail: when ? `Asked again ${when}` : 'Asked again shortly',
        to: '/admin/transactions?view=incoming',
      };
    case 'payoutRetry':
      return {
        key: item.key,
        title: `${plural(item.count, 'payout', 'payouts')} to retry · ${money}`,
        detail: when ? `Next try ${when}; the seller was told` : 'Retried every hour; the seller was told',
        to: '/admin/transactions?stage=PayingOut',
      };
    case 'transferReview':
      return {
        key: item.key,
        title: `${plural(item.count, 'transfer', 'transfers')} waiting for the organizer · ${money}`,
        detail: when ? `Refunded in full ${when} unless confirmed` : 'Asking the organizer every minute',
        to: '/admin/transactions?stage=Review',
      };
    case 'refunds':
      return {
        key: item.key,
        title: `${plural(item.count, 'refund', 'refunds')} being sent · ${money}`,
        detail: 'Sent within a minute',
        to: '/admin/transactions?stage=Refund',
      };
    case 'missingPayoutAccount':
      return {
        key: item.key,
        title: `${plural(item.count, 'payout', 'payouts')} waiting for a bank account · ${money}`,
        detail: 'The seller is reminded every day; paid as soon as the account is added',
        to: '/admin/transactions?stage=Held',
      };
    case 'openSupportRequests':
      return {
        key: item.key,
        title: `${plural(item.count, 'escalated support request', 'escalated support requests')} waiting for Admin`,
        detail: 'Escalated by Moderator for Admin review',
        to: '/admin/support',
      };
    case 'failedEmails':
      return {
        key: item.key,
        title: `${plural(item.count, 'failed email', 'failed emails')} in outbox`,
        detail: 'Check support requests to resend failed customer emails',
        to: '/admin/support',
      };
    default:
      return {
        key: item.key,
        title: item.amount > 0 ? `${item.count} ${item.key} · ${money}` : `${item.count} ${item.key}`,
        detail: when,
        to: '/admin/transactions',
      };
  }
};

// ── Dashboard: thanh chia tiền vào ──

export interface InflowPart {
  key: 'held' | 'paidOut' | 'refunded' | 'revenue';
  label: string;
  amount: number;
  /** Phần trăm của tiền vào, 0..100. */
  share: number;
}

/**
 * Tiền vào chia 4 phần, cộng lại đúng bằng tiền vào (BE chia từng đơn: Inflow = Held + Paid out + Refunded + Net revenue).
 * Tiền vào bằng 0 thì mọi phần 0%.
 */
export const inflowParts = (r: {
  totalInflow?: number;
  totalHeldInEscrow?: number;
  totalPayout?: number;
  totalRefundedAmount: number;
  totalNetRevenue: number;
}): InflowPart[] => {
  const inflow = r.totalInflow ?? 0;
  const share = (amount: number) => (inflow > 0 ? (amount / inflow) * 100 : 0);
  return [
    { key: 'held', label: 'Held', amount: r.totalHeldInEscrow ?? 0 },
    { key: 'paidOut', label: 'Paid to sellers', amount: r.totalPayout ?? 0 },
    { key: 'refunded', label: 'Refunded', amount: r.totalRefundedAmount },
    { key: 'revenue', label: 'Platform revenue', amount: r.totalNetRevenue },
  ].map((part) => ({ ...part, share: share(part.amount) })) as InflowPart[];
};

// ── Xuất CSV trang Giao dịch ──

const csvCell = (value: string | number | null | undefined): string => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Các dòng đang lọc ra CSV: số tiền để số thô (không dấu chấm) để mở bằng Excel cộng được. */
export const transactionsCsv = (rows: AdminTransactionDto[], now: Date): string => {
  const header = [
    'Created', 'Payment code', 'Event', 'Ticket', 'Buyer', 'Seller', 'Buyer paid', 'Seller gets',
    'Money is', 'Next step', 'Next step at', 'Escrow status', 'Payout status', 'Payout code', 'Simulated',
  ];
  const lines = rows.map((tx) => {
    const next = nextStep(tx, now);
    return [
      tx.createdAt, tx.paymentReference, tx.eventName, tx.newTicketCode || tx.originalTicketCode, tx.buyerName, tx.sellerName,
      tx.totalBuyerPaid, tx.netSellerPayout, moneyLocation(tx).label, next.text, next.at, tx.status, tx.payoutStatus,
      tx.payoutCode, tx.isSimulated ? 'yes' : '',
    ].map(csvCell).join(',');
  });
  return [header.join(','), ...lines].join('\r\n');
};

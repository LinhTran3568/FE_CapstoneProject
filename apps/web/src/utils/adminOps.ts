// Logic thuần cho các trang Admin (US-11.1: SCRUM-335, 337, 339).
// Không gọi API, không đụng React: test được bằng npm run test:admin.
import type {
  AdminListingDto,
  AdminListingsParams,
  AdminTransactionDto,
  AdminTransactionsParams,
  DailyRevenueDto,
  EventTransactionAnalyticsDto,
} from '@ticketshield/api-client';
import { formatEventDateTime, formatVND } from './formatters';
import { MONEY_STAGE_KEYS } from './moneyStage';
import { ESCROW_STATUS_LABEL, LISTING_STATUS_LABEL, PAYOUT_STATUS_LABEL, VERIFICATION_STATUS_LABEL } from './moneyStatus';

// ── Tiền ──

/** Dùng lại formatVND của web cho cùng một kiểu ghi tiền. Chưa có số thì ra "—". */
export const formatMoney = (amount?: number | null): string =>
  amount === null || amount === undefined ? '—' : formatVND(amount);

// ── Giao dịch ký quỹ ──

const MINUTE_MS = 60 * 1000;

const countdown = (diff: number): string => {
  const totalMinutes = Math.floor(diff / MINUTE_MS);
  if (totalMinutes < 1) return 'in <1m';
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `in ${days}d ${hours}h`;
  if (hours > 0) return `in ${hours}h ${minutes}m`;
  return `in ${minutes}m`;
};

/**
 * BR-E08: đơn TransferNeedsReview được hỏi lại BTC mỗi phút, tới hạn thì tự hoàn 100%.
 * Ghi thời gian còn lại tới lúc tự quyết; chưa có hạn (worker chưa xem lần nào) thì ghi đang hỏi.
 */
export const transferReviewLabel = (
  tx: Pick<AdminTransactionDto, 'status' | 'transferReviewDecideAt'>,
  now: Date
): string | null => {
  if (tx.status !== 'TransferNeedsReview') return null;
  if (!tx.transferReviewDecideAt) return 'Checking with organizer';
  const at = new Date(tx.transferReviewDecideAt);
  if (Number.isNaN(at.getTime())) return 'Checking with organizer';
  const diff = at.getTime() - now.getTime();
  return diff > 0 ? `Auto-decision ${countdown(diff)}` : 'Auto-decision due';
};

/** Giao dịch còn giữ tiền thì đếm ngược tới lúc mở khoá, ngược lại ghi ngày giờ mở khoá. */
export const unlockLabel = (
  tx: Pick<AdminTransactionDto, 'status' | 'unlockAt'> & Partial<Pick<AdminTransactionDto, 'transferReviewDecideAt'>>,
  now: Date
): string => {
  const review = transferReviewLabel(tx, now);
  if (review) return review;
  if (!tx.unlockAt) return '—';
  const at = new Date(tx.unlockAt);
  if (Number.isNaN(at.getTime())) return '—';

  const diff = at.getTime() - now.getTime();
  if (tx.status === 'Locked' && diff > 0) return countdown(diff);
  return formatEventDateTime(tx.unlockAt);
};

export interface MoneySplit {
  ticketPrice: number;
  buyerFee: number;
  buyerPaid: number;
  sellerFee: number;
  sellerReceives: number;
  platformKeeps: number;
}

type MoneyFields = Pick<
  AdminTransactionDto,
  'originalTicketPrice' | 'buyerFee' | 'sellerFee' | 'totalBuyerPaid' | 'netSellerPayout'
>;

/** Đọc thẳng số BE trả, chỉ tự tính phần sàn giữ = phí người mua + phí người bán. */
export const moneySplit = (tx: MoneyFields): MoneySplit => ({
  ticketPrice: tx.originalTicketPrice,
  buyerFee: tx.buyerFee,
  buyerPaid: tx.totalBuyerPaid,
  sellerFee: tx.sellerFee,
  sellerReceives: tx.netSellerPayout,
  platformKeeps: tx.buyerFee + tx.sellerFee,
});

// ── Tiền của một đơn đang ở đâu (rà soát dòng tiền 2/12, mục 4.2) ──

/** Người mua chưa từng trả tiền vào sàn: số tiền của đơn chỉ là giá, không phải tiền đã nhận. */
const NO_MONEY_STATUSES: readonly string[] = ['Pending', 'Expired', 'Cancelled'];
const CLOSED_STATUSES: readonly string[] = ['Released', 'Refunded'];

export const moneyNeverArrived = (status?: string | null): boolean => !!status && NO_MONEY_STATUSES.includes(status);

export type OrderMoneyLineKey = 'in' | 'paidOut' | 'refunded' | 'held' | 'revenue';

export interface OrderMoneyLine {
  key: OrderMoneyLineKey;
  label: string;
  /** null khi BE chưa gửi số này. */
  amount: number | null;
}

export interface OrderMoneyView {
  /** false khi tiền chưa từng vào sàn: các số hiện mờ. */
  received: boolean;
  /** Một câu: tiền đang ở đâu, đơn chưa xong thì đang chờ gì. Trạng thái lạ thì rỗng. */
  summary: string;
  /** Luôn đủ 4 dòng: nhận, đã trả người bán, đã hoàn (kể cả 0), còn giữ hoặc doanh thu. */
  lines: OrderMoneyLine[];
}

type OrderMoneyFields = Pick<
  AdminTransactionDto,
  'status' | 'moneyIn' | 'moneyPaidOut' | 'moneyRefunded' | 'moneyHeld' | 'moneyRevenue' | 'disputeRefundAmount'
>;

const NO_MONEY_SUMMARY: Record<string, string> = {
  Pending: 'No money received: the buyer has not paid yet.',
  Expired: 'No money received: the hold ran out before the buyer paid.',
  Cancelled: 'No money received: the order was cancelled.',
};

const OPEN_SUMMARY: Record<string, string> = {
  Locked: 'Held until the hold window ends, then paid to the seller.',
  Releasing: 'Held while the payout to the seller is being sent.',
  Disputed: 'Held until the dispute is decided.',
  RefundQueued: 'Held until the refund to the buyer is sent.',
  TransferNeedsReview: 'Held while TicketShield re-checks the ticket transfer with the organizer every minute; refunded in full if it is not confirmed in time.',
};

const CLOSED_SUMMARY: Record<string, string> = {
  Released: 'Closed: the seller was paid, the platform keeps the rest as revenue.',
  Refunded: 'Closed: the buyer got the refund, the platform keeps what is left as revenue.',
};

/**
 * Tiền của đơn theo trạng thái, đọc thẳng số BE chia (cùng cách tính với các ô tổng):
 * Released là đã trả người bán + doanh thu, Refunded là đã hoàn + phần còn lại thành doanh thu,
 * đơn chưa xong là còn giữ + đang chờ gì, Pending/Expired/Cancelled là chưa nhận đồng nào.
 */
export const orderMoneyView = (tx: OrderMoneyFields): OrderMoneyView => {
  const received = !moneyNeverArrived(tx.status);
  const closed = CLOSED_STATUSES.includes(tx.status);
  const amount = (value: number | undefined) => (received ? value ?? null : 0);

  let summary = NO_MONEY_SUMMARY[tx.status] ?? CLOSED_SUMMARY[tx.status] ?? OPEN_SUMMARY[tx.status] ?? '';
  if (tx.status === 'RefundQueued' && typeof tx.disputeRefundAmount === 'number') {
    summary = `Held until the refund of ${formatMoney(tx.disputeRefundAmount)} to the buyer is sent.`;
  }

  return {
    received,
    summary,
    lines: [
      { key: 'in', label: 'Received from buyer', amount: amount(tx.moneyIn) },
      { key: 'paidOut', label: 'Paid to seller', amount: amount(tx.moneyPaidOut) },
      { key: 'refunded', label: 'Refunded to buyer', amount: amount(tx.moneyRefunded) },
      closed
        ? { key: 'revenue', label: 'Platform revenue', amount: amount(tx.moneyRevenue) }
        : { key: 'held', label: 'Held by platform', amount: amount(tx.moneyHeld) },
    ],
  };
};

export type TimelineKey = 'created' | 'transferred' | 'dispute' | 'unlock' | 'settled';

export interface TimelineStep {
  key: TimelineKey;
  label: string;
  /** Mốc chưa có ngày là chưa xảy ra. */
  at: string | null;
  /** Đã xảy ra: có ngày và ngày đó không ở tương lai. */
  done: boolean;
}

type TimelineFields = Pick<
  AdminTransactionDto,
  | 'createdAt'
  | 'transferredAt'
  | 'disputeDeadline'
  | 'disputeWaived'
  | 'disputeWaivedAt'
  | 'unlockAt'
  | 'refundedAt'
  | 'payoutStatus'
  | 'payoutProcessedAt'
>;

export const transactionTimeline = (tx: TimelineFields, now: Date): TimelineStep[] => {
  const step = (key: TimelineKey, label: string, at: string | null | undefined): TimelineStep => {
    const value = at ?? null;
    const time = value ? new Date(value).getTime() : NaN;
    return { key, label, at: value, done: !Number.isNaN(time) && time <= now.getTime() };
  };

  const dispute = tx.disputeWaived
    ? step('dispute', 'Dispute waived', tx.disputeWaivedAt)
    : step('dispute', 'Dispute window ends', tx.disputeDeadline);

  // Lần giải ngân lỗi cũng có payoutProcessedAt, nên chỉ Success mới tính là đã trả tiền.
  const settled = tx.refundedAt
    ? step('settled', 'Refunded', tx.refundedAt)
    : step('settled', 'Paid out', tx.payoutStatus === 'Success' ? tx.payoutProcessedAt : null);

  return [
    step('created', 'Created', tx.createdAt),
    step('transferred', 'Ticket transferred', tx.transferredAt),
    dispute,
    step('unlock', 'Unlocks', tx.unlockAt),
    settled,
  ];
};

/** Chỉ để lộ 4 số cuối. Số quá ngắn thì che hết. */
export const maskAccountNumber = (accountNumber?: string | null): string => {
  const value = (accountNumber ?? '').trim();
  if (!value) return '—';
  if (value.length <= 4) return '••••';
  return `••••${value.slice(-4)}`;
};

// ── Tin đăng và trần giá ──

export type CeilingVerdict = 'UNDER' | 'AT_CAP' | 'OVER';

export const VERDICT_LABEL: Record<CeilingVerdict, string> = {
  UNDER: 'Under cap',
  AT_CAP: 'At cap',
  OVER: 'Over cap',
};

/** Phần trăm làm tròn 1 chữ số lẻ, bỏ số 0 thừa. */
export const formatPercent = (value: number): string => `${Number.isFinite(value) ? +value.toFixed(1) : 0}%`;

/** Đọc cờ BE (BE làm tròn xuống giá trần). Vượt trần thắng bằng trần. */
export const ceilingVerdict = (
  listing: Pick<AdminListingDto, 'isAtPriceCeiling' | 'isPriceCeilingExceeded'>
): CeilingVerdict => {
  if (listing.isPriceCeilingExceeded) return 'OVER';
  if (listing.isAtPriceCeiling) return 'AT_CAP';
  return 'UNDER';
};

/** Trần lúc đăng tin khác trần hiện tại của sự kiện. Trần sự kiện bằng 0 là tin thiếu sự kiện, bỏ qua. */
export const capChanged = (
  listing: Pick<AdminListingDto, 'appliedMarkupPercentage' | 'eventMaxMarkupPercentage'>
): boolean =>
  listing.eventMaxMarkupPercentage > 0 &&
  listing.eventMaxMarkupPercentage !== listing.appliedMarkupPercentage;

export const listingGroupSaleLabel = (
  listing: Pick<AdminListingDto, 'bundleId' | 'bundleTotalTickets' | 'isBundleAllOrNothing'>
): 'Bundle' | 'Separately' | null => {
  if (!listing.bundleId && !(listing.bundleTotalTickets >= 2)) return null;
  return listing.isBundleAllOrNothing === false ? 'Separately' : 'Bundle';
};

// ── Dashboard ──

export type EventMetric = 'revenue' | 'gmv';

type EventMetricFields = Pick<
  EventTransactionAnalyticsDto,
  'eventId' | 'eventName' | 'totalPlatformRevenue' | 'totalTransactionVolume'
>;

export const topEvents = <T extends EventMetricFields>(
  events: T[],
  metric: EventMetric,
  limit = 8
): Array<T & { value: number }> =>
  events
    .map((e) => ({ ...e, value: metric === 'revenue' ? e.totalPlatformRevenue : e.totalTransactionVolume }))
    .filter((e) => e.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);

export type DashboardRange = 'Today' | '7d' | '30d' | 'All';

/** Số ngày của khoảng (tính cả hôm nay). All thì không có. */
const RANGE_DAYS: Record<Exclude<DashboardRange, 'All'>, number> = { Today: 1, '7d': 7, '30d': 30 };

// ── Ngày theo giờ Việt Nam ──
// BE lọc và gom tiền theo ngày tạo đơn tính giờ Việt Nam (UTC+7, không đổi giờ theo mùa), nên mốc ngày ở đây
// cũng tính theo giờ Việt Nam: máy admin đặt múi giờ nào thì khoảng ngày vẫn như nhau.

const DAY_MS = 24 * 60 * MINUTE_MS;
const VIETNAM_OFFSET_MS = 7 * 60 * MINUTE_MS;

/** Ngày `yyyy-MM-dd` theo giờ Việt Nam của một thời điểm. */
const vietnamDay = (at: Date): string => new Date(at.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);

/** 00:00 giờ Việt Nam của ngày `yyyy-MM-dd`, cộng thêm `addDays` ngày (số âm là lùi lại). */
const vietnamMidnight = (day: string, addDays = 0): Date =>
  new Date(Date.parse(`${day}T00:00:00Z`) - VIETNAM_OFFSET_MS + addDays * DAY_MS);

const RANGE_NOTE: Record<DashboardRange, string> = {
  Today: 'today',
  '7d': 'last 7 days, today included',
  '30d': 'last 30 days, today included',
  All: 'all orders',
};

/** Chú thích dưới các ô tiền: số đếm theo ngày tạo đơn, giờ Việt Nam. Có khoảng ngày thì ghi thêm khoảng. */
export const orderDateNote = (range?: DashboardRange): string =>
  range ? `By order date (Vietnam time): ${RANGE_NOTE[range]}` : 'By order date (Vietnam time)';

/** Today, 7d và 30d tính cả hôm nay, bắt đầu từ 00:00 giờ Việt Nam. */
export const rangeToDates = (range: DashboardRange, now: Date): { fromDate?: string } => {
  if (range === 'All') return {};
  const days = RANGE_DAYS[range];
  return { fromDate: vietnamMidnight(vietnamDay(now), -(days - 1)).toISOString() };
};

/**
 * Khoảng liền trước, cùng số ngày, để so tiền vào với kỳ trước. All thì không có kỳ trước.
 * Today so với hôm qua, 7d so với 7 ngày trước đó.
 */
export const previousRangeDates = (range: DashboardRange, now: Date): { fromDate: string; toDate: string } | null => {
  if (range === 'All') return null;
  const days = RANGE_DAYS[range];
  const start = vietnamMidnight(vietnamDay(now), -(days - 1));
  return {
    fromDate: new Date(start.getTime() - days * DAY_MS).toISOString(),
    toDate: new Date(start.getTime() - 1).toISOString(),
  };
};

/** Phần trăm thay đổi so với kỳ trước, làm tròn số nguyên. Kỳ trước bằng 0 thì không so được. */
export const percentChange = (current: number, previous: number): number | null =>
  previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;

// ── Biểu đồ doanh thu theo ngày (SCRUM-391) ──

export interface RevenueTrendPoint {
  /** `yyyy-MM-dd` theo giờ Việt Nam, cùng dạng với `DailyRevenueDto.date` của BE. */
  date: string;
  netRevenue: number;
  gmv: number;
}

/**
 * Đủ từng ngày từ đầu khoảng tới hôm nay (giờ Việt Nam), ngày BE không trả thì bằng 0.
 * 7d và 30d bắt đầu giống `rangeToDates`. All bắt đầu từ ngày sớm nhất có doanh thu,
 * chưa có ngày nào thì trả mảng rỗng.
 */
export const buildRevenueTrend = (
  range: DashboardRange,
  daily: DailyRevenueDto[] | undefined,
  now: Date
): RevenueTrendPoint[] => {
  const rows = daily ?? [];
  const byDay = new Map(rows.map((row) => [row.date, row]));
  const today = vietnamDay(now);

  let start: string;
  if (range === 'All') {
    const first = rows.map((row) => row.date).filter((date) => DATE_RE.test(date)).sort()[0];
    if (!first) return [];
    start = first;
  } else {
    start = vietnamDay(vietnamMidnight(today, -(RANGE_DAYS[range] - 1)));
  }

  // Đếm ngày trên lịch (mốc UTC 00:00 của từng ngày) nên không lệch vì múi giờ của máy.
  const points: RevenueTrendPoint[] = [];
  const last = Date.parse(`${today}T00:00:00Z`);
  for (let at = Date.parse(`${start}T00:00:00Z`); at <= last; at += DAY_MS) {
    const key = new Date(at).toISOString().slice(0, 10);
    const row = byDay.get(key);
    points.push({ date: key, netRevenue: row?.netRevenue ?? 0, gmv: row?.gmv ?? 0 });
  }
  return points;
};

/** `2026-11-13` → `13/11`, cho trục ngày. */
export const dayLabel = (date: string): string => {
  const [, m, d] = date.split('-');
  return d && m ? `${d}/${m}` : date;
};

/** Tiền rút gọn cho trục dọc: 765.400 → `765k`, 1.250.000 → `1.3M`. Ô chú thích vẫn ghi đủ bằng `formatMoney`. */
export const formatCompactVnd = (amount: number): string => {
  const abs = Math.abs(amount);
  if (abs >= 1_000_000_000) return `${+(amount / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${+(amount / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(amount / 1_000)}k`;
  return String(amount);
};

// ── Bộ lọc trên URL ──

const DEFAULT_PAGE_SIZE = 20;
const DEFAULT_LISTING_PAGE_SIZE = 5;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LISTING_STATUSES = ['Draft', ...Object.keys(LISTING_STATUS_LABEL)];

const readPage = (value: string | null) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
};

const readSize = (value: string | null, defaultSize = DEFAULT_PAGE_SIZE) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : defaultSize;
};

const readDate = (value: string | null) => {
  if (!value || !DATE_RE.test(value)) return '';
  return Number.isNaN(new Date(`${value}T00:00:00`).getTime()) ? '' : value;
};

const oneOf = (allowed: readonly string[], value: string | null) =>
  value && allowed.includes(value) ? value : '';

const readGuid = (value: string | null) => (value && GUID_RE.test(value) ? value : '');

/** "YYYY-MM-DD" → 00:00:00.000 hoặc 23:59:59.999 giờ Việt Nam của ngày đó, dạng ISO. */
const dayBoundaryIso = (value: string, end: boolean): string | undefined => {
  if (!value) return undefined;
  const start = vietnamMidnight(value);
  return (end ? new Date(start.getTime() + DAY_MS - 1) : start).toISOString();
};

/** Đổi bộ lọc thì về trang 1. Chỉ đổi trang thì giữ nguyên bộ lọc. */
export const withFilter = <T extends { page: number }>(filters: T, patch: Partial<T>): T =>
  'page' in patch ? { ...filters, ...patch } : { ...filters, ...patch, page: 1 };

const writeCommon = (search: URLSearchParams, f: { page: number; size: number; keyword: string }, defaultSize = DEFAULT_PAGE_SIZE) => {
  if (f.page !== 1) search.set('page', String(f.page));
  if (f.size !== defaultSize) search.set('size', String(f.size));
  if (f.keyword) search.set('q', f.keyword);
};

const writeDates = (search: URLSearchParams, f: { from: string; to: string }) => {
  if (f.from) search.set('from', f.from);
  if (f.to) search.set('to', f.to);
};

export interface TransactionFilters {
  page: number;
  size: number;
  keyword: string;
  /** Tab: tiền đang ở đâu (MoneyStage). Rỗng là tất cả. */
  stage: string;
  eventId: string;
  status: string;
  payoutStatus: string;
  holdOnly: boolean;
  from: string;
  to: string;
}

export const readTransactionFilters = (search: URLSearchParams): TransactionFilters => ({
  page: readPage(search.get('page')),
  size: readSize(search.get('size')),
  keyword: search.get('q') ?? '',
  stage: oneOf(MONEY_STAGE_KEYS, search.get('stage')),
  eventId: readGuid(search.get('eventId')),
  status: oneOf(Object.keys(ESCROW_STATUS_LABEL), search.get('status')),
  payoutStatus: oneOf(Object.keys(PAYOUT_STATUS_LABEL), search.get('payout')),
  holdOnly: search.get('hold') === '1',
  from: readDate(search.get('from')),
  to: readDate(search.get('to')),
});

/** Bỏ giá trị mặc định cho URL gọn. */
export const writeTransactionFilters = (f: TransactionFilters): string => {
  const search = new URLSearchParams();
  writeCommon(search, f);
  if (f.stage) search.set('stage', f.stage);
  if (f.eventId) search.set('eventId', f.eventId);
  if (f.status) search.set('status', f.status);
  if (f.payoutStatus) search.set('payout', f.payoutStatus);
  if (f.holdOnly) search.set('hold', '1');
  writeDates(search, f);
  return search.toString();
};

export const toTransactionParams = (f: TransactionFilters): AdminTransactionsParams => ({
  page: f.page,
  size: f.size,
  keyword: f.keyword.trim() || undefined,
  stage: f.stage || undefined,
  eventId: f.eventId || undefined,
  status: f.status || undefined,
  payoutStatus: f.payoutStatus || undefined,
  inSettlementBufferOnly: f.holdOnly || undefined,
  fromDate: dayBoundaryIso(f.from, false),
  toDate: dayBoundaryIso(f.to, true),
});

export type ListingType = 'all' | 'single' | 'combo';

export interface ListingFilters {
  page: number;
  size: number;
  keyword: string;
  type: ListingType;
  status: string;
  verification: string;
  eventId: string;
  sellerId: string;
  atCapOnly: boolean;
  from: string;
  to: string;
}

export const readListingFilters = (search: URLSearchParams): ListingFilters => ({
  page: readPage(search.get('page')),
  size: readSize(search.get('size'), DEFAULT_LISTING_PAGE_SIZE),
  keyword: search.get('q') ?? '',
  type: (oneOf(['single', 'combo'], search.get('type')) || 'all') as ListingType,
  status: oneOf(LISTING_STATUSES, search.get('status')),
  verification: oneOf(Object.keys(VERIFICATION_STATUS_LABEL), search.get('verification')),
  eventId: readGuid(search.get('eventId')),
  sellerId: readGuid(search.get('sellerId')),
  atCapOnly: search.get('cap') === '1',
  from: readDate(search.get('from')),
  to: readDate(search.get('to')),
});

export const writeListingFilters = (f: ListingFilters): string => {
  const search = new URLSearchParams();
  writeCommon(search, f, DEFAULT_LISTING_PAGE_SIZE);
  if (f.type !== 'all') search.set('type', f.type);
  if (f.status) search.set('status', f.status);
  if (f.verification) search.set('verification', f.verification);
  if (f.eventId) search.set('eventId', f.eventId);
  if (f.sellerId) search.set('sellerId', f.sellerId);
  if (f.atCapOnly) search.set('cap', '1');
  writeDates(search, f);
  return search.toString();
};

export const toListingParams = (f: ListingFilters): AdminListingsParams => ({
  page: f.page,
  size: f.size,
  keyword: f.keyword.trim() || undefined,
  status: f.status || undefined,
  verificationStatus: f.verification || undefined,
  isBundleOnly: f.type === 'combo' || undefined,
  isSingleOnly: f.type === 'single' || undefined,
  isAtPriceCeilingOnly: f.atCapOnly || undefined,
  eventId: f.eventId || undefined,
  sellerId: f.sellerId || undefined,
  fromDate: dayBoundaryIso(f.from, false),
  toDate: dayBoundaryIso(f.to, true),
});

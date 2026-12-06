// US-11.1 (SCRUM-335, 337, 339): test logic trang Admin. Chay bang: npm run test:admin
// Co dinh mui gio Viet Nam de ngay gio va khoang ngay giong nhau tren moi may.
process.env.TZ = 'Asia/Ho_Chi_Minh';
const assert = require('node:assert/strict');

const money = () => require('../utils/moneyStatus');
const ops = () => require('../utils/adminOps');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// Gio co dinh de test dem nguoc va khoang ngay khong phu thuoc may chay.
const NOW = new Date('2026-11-15T10:00:00+07:00');
const plus = (ms) => new Date(NOW.getTime() + ms).toISOString();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// ---------- So tai khoan nhan tien (BR-E04) ----------
test('so tai khoan nhan tien: chi nhan 6-19 chu so', () => {
  const { isValidPayoutAccountNumber } = require('../utils/payoutAccount');
  for (const ok of ['123456', '0329952127', '1234567890123456789', ' 0938434102 ']) {
    assert.equal(isValidPayoutAccountNumber(ok), true, ok);
  }
  for (const bad of ['12345', '12345678901234567890', '0329-952-127', '0329 952127', 'ABC123456', '', null, undefined]) {
    assert.equal(isValidPayoutAccountNumber(bad), false, String(bad));
  }
});

// ---------- Trang doanh thu nguoi ban (C4) ----------
test('transaction history includes unpaid-out disputes and closed payout cases without duplicate combo rows', () => {
  const { sellerRevenueEntries, filterSellerRevenueEntries } = require('../utils/sellerPayout');
  const listing = (id, code, disputeId, escrowStatus, payoutCode) => ({
    listingId: id, originalTicketCode: code, disputeId, escrowStatus, payoutCode,
    eventName: 'Concert', createdAt: '2026-12-01T00:00:00Z',
  });
  const listings = [
    listing('open-a', 'A', 'open', 'Disputed'),
    listing('open-b', 'B', 'open', 'Disputed'),
    listing('closed', 'C', 'closed', 'Released', 'PAID-C'),
    listing('refund', 'D', 'refunded', 'Refunded'),
    listing('ordinary', 'E', null, 'Released'),
  ];
  const payouts = [
    { payoutId: 'p1', payoutCode: 'PAID-C', ticketCodes: ['X', 'C'], originalTicketCode: 'X', status: 'Success', createdAt: '2026-12-02T00:00:00Z' },
    { payoutId: 'p2', payoutCode: 'PAID-E', originalTicketCode: 'E', status: 'Failed', createdAt: '2026-12-02T00:00:00Z' },
  ];
  const entries = sellerRevenueEntries(listings, payouts);
  assert.equal(entries.length, 4);
  const disputes = filterSellerRevenueEntries(entries, 'Dispute', '');
  assert.equal(disputes.length, 1);
  assert.equal(disputes.find(row => row.id === 'dispute-open').disputes.length, 2);
  assert.equal(entries.find(row => row.payout?.payoutId === 'p1').disputes[0].disputeId, 'closed');
  assert.equal(disputes.some(row => row.disputes.some(ticket => ticket.escrowStatus !== 'Disputed')), false);
  assert.equal(filterSellerRevenueEntries(entries, 'Sent', '').length, 0);
  assert.equal(filterSellerRevenueEntries(entries, 'Success', '').length, 1);
  assert.equal(filterSellerRevenueEntries(entries, 'Failed', '').length, 1);
  assert.equal(filterSellerRevenueEntries(entries, 'Dispute', 'B').length, 1);
  assert.equal(filterSellerRevenueEntries(entries, 'Pending', '').length, 0);
});

test('legacy payout ticket codes match closed disputes when payoutCode is absent', () => {
  const { sellerRevenueEntries } = require('../utils/sellerPayout');
  const result = sellerRevenueEntries([
    { listingId: '1', originalTicketCode: 'CB-2', disputeId: 'case', createdAt: '2026-12-01' },
  ], [
    { payoutId: 'p', originalTicketCode: 'CB-1', ticketCodes: ['CB-1', 'CB-2'], status: 'Success', createdAt: '2026-12-02' },
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].disputes[0].disputeId, 'case');
});

test('revenue totals use actual successful transfers and net escrow shares without counting refunds as earnings', () => {
  const { sellerRevenueSummary } = require('../utils/sellerPayout');
  const listings = [
    { escrowStatus: 'Locked', netSellerPayout: 9000, bundleId: 'combo' },
    { escrowStatus: 'Locked', netSellerPayout: 9000, bundleId: 'combo' },
    { escrowStatus: 'Disputed', netSellerPayout: 4500 },
    { escrowStatus: 'RefundQueued', netSellerPayout: 9000, buyerRefundAmount: 10500, sellerRefundAmount: 9000 },
    { escrowStatus: 'Refunded', netSellerPayout: 9000, buyerRefundAmount: 10500, sellerRefundAmount: 9000 },
    { escrowStatus: 'Pending', netSellerPayout: 9000 },
    { escrowStatus: 'Released', payoutAmount: 18000, netSellerPayout: 20000 },
  ];
  const payouts = [
    { payoutId: 'combo-transfer', status: 'Success', amount: 18000 },
    { payoutId: 'failed-transfer', status: 'Failed', amount: 10000 },
    { payoutId: 'pending-transfer', status: 'Processing', amount: 5000 },
  ];
  assert.deepEqual(sellerRevenueSummary(listings, payouts), {
    paidOut: 18000, refundedSellerProceeds: 9000, successfulPayouts: 1, inEscrow: 22500, inDispute: 4500,
    escrowTickets: 3, disputedTickets: 1,
  });
  assert.equal(sellerRevenueSummary([{ escrowStatus: 'Locked', netSellerPayout: null }], []).inEscrow, null);
  assert.equal(sellerRevenueSummary([{ escrowStatus: 'Refunded', totalBuyerPaid: 10500, buyerRefundAmount: 10500 }], []).refundedSellerProceeds, null);
  assert.deepEqual(sellerRevenueSummary([], []), {
    paidOut: 0, refundedSellerProceeds: 0, successfulPayouts: 0, inEscrow: 0, inDispute: 0,
    escrowTickets: 0, disputedTickets: 0,
  });
});

test("tien dang giu cua nguoi ban: dung danh sach trang thai cua OrderMoney", () => {
  const { selectHoldingListings } = require("../utils/sellerPayout");
  const rows = [
    { listingId: "sold-paid", escrowStatus: "Released" },
    { listingId: "unsold", escrowStatus: null },
    { listingId: "hold", escrowStatus: "Pending", unlockAt: plus(HOUR) },
    { listingId: "dispute", escrowStatus: "Disputed" },
    { listingId: "late", escrowStatus: "Locked", unlockAt: plus(5 * HOUR) },
    { listingId: "soon", escrowStatus: "Locked", unlockAt: plus(HOUR) },
    { listingId: "review", escrowStatus: "TransferNeedsReview" },
    { listingId: "sending", escrowStatus: "Releasing", unlockAt: plus(-MIN) },
    { listingId: "refund", escrowStatus: "RefundQueued" },
  ];
  assert.deepEqual(selectHoldingListings(rows).map((r) => r.listingId),
    ["sending", "soon", "late", "dispute", "review", "refund"]);
});

test("tra tien loi thi hien ly do thay cho dong ho", () => {
  const { holdState } = require("../utils/sellerPayout");
  assert.deepEqual(holdState({ escrowStatus: "Locked", unlockAt: plus(HOUR) }), { kind: "countdown", unlockAt: plus(HOUR) });
  const failed = holdState({ escrowStatus: "Locked", unlockAt: plus(HOUR), payoutRetrying: true, payoutErrorMessage: "Account number not found" });
  assert.equal(failed.kind, "note");
  assert.equal(failed.text, "Payout retrying: Account number not found");
  assert.equal(holdState({ escrowStatus: "Locked", payoutRetrying: true }).text, "Payout retrying. We try again every hour.");
  assert.equal(holdState({ escrowStatus: "TransferNeedsReview" }).text, "Confirming the ticket transfer with the organizer.");
});

test("so tien: dang hoan cho nguoi mua thi khong hua tra, da tra thi lay so ngan hang gui", () => {
  const { expectedPayout, paidOutAmount } = require("../utils/sellerPayout");
  assert.equal(expectedPayout({ escrowStatus: "RefundQueued", netSellerPayout: 90000 }), null);
  assert.equal(expectedPayout({ escrowStatus: "Locked", netSellerPayout: 90000 }), 90000);
  assert.equal(expectedPayout({ escrowStatus: "Locked", netSellerPayout: null }), null);
  assert.equal(paidOutAmount({ payoutAmount: 50000, netSellerPayout: 90000, resalePrice: 100000 }), 50000);
  assert.equal(paidOutAmount({ payoutAmount: null, netSellerPayout: 90000, resalePrice: 100000 }), 90000);
  assert.equal(paidOutAmount({ payoutAmount: null, netSellerPayout: null, resalePrice: 100000 }), null);
});

// ---------- Nhan tien (moneyStatus) ----------
test('nhan giu tien du 10 trang thai dung chu cua trang doanh thu', () => {
  const { ESCROW_STATUS_LABEL, labelOf } = money();
  const want = {
    Pending: 'Awaiting payment',
    Locked: 'On hold',
    Releasing: 'Awaiting receipt',
    Released: 'Paid out',
    Refunded: 'Refunded',
    Disputed: 'In dispute',
    RefundQueued: 'Refunding',
    TransferNeedsReview: 'Needs review',
    Expired: 'Expired',
    Cancelled: 'Cancelled',
  };
  for (const [status, label] of Object.entries(want)) {
    assert.equal(labelOf(ESCROW_STATUS_LABEL, status), label, status);
  }
  assert.deepEqual(Object.keys(ESCROW_STATUS_LABEL).sort(), Object.keys(want).sort());
});

test('chi Released ra Paid out', () => {
  const { ESCROW_STATUS_LABEL, labelOf } = money();
  const paidOut = Object.keys(ESCROW_STATUS_LABEL).filter((s) => labelOf(ESCROW_STATUS_LABEL, s) === 'Paid out');
  assert.deepEqual(paidOut, ['Released']);
});

test('nhan giai ngan du 4 trang thai', () => {
  const { PAYOUT_STATUS_LABEL, labelOf } = money();
  assert.equal(labelOf(PAYOUT_STATUS_LABEL, 'Pending'), 'Pending');
  assert.equal(labelOf(PAYOUT_STATUS_LABEL, 'Processing'), 'Sending');
  assert.equal(labelOf(PAYOUT_STATUS_LABEL, 'Success'), 'Sent');
  assert.equal(labelOf(PAYOUT_STATUS_LABEL, 'Failed'), 'Could not send');
});

test('trang thai la tra nguyen van, khong ra Paid out', () => {
  const { ESCROW_STATUS_LABEL, labelOf } = money();
  assert.equal(labelOf(ESCROW_STATUS_LABEL, 'Frozen'), 'Frozen');
  assert.equal(labelOf(ESCROW_STATUS_LABEL, '7'), '7');
});

test('null va rong ra gach ngang', () => {
  const { PAYOUT_STATUS_LABEL, labelOf } = money();
  assert.equal(labelOf(PAYOUT_STATUS_LABEL, null), '—');
  assert.equal(labelOf(PAYOUT_STATUS_LABEL, undefined), '—');
  assert.equal(labelOf(PAYOUT_STATUS_LABEL, ''), '—');
});

test('nhan tin dang chep tu ListingStatusPill, Draft viet hoa', () => {
  const { LISTING_STATUS_LABEL, listingStatusLabel } = money();
  assert.equal(LISTING_STATUS_LABEL.Verified, 'ON SALE');
  assert.equal(listingStatusLabel('Verified'), 'ON SALE');
  assert.equal(listingStatusLabel('Transacting'), 'PROCESSING');
  assert.equal(listingStatusLabel('Sold'), 'SOLD');
  assert.equal(listingStatusLabel('Cancelled'), 'CANCELLED');
  assert.equal(listingStatusLabel('Expired'), 'EXPIRED');
  assert.equal(listingStatusLabel('Draft'), 'DRAFT');
  assert.equal(listingStatusLabel(null), '—');
});

test('nhan xac thuc tin dang', () => {
  const { VERIFICATION_STATUS_LABEL, labelOf } = money();
  assert.equal(labelOf(VERIFICATION_STATUS_LABEL, 'PendingOtp'), 'Awaiting OTP');
  assert.equal(labelOf(VERIFICATION_STATUS_LABEL, 'Verified'), 'Verified');
  assert.equal(labelOf(VERIFICATION_STATUS_LABEL, 'Rejected'), 'Rejected');
});

// ---------- Logic Admin (adminOps) ----------
const tx = (overrides = {}) => ({
  status: 'Locked',
  createdAt: plus(-2 * HOUR),
  transferredAt: plus(-2 * HOUR + MIN),
  disputeDeadline: plus(22 * HOUR),
  disputeWaived: false,
  disputeWaivedAt: null,
  unlockAt: plus(22 * HOUR),
  refundedAt: null,
  payoutStatus: null,
  payoutProcessedAt: null,
  originalTicketPrice: 1_000_000,
  buyerFee: 50_000,
  sellerFee: 50_000,
  totalBuyerPaid: 1_050_000,
  netSellerPayout: 950_000,
  ...overrides,
});

// 4.1 Tien
test('formatMoney dung formatVND co san', () => {
  assert.equal(ops().formatMoney(1_050_000), '1,050,000 ₫');
  assert.equal(ops().formatMoney(0), '0 ₫');
});

test('formatMoney null ra gach ngang, khong co dau do la', () => {
  assert.equal(ops().formatMoney(null), '—');
  assert.equal(ops().formatMoney(undefined), '—');
  assert.ok(!ops().formatMoney(123).includes('$'));
});

// 4.2 Gio mo khoa
test('Locked con 18 gio 20 phut ra in 18h 20m', () => {
  assert.equal(ops().unlockLabel(tx({ unlockAt: plus(18 * HOUR + 20 * MIN) }), NOW), 'in 18h 20m');
});

test('Locked con 45 phut ra in 45m', () => {
  assert.equal(ops().unlockLabel(tx({ unlockAt: plus(45 * MIN) }), NOW), 'in 45m');
});

test('Locked con 2 ngay 3 gio ra in 2d 3h', () => {
  assert.equal(ops().unlockLabel(tx({ unlockAt: plus(2 * DAY + 3 * HOUR) }), NOW), 'in 2d 3h');
});

test('Locked con duoi 1 phut ra in <1m', () => {
  assert.equal(ops().unlockLabel(tx({ unlockAt: plus(30 * 1000) }), NOW), 'in <1m');
});

test('Locked da qua gio mo khoa ra ngay gio', () => {
  assert.equal(ops().unlockLabel(tx({ unlockAt: plus(-1 * HOUR) }), NOW), '15 Nov 2026, 09:00');
});

test('Released ra ngay gio, khong dem nguoc', () => {
  assert.equal(ops().unlockLabel(tx({ status: 'Released', unlockAt: plus(5 * HOUR) }), NOW), '15 Nov 2026, 15:00');
});

test('BR-E08: don cho xac nhan chuyen ve dem nguoc toi luc tu quyet', () => {
  const review = (decideAt) => tx({ status: 'TransferNeedsReview', unlockAt: null, transferReviewDecideAt: decideAt });
  assert.equal(ops().unlockLabel(review(plus(23 * MIN)), NOW), 'Auto-decision in 23m');
  assert.equal(ops().unlockLabel(review(plus(-1 * MIN)), NOW), 'Auto-decision due');
  assert.equal(ops().unlockLabel(review(null), NOW), 'Checking with organizer');
  assert.equal(ops().transferReviewLabel(tx({ status: 'Locked', transferReviewDecideAt: plus(5 * MIN) }), NOW), null);
});

test('khong co unlockAt ra gach ngang', () => {
  assert.equal(ops().unlockLabel(tx({ unlockAt: null }), NOW), '—');
});

// 4.3 Phan bo tien va moc thoi gian
test('san giu bang phi nguoi mua cong phi nguoi ban', () => {
  const split = ops().moneySplit(tx());
  assert.deepEqual(split, {
    ticketPrice: 1_000_000,
    buyerFee: 50_000,
    buyerPaid: 1_050_000,
    sellerFee: 50_000,
    sellerReceives: 950_000,
    platformKeeps: 100_000,
  });
});

test('phan bo tien doc thang so BE tra, khong tu cong lai', () => {
  const split = ops().moneySplit(tx({ totalBuyerPaid: 1_050_001, netSellerPayout: 949_999 }));
  assert.equal(split.buyerPaid, 1_050_001);
  assert.equal(split.sellerReceives, 949_999);
});

// 4.3b Tien cua don dang o dau, theo trang thai (so BE chia, cung cach voi o tong)
const amounts = (view) => view.lines.map((line) => [line.key, line.amount]);
const comboMoney = { moneyIn: 262_500, moneyPaidOut: 90_000, disputeRefundAmount: 157_500 };

test('Released: da tra nguoi ban, phan con lai la doanh thu', () => {
  const view = ops().orderMoneyView(
    tx({ status: 'Released', moneyIn: 1_050_000, moneyPaidOut: 950_000, moneyRefunded: 0, moneyHeld: 0, moneyRevenue: 100_000 })
  );
  assert.equal(view.received, true);
  assert.ok(view.summary.startsWith('Closed: the seller was paid'));
  assert.deepEqual(amounts(view), [['in', 1_050_000], ['paidOut', 950_000], ['refunded', 0], ['revenue', 100_000]]);
});

test('Refunded mot ve cua combo: da hoan va phan con lai la doanh thu', () => {
  const view = ops().orderMoneyView(
    tx({ status: 'Refunded', ...comboMoney, moneyRefunded: 157_500, moneyHeld: 0, moneyRevenue: 15_000 })
  );
  assert.ok(view.summary.startsWith('Closed: the buyer got the refund'));
  assert.deepEqual(amounts(view), [['in', 262_500], ['paidOut', 90_000], ['refunded', 157_500], ['revenue', 15_000]]);
});

test('RefundQueued: con giu, ghi ro so tien dang cho hoan', () => {
  const view = ops().orderMoneyView(
    tx({ status: 'RefundQueued', ...comboMoney, moneyRefunded: 0, moneyHeld: 172_500, moneyRevenue: 0 })
  );
  assert.equal(view.summary, 'Held until the refund of 157,500 ₫ to the buyer is sent.');
  assert.deepEqual(amounts(view), [['in', 262_500], ['paidOut', 90_000], ['refunded', 0], ['held', 172_500]]);
  const noDispute = ops().orderMoneyView(tx({ status: 'RefundQueued', moneyIn: 63_000, moneyHeld: 63_000, disputeRefundAmount: null }));
  assert.equal(noDispute.summary, 'Held until the refund to the buyer is sent.');
});

test('don chua xong nao cung ghi con giu va dang cho gi', () => {
  for (const status of ['Locked', 'Releasing', 'Disputed', 'RefundQueued', 'TransferNeedsReview']) {
    const view = ops().orderMoneyView(tx({ status, moneyIn: 525_000, moneyPaidOut: 0, moneyRefunded: 0, moneyHeld: 525_000, moneyRevenue: 0 }));
    assert.equal(view.received, true, status);
    assert.ok(view.summary.startsWith('Held '), status);
    assert.deepEqual(view.lines.map((line) => line.key), ['in', 'paidOut', 'refunded', 'held'], status);
  }
});

test('Pending, Expired, Cancelled: chua nhan dong nao, so ve 0 va hien mo', () => {
  for (const status of ['Pending', 'Expired', 'Cancelled']) {
    const view = ops().orderMoneyView(tx({ status, moneyIn: 0, moneyPaidOut: 0, moneyRefunded: 0, moneyHeld: 0, moneyRevenue: 0 }));
    assert.equal(view.received, false, status);
    assert.ok(view.summary.startsWith('No money received'), status);
    assert.ok(view.lines.every((line) => line.amount === 0), status);
    assert.equal(ops().moneyNeverArrived(status), true, status);
  }
  for (const status of ['Locked', 'Released', 'Refunded', 'TransferNeedsReview', 'Frozen', null]) {
    assert.equal(ops().moneyNeverArrived(status), false, String(status));
  }
});

test('dong da hoan luon co mat, BE chua gui so thi ra gach ngang', () => {
  for (const status of [...Object.keys(money().ESCROW_STATUS_LABEL), 'Frozen']) {
    assert.ok(ops().orderMoneyView(tx({ status })).lines.some((line) => line.key === 'refunded'), status);
  }
  const old = ops().orderMoneyView(tx({ status: 'Released' }));
  assert.ok(old.lines.every((line) => line.amount === null));
  assert.equal(ops().formatMoney(old.lines[0].amount), '—');
  assert.equal(ops().orderMoneyView(tx({ status: 'Frozen' })).summary, '');
});

test('moc thoi gian dung thu tu, moc tuong lai chua xay ra', () => {
  const steps = ops().transactionTimeline(tx(), NOW);
  assert.deepEqual(steps.map((s) => s.key), ['created', 'transferred', 'dispute', 'unlock', 'settled']);
  assert.deepEqual(steps.map((s) => s.done), [true, true, false, false, false]);
  assert.equal(steps[2].label, 'Dispute window ends');
  assert.equal(steps[4].label, 'Paid out');
  assert.equal(steps[4].at, null);
});

test('nguoi mua bo quyen khieu nai thi doc disputeWaivedAt', () => {
  const waivedAt = plus(-1 * HOUR);
  const steps = ops().transactionTimeline(tx({ disputeWaived: true, disputeWaivedAt: waivedAt }), NOW);
  assert.equal(steps[2].label, 'Dispute waived');
  assert.equal(steps[2].at, waivedAt);
  assert.equal(steps[2].done, true);
});

test('hoan tien thay moc giai ngan', () => {
  const refundedAt = plus(-10 * MIN);
  const steps = ops().transactionTimeline(tx({ status: 'Refunded', refundedAt }), NOW);
  assert.equal(steps[4].label, 'Refunded');
  assert.equal(steps[4].at, refundedAt);
  assert.equal(steps[4].done, true);
});

test('giai ngan thanh cong moi tinh la Paid out', () => {
  const at = plus(-5 * MIN);
  const ok = ops().transactionTimeline(tx({ status: 'Released', payoutStatus: 'Success', payoutProcessedAt: at }), NOW);
  assert.equal(ok[4].done, true);
  assert.equal(ok[4].at, at);
  const failed = ops().transactionTimeline(tx({ payoutStatus: 'Failed', payoutProcessedAt: at }), NOW);
  assert.equal(failed[4].done, false);
  assert.equal(failed[4].at, null);
});

// 4.4 Che so tai khoan
test('so tai khoan chi lo 4 so cuoi', () => {
  assert.equal(ops().maskAccountNumber('0123456789'), '••••6789');
  assert.equal(ops().maskAccountNumber('1234'), '••••');
  assert.equal(ops().maskAccountNumber('123'), '••••');
  assert.equal(ops().maskAccountNumber(''), '—');
  assert.equal(ops().maskAccountNumber(null), '—');
});

// 4.5 Tran gia
const listing = (overrides = {}) => ({
  isAtPriceCeiling: false,
  isPriceCeilingExceeded: false,
  appliedMarkupPercentage: 10,
  eventMaxMarkupPercentage: 10,
  bundleId: null,
  bundleTotalTickets: 0,
  ...overrides,
});

test('xep loai tran gia doc co cua BE', () => {
  assert.equal(ops().ceilingVerdict(listing()), 'UNDER');
  assert.equal(ops().ceilingVerdict(listing({ isAtPriceCeiling: true })), 'AT_CAP');
  assert.equal(ops().ceilingVerdict(listing({ isPriceCeilingExceeded: true })), 'OVER');
});

test('vuot tran thang bang tran', () => {
  assert.equal(ops().ceilingVerdict(listing({ isAtPriceCeiling: true, isPriceCeilingExceeded: true })), 'OVER');
});

test('tran luc dang khac tran hien tai thi Cap changed', () => {
  assert.equal(ops().capChanged(listing({ appliedMarkupPercentage: 15, eventMaxMarkupPercentage: 10 })), true);
  assert.equal(ops().capChanged(listing({ appliedMarkupPercentage: 10, eventMaxMarkupPercentage: 10 })), false);
});

test('tran su kien bang 0 (tin thieu su kien) khong bao Cap changed', () => {
  assert.equal(ops().capChanged(listing({ appliedMarkupPercentage: 15, eventMaxMarkupPercentage: 0 })), false);
});

test('nhan xep loai tran gia', () => {
  assert.deepEqual(ops().VERDICT_LABEL, { UNDER: 'Under cap', AT_CAP: 'At cap', OVER: 'Over cap' });
});

test('phan tram lam tron 1 so le, so am giu dau, so hong ra 0%', () => {
  assert.equal(ops().formatPercent(15), '15%');
  assert.equal(ops().formatPercent(12.34), '12.3%');
  assert.equal(ops().formatPercent(-10), '-10%');
  assert.equal(ops().formatPercent(NaN), '0%');
});

// 4.6 Nhan hinh thuc ban cua nhom ve
test('nhan phan biet ban ca goi va ban le trong nhom', () => {
  assert.equal(ops().listingGroupSaleLabel(listing()), null);
  assert.equal(ops().listingGroupSaleLabel(listing({ bundleId: 'b-1', isBundleAllOrNothing: true })), 'Bundle');
  assert.equal(ops().listingGroupSaleLabel(listing({ bundleId: 'b-1', isBundleAllOrNothing: false })), 'Separately');
  assert.equal(ops().listingGroupSaleLabel(listing({ bundleId: null, bundleTotalTickets: 4, isBundleAllOrNothing: true })), 'Bundle');
});

// 4.7 Top su kien
const ev = (name, revenue, gmv) => ({ eventId: name, eventName: name, totalPlatformRevenue: revenue, totalTransactionVolume: gmv });

test('12 su kien ra 8 su kien doanh thu cao nhat, giam dan', () => {
  const events = Array.from({ length: 12 }, (_, i) => ev(`E${i + 1}`, (i + 1) * 1000, 1));
  const top = ops().topEvents(events, 'revenue');
  assert.deepEqual(top.map((e) => e.eventName), ['E12', 'E11', 'E10', 'E9', 'E8', 'E7', 'E6', 'E5']);
  assert.deepEqual(top.map((e) => e.value), [12000, 11000, 10000, 9000, 8000, 7000, 6000, 5000]);
});

test('doi sang GMV thi doi thu tu', () => {
  const events = [ev('A', 300, 10), ev('B', 200, 30), ev('C', 100, 20)];
  assert.deepEqual(ops().topEvents(events, 'revenue').map((e) => e.eventName), ['A', 'B', 'C']);
  assert.deepEqual(ops().topEvents(events, 'gmv').map((e) => e.eventName), ['B', 'C', 'A']);
});

test('bo su kien bang 0, danh sach rong ra rong', () => {
  assert.deepEqual(ops().topEvents([ev('A', 0, 0), ev('B', 5, 5)], 'revenue').map((e) => e.eventName), ['B']);
  assert.deepEqual(ops().topEvents([], 'revenue'), []);
});

// 4.8 Khoang thoi gian Dashboard
test('7d va 30d lui ve dau ngay, tinh ca hom nay', () => {
  assert.deepEqual(ops().rangeToDates('7d', NOW), { fromDate: '2026-11-08T17:00:00.000Z' });
  assert.deepEqual(ops().rangeToDates('30d', NOW), { fromDate: '2026-10-16T17:00:00.000Z' });
});

test('All khong gioi han ngay', () => {
  assert.deepEqual(ops().rangeToDates('All', NOW), {});
});

// Doi mui gio cua may trong luc chay fn, xong tra lai gio Viet Nam.
const inTimeZone = (tz, fn) => {
  const before = process.env.TZ;
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    process.env.TZ = before;
  }
};

test('may dat mui gio khac van tinh ngay theo gio Viet Nam', () => {
  for (const tz of ['UTC', 'America/New_York', 'Asia/Tokyo']) {
    inTimeZone(tz, () => {
      assert.equal(new Date(2026, 10, 15).getTimezoneOffset() === -420, false, `${tz} phai khac gio Viet Nam`);
      assert.deepEqual(ops().rangeToDates('7d', NOW), { fromDate: '2026-11-08T17:00:00.000Z' }, tz);
      assert.deepEqual(ops().rangeToDates('30d', NOW), { fromDate: '2026-10-16T17:00:00.000Z' }, tz);
      const params = ops().toTransactionParams(ops().readTransactionFilters(sp('from=2026-11-01&to=2026-11-15')));
      assert.equal(params.fromDate, '2026-10-31T17:00:00.000Z', tz);
      assert.equal(params.toDate, '2026-11-15T16:59:59.999Z', tz);
      const points = ops().buildRevenueTrend('7d', [{ date: '2026-11-13', netRevenue: 342400, gmv: 4494000 }], NOW);
      assert.deepEqual([points[0].date, points[6].date], ['2026-11-09', '2026-11-15'], tz);
      assert.equal(points.find((p) => p.date === '2026-11-13').netRevenue, 342400, tz);
    });
  }
});

test('ngay moi bat dau luc 00:00 gio Viet Nam, khong phai 00:00 UTC', () => {
  // 00:30 ngay 15/11 o Viet Nam moi la 17:30 ngay 14/11 theo UTC.
  const justAfterMidnight = new Date('2026-11-15T00:30:00+07:00');
  inTimeZone('UTC', () => {
    assert.deepEqual(ops().rangeToDates('7d', justAfterMidnight), { fromDate: '2026-11-08T17:00:00.000Z' });
    assert.equal(ops().buildRevenueTrend('7d', [], justAfterMidnight)[6].date, '2026-11-15');
  });
});

test('chu thich o tien: theo ngay tao don, gio Viet Nam', () => {
  assert.equal(ops().orderDateNote(), 'By order date (Vietnam time)');
  assert.equal(ops().orderDateNote('7d'), 'By order date (Vietnam time): last 7 days, today included');
  assert.equal(ops().orderDateNote('30d'), 'By order date (Vietnam time): last 30 days, today included');
  assert.equal(ops().orderDateNote('All'), 'By order date (Vietnam time): all orders');
});

// 4.9 Bo loc tren URL
const sp = (qs) => new URLSearchParams(qs);

test('bo loc giao dich: ghi roi doc ra dung bo loc cu', () => {
  const f = { page: 3, size: 20, keyword: 'ATSH', stage: 'Held', eventId: '11111111-2222-4333-8444-555555555555', status: 'Locked', payoutStatus: 'Failed', holdOnly: true, from: '2026-11-01', to: '2026-11-15' };
  const qs = ops().writeTransactionFilters(f);
  assert.deepEqual(ops().readTransactionFilters(sp(qs)), f);
});

test('bo loc giao dich mac dinh khong len URL', () => {
  const defaults = ops().readTransactionFilters(sp(''));
  assert.deepEqual(defaults, { page: 1, size: 20, keyword: '', stage: '', eventId: '', status: '', payoutStatus: '', holdOnly: false, from: '', to: '' });
  assert.equal(ops().writeTransactionFilters(defaults), '');
});

test('bo loc giao dich: gia tri hong ve mac dinh', () => {
  const f = ops().readTransactionFilters(sp('status=Frozen&payout=x&page=abc&size=0&from=15-11-2026'));
  assert.equal(f.status, '');
  assert.equal(f.payoutStatus, '');
  assert.equal(f.page, 1);
  assert.equal(f.size, 20);
  assert.equal(f.from, '');
});

test('bo loc giao dich nhan trang thai Needs review', () => {
  const f = ops().readTransactionFilters(sp('status=TransferNeedsReview'));
  assert.equal(f.status, 'TransferNeedsReview');
  assert.equal(ops().toTransactionParams(f).status, 'TransferNeedsReview');
});

test('size chi doc tu URL, gioi han 1 den 100', () => {
  assert.equal(ops().readTransactionFilters(sp('size=2')).size, 2);
  assert.equal(ops().readTransactionFilters(sp('size=500')).size, 20);
});

test('doi bo loc dua ve trang 1, doi trang thi giu bo loc', () => {
  const f = ops().readTransactionFilters(sp('page=3&status=Locked'));
  assert.equal(ops().withFilter(f, { payoutStatus: 'Failed' }).page, 1);
  const paged = ops().withFilter(f, { page: 4 });
  assert.equal(paged.page, 4);
  assert.equal(paged.status, 'Locked');
});

test('bo loc giao dich doi sang tham so API, ngay theo dau va cuoi ngay', () => {
  const f = ops().readTransactionFilters(sp('page=2&q=%20ATSH%20&status=Locked&hold=1&from=2026-11-01&to=2026-11-15'));
  assert.deepEqual(ops().toTransactionParams(f), {
    page: 2,
    size: 20,
    keyword: 'ATSH',
    stage: undefined,
    eventId: undefined,
    status: 'Locked',
    payoutStatus: undefined,
    inSettlementBufferOnly: true,
    fromDate: '2026-10-31T17:00:00.000Z',
    toDate: '2026-11-15T16:59:59.999Z',
  });
});

test('bo loc tin dang: ghi roi doc ra dung, eventId va sellerId tren URL', () => {
  const f = {
    page: 2, size: 2, keyword: 'TCK', type: 'combo', status: 'Sold', verification: 'Verified',
    eventId: '6f1b2c3d-1111-2222-3333-444455556666', sellerId: '7a1b2c3d-1111-2222-3333-444455556666',
    atCapOnly: true, from: '2026-11-01', to: '',
  };
  const qs = ops().writeListingFilters(f);
  assert.ok(qs.includes('eventId=6f1b2c3d-1111-2222-3333-444455556666'));
  assert.ok(qs.includes('sellerId=7a1b2c3d-1111-2222-3333-444455556666'));
  assert.deepEqual(ops().readListingFilters(sp(qs)), f);
});

test('bo loc tin dang: loai la ve All, eventId hong bi bo', () => {
  const f = ops().readListingFilters(sp('type=bundle&eventId=<script>&status=Sold'));
  assert.equal(f.type, 'all');
  assert.equal(f.eventId, '');
  assert.equal(f.status, 'Sold');
});

test('trang tin dang mac dinh 5 dong va giu tuy chon so dong tren URL', () => {
  const { readListingFilters, writeListingFilters, toListingParams } = ops();
  const defaults = readListingFilters(sp(''));
  assert.equal(toListingParams(defaults).size, 5);
  assert.equal(sp(writeListingFilters(defaults)).has('size'), false);
  const url = writeListingFilters({ ...defaults, size: 20 });
  assert.equal(readListingFilters(sp(url)).size, 20);
});

test('loai tin doi sang co cua API', () => {
  const base = ops().readListingFilters(sp(''));
  assert.equal(ops().toListingParams({ ...base, type: 'combo' }).isBundleOnly, true);
  assert.equal(ops().toListingParams({ ...base, type: 'combo' }).isSingleOnly, undefined);
  assert.equal(ops().toListingParams({ ...base, type: 'single' }).isSingleOnly, true);
  assert.equal(ops().toListingParams(base).isBundleOnly, undefined);
});

// ---------- Bieu do doanh thu theo ngay (SCRUM-391) ----------
test('7d du 7 ngay toi hom nay, ngay khong co doanh thu bang 0', () => {
  const daily = [
    { date: '2026-11-10', netRevenue: 100000, gmv: 1050000 },
    { date: '2026-11-13', netRevenue: 342400, gmv: 4494000 },
  ];
  const points = ops().buildRevenueTrend('7d', daily, NOW);
  assert.equal(points.length, 7);
  assert.equal(points[0].date, '2026-11-09');
  assert.equal(points[6].date, '2026-11-15');
  assert.deepEqual(points.filter((p) => p.netRevenue > 0).map((p) => p.date), ['2026-11-10', '2026-11-13']);
  assert.equal(points.find((p) => p.date === '2026-11-13').gmv, 4494000);
  assert.equal(points.find((p) => p.date === '2026-11-11').netRevenue, 0);
});

test('30d bat dau cung ngay voi rangeToDates', () => {
  const points = ops().buildRevenueTrend('30d', [], NOW);
  assert.equal(points.length, 30);
  assert.equal(points[0].date, '2026-10-17');
  assert.equal(points[29].date, '2026-11-15');
});

test('All bat dau tu ngay som nhat co doanh thu, du thu tu BE tra', () => {
  const daily = [
    { date: '2026-11-13', netRevenue: 342400, gmv: 4494000 },
    { date: '2026-11-10', netRevenue: 100000, gmv: 1050000 },
  ];
  const points = ops().buildRevenueTrend('All', daily, NOW);
  assert.equal(points.length, 6);
  assert.equal(points[0].date, '2026-11-10');
  assert.equal(points[5].date, '2026-11-15');
});

test('All chua co doanh thu thi rong, 7d thieu du lieu thi toan 0', () => {
  assert.deepEqual(ops().buildRevenueTrend('All', [], NOW), []);
  assert.deepEqual(ops().buildRevenueTrend('All', undefined, NOW), []);
  const zeros = ops().buildRevenueTrend('7d', undefined, NOW);
  assert.equal(zeros.length, 7);
  assert.ok(zeros.every((p) => p.netRevenue === 0 && p.gmv === 0));
});

test('nhan ngay va tien rut gon tren truc', () => {
  assert.equal(ops().dayLabel('2026-11-13'), '13/11');
  assert.equal(ops().formatCompactVnd(765400), '765k');
  assert.equal(ops().formatCompactVnd(1250000), '1.3M');
  assert.equal(ops().formatCompactVnd(2000000000), '2B');
  assert.equal(ops().formatCompactVnd(0), '0');
});

// ---- money-flow group 3: fees, polling, ledger, event cancel, dispute SLA, hold extension ----
const feeCfg = { buyerFeePercentage: 0.05, sellerFeePercentage: 0.05, minimumBuyerFee: 0, minimumSellerFee: 0 };

test('fees round a half to the even neighbour like the backend (500.5 -> 500, 501.5 -> 502)', () => {
  const { roundHalfEven, calculateBuyerFee } = require('../utils/resaleFees');
  assert.equal(roundHalfEven(500.5), 500);
  assert.equal(roundHalfEven(501.5), 502);
  assert.equal(roundHalfEven(500.4), 500);
  assert.equal(roundHalfEven(500.6), 501);
  assert.equal(calculateBuyerFee(10_010, feeCfg).buyerFee, 500);
  assert.equal(calculateBuyerFee(10_010, feeCfg).totalBuyerPaid, 10_510);
});

test('the minimum fee applies when the percentage is smaller', () => {
  const { calculateBuyerFee, calculateSellerFee } = require('../utils/resaleFees');
  const cfg = { ...feeCfg, minimumBuyerFee: 10_000, minimumSellerFee: 10_000 };
  const buyer = calculateBuyerFee(100_000, cfg);
  assert.equal(buyer.buyerFee, 10_000);
  assert.equal(buyer.isMinimumApplied, true);
  const seller = calculateSellerFee(100_000, cfg);
  assert.equal(seller.netSellerPayout, 90_000);
  assert.equal(calculateSellerFee(1_000_000, cfg).isMinimumApplied, false);
});

test('a price at or below the minimum seller fee is refused (BR-L07)', () => {
  const { minimumSellerFeeError } = require('../utils/resaleFees');
  const cfg = { ...feeCfg, minimumSellerFee: 10_000 };
  assert.ok(minimumSellerFeeError(10_000, cfg));
  assert.ok(minimumSellerFeeError(5_000, cfg));
  assert.equal(minimumSellerFeeError(10_001, cfg), null);
  assert.equal(minimumSellerFeeError(5_000, feeCfg), null);
});

test('payout polling backs off and then stops', () => {
  const { settlePollDelay, settleWaitText } = require('../utils/settlePolling');
  assert.equal(settlePollDelay(0), 1500);
  assert.equal(settlePollDelay(5), 30000);
  assert.equal(settlePollDelay(6), null);
  assert.equal(settlePollDelay(-1), null);
  assert.match(settleWaitText(true), /Processing your payout/);
  assert.match(settleWaitText(false), /Sending your payout/);
  assert.match(settleWaitText(true, true, 'Bank account missing'), /Bank account missing/);
});

test('listing refresh is fast only while a buyer holds a listing', () => {
  const { listingsPollInterval } = require('../utils/settlePolling');
  const now = NOW.getTime();
  assert.equal(listingsPollInterval([{ listingStatus: 'Transacting', escrowStatus: 'PendingPayment' }], now), 3000);
  assert.equal(listingsPollInterval([{ listingStatus: 'Sold', escrowStatus: 'Locked', unlockAt: plus(HOUR) }], now), 15000);
  assert.equal(listingsPollInterval([{ listingStatus: 'Sold', escrowStatus: 'Released' }], now), 30000);
});

test('ledger rows have labels, a return countdown and a checked payment code', () => {
  const { INCOMING_STATUS_LABEL, incomingTone, matchDeadlineLabel, normalizeMatchReference } = require('../utils/incomingMoney');
  assert.equal(INCOMING_STATUS_LABEL.Unmatched, 'No order found');
  assert.equal(incomingTone('Unknown'), 'slate');
  assert.equal(matchDeadlineLabel({ matchDeadline: plus(5 * HOUR + 12 * MIN), canMatch: true }, NOW), 'Returned automatically in 5h 12m');
  assert.equal(matchDeadlineLabel({ matchDeadline: plus(-MIN), canMatch: true }, NOW), 'Being returned to the sender');
  assert.equal(matchDeadlineLabel({ matchDeadline: null, canMatch: true }, NOW), null);
  assert.deepEqual(normalizeMatchReference(' ts ab12cd '), { reference: 'TSAB12CD', error: null });
  assert.ok(normalizeMatchReference('').error);
  assert.ok(normalizeMatchReference('XX1234').error);
});

test('event cancel summary lists refunds and orders already paid out', () => {
  const { cancelEventSummary, isEventCancelled } = require('../utils/eventCancel');
  const text = cancelEventSummary({
    eventName: 'Concert', wasAlreadyCancelled: false, unlistedListings: 2, cancelledHolds: 1,
    refundedOrders: [{ orderId: 'a', totalBuyerPaid: 105_000 }],
    paidOutOrders: [{ orderId: 'abcdef1234', paymentReference: null, totalBuyerPaid: 50_000 }],
    organizerFailures: [],
  });
  assert.match(text, /1 paid order\(s\) refunded/);
  assert.match(text, /abcdef12/);
  assert.equal(isEventCancelled('cancelled'), true);
  assert.equal(isEventCancelled('Active'), false);
});

test('dispute note warns at 48 hours and says what the system will decide', () => {
  const { disputeSlaNote, payoutStatusText } = require('../utils/disputeSla');
  const open = { status: 'Open', recommendation: 'RECOMMEND_REFUND', autoResolveAt: plus(10 * HOUR) };
  assert.equal(disputeSlaNote(open, NOW).tone, 'info');
  assert.match(disputeSlaNote(open, NOW).text, /in about 10 hours: the buyer is refunded/);
  const late = { ...open, recommendation: 'RECOMMEND_REJECT_FRAUD', escalatedAt: plus(-HOUR) };
  assert.equal(disputeSlaNote(late, NOW).tone, 'warning');
  assert.match(disputeSlaNote(late, NOW).text, /the seller is paid/);
  assert.equal(disputeSlaNote({ ...open, autoResolveError: 'No bank account.' }, NOW).tone, 'danger');
  assert.match(disputeSlaNote({ status: 'Resolved', resolvedBySystem: true }, NOW).text, /automatically/);
  assert.equal(disputeSlaNote({ status: 'Resolved' }, NOW), null);
  assert.equal(payoutStatusText('Failed'), 'failed, being retried');
  assert.equal(payoutStatusText(null), null);
});

test('hold extension message says how many extensions are left', () => {
  const { holdExtensionMessage } = require('../../../../packages/validation/src/holdExtension');
  assert.match(holdExtensionMessage({ holdExtensionCount: 0, maxHoldExtensions: 1 }), /reserved for 10 minutes/);
  assert.match(holdExtensionMessage({ holdExtensionCount: 1, maxHoldExtensions: 1 }, 0), /Hold extended \(1 of 1\).*cannot be extended again/);
  assert.match(holdExtensionMessage({ holdExtensionCount: 1, maxHoldExtensions: 1 }, 1), /cannot be extended any more/);
});

// ---------- Thiet ke lai Dashboard va Giao dich (4/12) ----------
const stage = () => require('../utils/moneyStage');

test('moi don nam dung mot tab, BE cu chua gui stage thi tu suy', () => {
  const { moneyStageOf } = stage();
  assert.equal(moneyStageOf({ status: 'Locked', payoutStatus: null }), 'Held');
  assert.equal(moneyStageOf({ status: 'Locked', payoutStatus: 'Failed' }), 'PayingOut');
  assert.equal(moneyStageOf({ status: 'Releasing', payoutStatus: 'Processing' }), 'PayingOut');
  assert.equal(moneyStageOf({ status: 'Released', payoutStatus: 'Success' }), 'PaidOut');
  assert.equal(moneyStageOf({ status: 'RefundQueued' }), 'Refund');
  assert.equal(moneyStageOf({ status: 'Refunded' }), 'Refund');
  assert.equal(moneyStageOf({ status: 'Disputed' }), 'Dispute');
  assert.equal(moneyStageOf({ status: 'TransferNeedsReview' }), 'Review');
  assert.equal(moneyStageOf({ status: 'Expired' }), 'NotPaid');
  assert.equal(moneyStageOf({ status: 'Locked', stage: 'Dispute' }), 'Dispute');
});

test('cot Money is: tien dang o dau', () => {
  const { moneyLocation } = stage();
  assert.equal(moneyLocation({ status: 'Locked' }).label, 'Held by platform');
  assert.equal(moneyLocation({ status: 'Releasing' }).label, 'Going to seller');
  assert.equal(moneyLocation({ status: 'Released' }).label, 'With seller');
  assert.equal(moneyLocation({ status: 'RefundQueued' }).label, 'Going back to buyer');
  assert.equal(moneyLocation({ status: 'Refunded' }).label, 'Back with buyer');
  assert.equal(moneyLocation({ status: 'Pending' }).label, 'Not received');
});

test('cot Next step: don nao cung co buoc tiep theo hoac da xong', () => {
  const { nextStep } = stage();
  const held = nextStep({ status: 'Locked', unlockAt: plus(3 * HOUR + 20 * MIN) }, NOW);
  assert.equal(held.text, 'Pays the seller');
  assert.equal(held.when, 'in 3h 20m');
  assert.equal(nextStep({ status: 'Locked', payoutStatus: 'Failed', payoutNextRetryAt: plus(40 * MIN) }, NOW).when, 'in 40m');
  assert.equal(nextStep({ status: 'Locked', payoutStatus: 'Failed', payoutNextRetryAt: plus(-MIN) }, NOW).when, 'due now');
  assert.equal(nextStep({ status: 'Disputed', disputeAutoDecideAt: plus(2 * DAY + HOUR) }, NOW).when, 'in 2d 1h');
  assert.equal(nextStep({ status: 'Disputed' }, NOW).text, 'Waiting for a moderator');
  assert.match(nextStep({ status: 'TransferNeedsReview', transferReviewDecideAt: plus(10 * MIN) }, NOW).text, /Refunds in full/);
  assert.equal(nextStep({ status: 'Released' }, NOW).done, true);
  assert.equal(nextStep({ status: 'Refunded', organizerRevokePending: true }, NOW).done, false);
  assert.equal(nextStep({ status: 'Expired' }, NOW).text, 'Nothing received');
});

test('viec dang cho: moi loai mot dong, ghi viec mac dinh va mo dung danh sach', () => {
  const { attentionLine } = stage();
  const d = attentionLine({ key: 'disputes', count: 2, amount: 210000, nextActionAt: plus(5 * HOUR) }, NOW);
  assert.match(d.title, /^2 disputes open/);
  assert.match(d.detail, /decided automatically in 5h 0m/);
  assert.equal(d.to, '/admin/disputes');
  const u = attentionLine({ key: 'unmatchedMoney', count: 1, amount: 50000, nextActionAt: plus(-MIN) }, NOW);
  assert.match(u.title, /^1 transfer without an order/);
  assert.match(u.detail, /back to the sender now/);
  assert.equal(u.to, '/admin/transactions?view=incoming');
  assert.equal(attentionLine({ key: 'payoutRetry', count: 1, amount: 1, nextActionAt: null }, NOW).to, '/admin/transactions?stage=PayingOut');
  assert.equal(attentionLine({ key: 'somethingNew', count: 3, amount: 0, nextActionAt: null }, NOW).to, '/admin/transactions');
});

test('tien vao chia 4 phan cong lai dung bang tien vao', () => {
  const { inflowParts } = stage();
  const parts = inflowParts({ totalInflow: 1000, totalHeldInEscrow: 400, totalPayout: 300, totalRefundedAmount: 200, totalNetRevenue: 100 });
  assert.deepEqual(parts.map((p) => p.key), ['held', 'paidOut', 'refunded', 'revenue']);
  assert.equal(parts.reduce((s, p) => s + p.amount, 0), 1000);
  assert.equal(Math.round(parts.reduce((s, p) => s + p.share, 0)), 100);
  assert.ok(inflowParts({ totalInflow: 0, totalRefundedAmount: 0, totalNetRevenue: 0 }).every((p) => p.share === 0));
});

test('Today va ky truoc: so voi khoang lien truoc cung so ngay, gio Viet Nam', () => {
  assert.equal(ops().rangeToDates('Today', NOW).fromDate, '2026-11-14T17:00:00.000Z');
  assert.deepEqual(ops().previousRangeDates('Today', NOW), { fromDate: '2026-11-13T17:00:00.000Z', toDate: '2026-11-14T16:59:59.999Z' });
  assert.deepEqual(ops().previousRangeDates('7d', NOW), { fromDate: '2026-11-01T17:00:00.000Z', toDate: '2026-11-08T16:59:59.999Z' });
  assert.equal(ops().previousRangeDates('All', NOW), null);
  assert.equal(ops().percentChange(120, 100), 20);
  assert.equal(ops().percentChange(50, 100), -50);
  assert.equal(ops().percentChange(50, 0), null);
  assert.equal(ops().buildRevenueTrend('Today', [], NOW).length, 1);
});

test('bo loc tab va su kien len URL va sang tham so API', () => {
  const f = ops().readTransactionFilters(sp('stage=PayingOut&eventId=11111111-2222-4333-8444-555555555555'));
  assert.equal(f.stage, 'PayingOut');
  assert.equal(ops().toTransactionParams(f).stage, 'PayingOut');
  assert.equal(ops().toTransactionParams(f).eventId, '11111111-2222-4333-8444-555555555555');
  assert.equal(ops().readTransactionFilters(sp('stage=Frozen&eventId=abc')).stage, '');
  assert.equal(ops().readTransactionFilters(sp('stage=Frozen&eventId=abc')).eventId, '');
});

test('xuat CSV: so tho, o co dau phay duoc boc ngoac', () => {
  const { transactionsCsv } = stage();
  const csv = transactionsCsv([{ createdAt: '2026-11-15T03:00:00Z', paymentReference: 'TS1', eventName: 'Show, Live', originalTicketCode: 'T1',
    buyerName: 'An', sellerName: 'Binh', totalBuyerPaid: 105000, netSellerPayout: 90000, status: 'Released', payoutStatus: 'Success' }], NOW);
  const [head, row] = csv.split('\r\n');
  assert.match(head, /^Created,Payment code,Event/);
  assert.match(row, /"Show, Live"/);
  assert.match(row, /,105000,90000,With seller,Done,/);
});

(async () => {
  console.log('\n TICKETSHIELD WEB - US-11.1 ADMIN OPERATIONS\n');
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(` [PASS] ${name}`);
    } catch (err) {
      failed += 1;
      console.error(` [FAIL] ${name}\n        ${String(err.message).split('\n')[0]}`);
    }
  }
  console.log(`\n RESULTS: ${tests.length - failed}/${tests.length} passed\n`);
  process.exit(failed ? 1 : 0);
})();

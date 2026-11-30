// Trang thai tung ve trong combo o tab My Tickets. Chay bang: npm run test:passes
const assert = require('node:assert/strict');

const lib = () => require('../utils/purchasedPass');
const { getDisputableTickets } = require('../../../../packages/api-client/src/utils/disputableTickets');

const item = (n, overrides = {}) => ({
  listingId: `l-${n}`,
  ticketCode: `CODE-${n}`,
  status: 'IN_ESCROW',
  seatZone: `Seat ${n}`,
  qrCodeData: `qr-${n}`,
  qrCodeImageUrl: `https://qr/${n}`,
  ...overrides,
});

/** Combo 2 ve, BE tra ve chinh la ve 1. */
const combo = (overrides = {}) => ({
  escrowId: 'e-1',
  listingId: 'l-1',
  ticketPassCode: 'CODE-1',
  seatZone: 'Seat 1',
  qrCodeData: 'qr-1',
  qrCodeImageUrl: 'https://qr/1',
  status: 'IN_ESCROW',
  bundleTotalTickets: 2,
  bundleItems: [item(1), item(2)],
  ...overrides,
});

const live = (entries = {}) => new Map(Object.entries(entries));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---------- Trang thai the combo ----------
test('quet ve 1 thi the combo van dung duoc va doi sang ve 2', () => {
  const result = lib().withGateStatuses(combo(), live({ 'CODE-1': 'USED', 'CODE-2': 'VALID' }));
  assert.equal(result.status, 'IN_ESCROW');
  assert.equal(result.ticketPassCode, 'CODE-2');
  assert.equal(result.qrCodeData, 'qr-2');
  assert.equal(result.qrCodeImageUrl, 'https://qr/2');
  assert.equal(result.seatZone, 'Seat 2');
});

test('BE cu tra ca combo USED vi ve 1 da quet thi ve 2 van dung duoc', () => {
  const result = lib().withGateStatuses(
    combo({ status: 'USED', bundleItems: [item(1, { status: 'USED' }), item(2)] }),
    live({ 'CODE-1': 'USED', 'CODE-2': 'VALID' })
  );
  assert.equal(result.status, 'IN_ESCROW');
  assert.equal(result.ticketPassCode, 'CODE-2');
});

test('quet ve 2 thi the combo giu ve 1', () => {
  const result = lib().withGateStatuses(combo(), live({ 'CODE-1': 'VALID', 'CODE-2': 'USED' }));
  assert.equal(result.status, 'IN_ESCROW');
  assert.equal(result.ticketPassCode, 'CODE-1');
});

test('quet het thi ca combo la USED', () => {
  const result = lib().withGateStatuses(combo(), live({ 'CODE-1': 'USED', 'CODE-2': 'USED' }));
  assert.equal(result.status, 'USED');
});

test('tung ve trong combo mang trang thai rieng', () => {
  const result = lib().withGateStatuses(combo(), live({ 'CODE-1': 'USED', 'CODE-2': 'VALID' }));
  assert.deepEqual(result.bundleItems.map((i) => i.status), ['USED', 'IN_ESCROW']);
});

test('khong goi duoc Organizer thi giu nguyen cau tra loi cua BE', () => {
  const result = lib().withGateStatuses(combo(), live());
  assert.equal(result.status, 'IN_ESCROW');
  assert.equal(result.ticketPassCode, 'CODE-1');
  assert.deepEqual(result.bundleItems.map((i) => i.status), ['IN_ESCROW', 'IN_ESCROW']);
});

// ---------- Ve le va cac trang thai khac ----------
test('ve le theo trang thai cong', () => {
  const single = combo({ bundleTotalTickets: null, bundleItems: [] });
  for (const status of ['USED', 'LOCKED_FOR_RESALE', 'EXPIRED', 'TRANSFERRED', 'CANCELLED']) {
    assert.equal(lib().withGateStatuses(single, live({ 'CODE-1': status })).status, status);
  }
  assert.equal(lib().withGateStatuses(single, live({ 'CODE-1': 'VALID' })).status, 'IN_ESCROW');
});

test('don da hoan tien khong co ma ve thi giu REFUNDED', () => {
  const refunded = combo({
    status: 'REFUNDED',
    ticketPassCode: '',
    qrCodeData: '',
    qrCodeImageUrl: '',
    bundleItems: [item(1, { ticketCode: '', status: 'REFUNDED' }), item(2, { ticketCode: '', status: 'REFUNDED' })],
  });
  const result = lib().withGateStatuses(refunded, live());
  assert.equal(result.status, 'REFUNDED');
  assert.equal(result.ticketPassCode, '');
});

// ---------- Khung QR ----------
test('khung QR mo dung ve con dung duoc dau tien', () => {
  const { firstUsableIndex } = lib();
  assert.equal(firstUsableIndex([item(1, { status: 'USED' }), item(2)]), 1);
  assert.equal(firstUsableIndex([item(1), item(2)]), 0);
  assert.equal(firstUsableIndex([item(1, { status: 'USED' }), item(2, { status: 'USED' })]), 0);
});

test('ve da quet hoac dang rao ban thi khong duoc hien QR', () => {
  const { blockedPassLabel } = lib();
  assert.equal(blockedPassLabel('USED'), 'Checked in');
  assert.equal(blockedPassLabel('LOCKED_FOR_RESALE'), 'Listed for resale');
  assert.equal(blockedPassLabel('TRANSFERRED'), 'Transferred');
  for (const status of ['VALID', 'IN_ESCROW', undefined, null, '']) {
    assert.equal(blockedPassLabel(status), null);
  }
});

// ---------- Khieu nai ----------
// Di qua dung ham ma nut Report va form bao loi dang goi.
const reportable = (ticket, gate) => getDisputableTickets(lib().withGateStatuses(ticket, live(gate))).map((i) => i.ticketCode);

test('combo chua quet ve nao thi bao loi duoc ca hai', () => {
  assert.deepEqual(reportable(combo(), { 'CODE-1': 'VALID', 'CODE-2': 'VALID' }), ['CODE-1', 'CODE-2']);
});

test('da quet mot ve thi chi con bao loi duoc ve con lai', () => {
  const scanned = combo({ bundleItems: [item(1, { status: 'USED' }), item(2)] });
  assert.deepEqual(reportable(scanned, { 'CODE-1': 'USED', 'CODE-2': 'VALID' }), ['CODE-2']);
  assert.deepEqual(reportable(combo(), { 'CODE-1': 'VALID', 'CODE-2': 'USED' }), ['CODE-1']);
});

test('ve le co mot dong bundleItems van bao loi duoc', () => {
  const single = combo({ bundleTotalTickets: null, bundleItems: [item(1)] });
  assert.deepEqual(reportable(single, { 'CODE-1': 'VALID' }), ['CODE-1']);
  assert.deepEqual(reportable(single, { 'CODE-1': 'USED' }), []);
});

test('ve dang rao ban, chua phat ma, dang tranh chap hoac da tra tien thi khong bao loi duoc', () => {
  assert.deepEqual(reportable(combo(), { 'CODE-1': 'LOCKED_FOR_RESALE', 'CODE-2': 'USED' }), []);
  assert.deepEqual(reportable(combo({ bundleItems: [item(1, { ticketCode: '' }), item(2)] }), { 'CODE-2': 'VALID' }), ['CODE-2']);
  for (const status of ['DISPUTED', 'RELEASING', 'VALID']) {
    const order = combo({ status, bundleItems: [item(1, { status }), item(2, { status })] });
    assert.deepEqual(reportable(order, { 'CODE-1': 'VALID', 'CODE-2': 'VALID' }), []);
  }
});

(async () => {
  console.log('\n TICKETSHIELD WEB - PURCHASED PASSES\n');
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

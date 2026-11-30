// Trang thai ve va khieu nai tung ve tren mobile. Chay bang: npm run test:passes
const assert = require('node:assert/strict');

const lib = () => require('../utils/purchasedTickets');

const item = (n, overrides = {}) => ({
  listingId: `l-${n}`, ticketCode: `CODE-${n}`, status: 'IN_ESCROW', seatZone: `Seat ${n}`,
  qrCodeData: `qr-${n}`, qrCodeImageUrl: '', ...overrides,
});
const ticket = (overrides = {}) => ({
  escrowId: 'e-1', listingId: 'l-1', ticketPassCode: 'CODE-1', seatZone: 'Seat 1', qrCodeData: 'qr-1',
  qrCodeImageUrl: '', status: 'IN_ESCROW', bundleItems: [item(1), item(2)], ...overrides,
});

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('ve VALID o cong khong duoc che trang thai IN_ESCROW va DISPUTED', () => {
  const { withGateStatus } = lib();
  assert.equal(withGateStatus(ticket(), 'VALID').status, 'IN_ESCROW');
  assert.equal(withGateStatus(ticket({ status: 'DISPUTED' }), 'VALID').status, 'DISPUTED');
  assert.equal(withGateStatus(ticket(), undefined).status, 'IN_ESCROW');
});

test('ve het dung duoc o cong thi theo trang thai cong', () => {
  const { withGateStatus } = lib();
  for (const status of ['USED', 'LOCKED_FOR_RESALE', 'EXPIRED', 'TRANSFERRED', 'CANCELLED']) {
    assert.equal(withGateStatus(ticket(), status).status, status);
  }
});

test('combo tach thanh tung ve voi trang thai rieng', () => {
  const passes = lib().expandPurchasedTickets([ticket({ bundleItems: [item(1, { status: 'USED' }), item(2)] })]);
  assert.deepEqual(passes.map((p) => [p.ticketPassCode, p.status]), [['CODE-1', 'USED'], ['CODE-2', 'IN_ESCROW']]);
  assert.ok(passes.every((p) => p.escrowId === 'e-1' && p.bundleItems === undefined));
});

test('da quet mot ve thi chi con bao loi duoc ve con lai', () => {
  const { reportableItems } = lib();
  assert.deepEqual(reportableItems(ticket({ bundleItems: [item(1, { status: 'USED' }), item(2)] })).map((i) => i.ticketCode), ['CODE-2']);
  assert.deepEqual(reportableItems(ticket({ bundleItems: undefined })), []);
});

(async () => {
  console.log('\n TICKETSHIELD MOBILE - PURCHASED PASSES\n');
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

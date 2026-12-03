// Dong ho giai ngan tren mobile. Chay bang: npm run test:payout
const assert = require('node:assert/strict');

const lib = () => require('../utils/payoutRelease');

const NOW = new Date('2026-12-01T10:00:00+07:00');
const at = (iso) => new Date(iso).toISOString();

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---------- Dong ho ----------
test('dem nguoc co gio phut giay, qua 24 gio van dung', () => {
  const { formatReleaseCountdown } = lib();
  assert.equal(formatReleaseCountdown(0), '00:00:00');
  assert.equal(formatReleaseCountdown(59), '00:00:59');
  assert.equal(formatReleaseCountdown(3_661), '01:01:01');
  assert.equal(formatReleaseCountdown(86_400), '24:00:00');
  assert.equal(formatReleaseCountdown(-5), '00:00:00');
});

// ---------- Nguoi mua ----------
test('nguoi mua: tien dang giu thi hien dong ho', () => {
  const line = lib().payoutLine({ type: 'BUY', escrowStatus: 'Locked', unlockAt: at('2026-12-02T09:58:30+07:00') }, NOW);
  assert.equal(line.tone, 'warning');
  assert.equal(line.text, 'Payment held. Released to the seller in 23:58:30');
  assert.equal(line.ticking, true);
});

test('nguoi mua: quet xong thi bao tien da chuyen cho nguoi ban', () => {
  const { payoutLine } = lib();
  assert.equal(payoutLine({ type: 'BUY', escrowStatus: 'Releasing' }, NOW).text, 'Releasing payment to the seller...');
  const done = payoutLine({ type: 'BUY', escrowStatus: 'Released' }, NOW);
  assert.equal(done.tone, 'success');
  assert.equal(done.text, 'Payment released to the seller');
  assert.equal(done.ticking, false);
});

// ---------- Nguoi ban ----------
test('nguoi ban: hien so tien va dong ho', () => {
  const line = lib().payoutLine(
    { type: 'SELL', escrowStatus: 'Locked', unlockAt: at('2026-12-02T10:00:00+07:00'), netPayout: 108000 }, NOW);
  assert.ok(line.text.replace(/\u00a0/g, ' ').startsWith('Payout 108.000'));
  assert.ok(line.text.endsWith('in 24:00:00'));
});

test('nguoi ban: tra xong moi hien ma tra tien that', () => {
  const { payoutLine } = lib();
  const sent = payoutLine({ type: 'SELL', escrowStatus: 'Released', netPayout: 90000, payoutCode: 'PO-07A75775' }, NOW);
  assert.ok(sent.text.includes('PO-07A75775'));
  assert.equal(sent.tone, 'success');
  const held = payoutLine({ type: 'SELL', escrowStatus: 'Locked', unlockAt: at('2026-12-02T10:00:00+07:00'), netPayout: 90000 }, NOW);
  assert.ok(!held.text.includes('PO-'));
});

// ---------- Tra tien loi / so tien that (C4) ----------
test("nguoi ban: tra tien loi thi hien ly do, khong hien dong ho", () => {
  const line = lib().payoutLine({ type: "SELL", escrowStatus: "Locked", unlockAt: at("2026-12-02T10:00:00+07:00"),
    netPayout: 90000, payoutRetrying: true, payoutErrorMessage: "Account number not found" }, NOW);
  assert.equal(line.text, "Payout retrying: Account number not found");
  assert.equal(line.tone, "danger");
  assert.equal(line.ticking, false);
});

test("nguoi ban: da tra thi hien so ngan hang gui that, khong phai gia ban", () => {
  const sent = lib().payoutLine({ type: "SELL", escrowStatus: "Released", netPayout: 90000, payoutAmount: 50000 }, NOW);
  assert.ok(sent.text.replace(/\u00a0/g, " ").startsWith("Payout 50.000"));
});

// ---------- Truong hop khac ----------
test('khieu nai va hoan tien noi ro tien dang o dau', () => {
  const { payoutLine } = lib();
  for (const type of ['BUY', 'SELL']) {
    assert.equal(payoutLine({ type, escrowStatus: 'Disputed' }, NOW).text, 'Payment frozen while the dispute is reviewed');
    assert.equal(payoutLine({ type, escrowStatus: 'Refunded' }, NOW).text, 'Payment refunded to the buyer');
  }
});

test('het gio ma chua doi trang thai thi khong hien dong ho am', () => {
  const line = lib().payoutLine({ type: 'BUY', escrowStatus: 'Locked', unlockAt: at('2026-12-01T09:59:59+07:00') }, NOW);
  assert.equal(line.text, 'Releasing payment to the seller...');
  assert.equal(line.ticking, false);
});

test('khong co thong tin tien thi khong hien dong nao', () => {
  const { payoutLine } = lib();
  for (const escrowStatus of [undefined, null, '', 'Pending', 'Cancelled', 'Expired', 'SomethingNew']) {
    assert.equal(payoutLine({ type: 'SELL', escrowStatus }, NOW), null);
  }
  assert.equal(payoutLine({ type: 'BUY', escrowStatus: 'Locked', unlockAt: null }, NOW).text, 'Payment held in escrow');
  assert.equal(payoutLine({ type: 'BUY', escrowStatus: 'Locked', unlockAt: 'bad' }, NOW).text, 'Payment held in escrow');
});

test('hoi lai tien tra cho nguoi ban thua dan roi dung', () => {
  const { nextPayoutCheckDelay } = lib();
  assert.equal(nextPayoutCheckDelay(0), 3000);
  assert.equal(nextPayoutCheckDelay(4), 30000);
  assert.equal(nextPayoutCheckDelay(5), null);
});

test('chi hoi lai khi tien dang tren duong toi nguoi ban', () => {
  const { isPayoutInProgress } = lib();
  assert.equal(isPayoutInProgress({ escrowStatus: 'Releasing' }, NOW), true);
  assert.equal(isPayoutInProgress({ escrowStatus: 'Locked', unlockAt: at('2026-12-01T09:00:00+07:00') }, NOW), true);
  assert.equal(isPayoutInProgress({ escrowStatus: 'Locked', unlockAt: at('2026-12-01T11:00:00+07:00') }, NOW), false);
  assert.equal(isPayoutInProgress({ escrowStatus: 'Releasing', payoutRetrying: true }, NOW), false);
  assert.equal(isPayoutInProgress(undefined, NOW), false);
});

test('ngung hoi thi bao dang xu ly, khong bao dang gui mai', () => {
  const { payoutLine } = lib();
  const line = payoutLine({ type: 'SELL', escrowStatus: 'Releasing', netPayout: 90000, checkStopped: true }, NOW);
  assert.match(line.text, /being processed/);
});

(async () => {
  console.log('\n TICKETSHIELD MOBILE - PAYOUT RELEASE\n');
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(` [PASS] ${name}`);
    } catch (err) {
      failed += 1;
      console.error(` [FAIL] ${name}\n        ${String(err.message).split('\n').slice(0, 4).join(' ')}`);
    }
  }
  console.log(`\n RESULTS: ${tests.length - failed}/${tests.length} passed\n`);
  process.exit(failed ? 1 : 0);
})();

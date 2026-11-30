import assert from 'node:assert/strict';
import test from 'node:test';
import { getDisputableTickets, mergePurchasedTicketStatus } from '../src/utils/disputableTickets.ts';

const first = { listingId: 'A', ticketCode: 'PASS-A', seatZone: 'A1', status: 'USED' };
const second = { listingId: 'B', ticketCode: 'PASS-B', seatZone: 'A2', status: 'IN_ESCROW' };
const purchase = {
  escrowId: 'purchase',
  listingId: first.listingId,
  ticketPassCode: first.ticketCode,
  seatZone: first.seatZone,
  status: 'USED',
  bundleItems: [first, second],
};

test('a scanned lead pass does not block disputing a held sibling', () => {
  const eligible = getDisputableTickets(purchase);
  assert.deepEqual(eligible.map(({ ticketCode, position }) => [ticketCode, position]), [['PASS-B', 2]]);
});

test('each held pass is offered in the original bundle order', () => {
  const eligible = getDisputableTickets({
    ...purchase,
    status: 'IN_ESCROW',
    bundleItems: [{ ...first, status: 'IN_ESCROW' }, second],
  });
  assert.deepEqual(eligible.map(({ ticketCode }) => ticketCode), ['PASS-A', 'PASS-B']);
});

test('scanned singles and completed bundles have no eligible passes', () => {
  assert.deepEqual(getDisputableTickets({ ...purchase, bundleItems: undefined }), []);
  assert.deepEqual(getDisputableTickets({
    ...purchase,
    bundleItems: [first, { ...second, status: 'VALID' }],
  }), []);
});

test('existing disputes and waived purchases cannot be submitted again', () => {
  assert.deepEqual(getDisputableTickets({ ...purchase, disputeId: 'existing' }), []);
  assert.deepEqual(getDisputableTickets({ ...purchase, disputeWaived: true }), []);
});

test('a valid gate pass preserves dispute eligibility while a revoked pass is unavailable', () => {
  assert.equal(mergePurchasedTicketStatus('IN_ESCROW', 'VALID'), 'IN_ESCROW');
  assert.equal(mergePurchasedTicketStatus('IN_ESCROW', 'USED'), 'USED');
  assert.equal(mergePurchasedTicketStatus('VALID', 'REVOKED'), 'CANCELLED');
});

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../hooks/useSupportDetail.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
});

function mount() {
  const slots = [];
  let index;
  const React = {
    useRef(initial) {
      const slot = index++;
      return slots[slot] ??= { current: initial };
    },
    useState(initial) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = initial;
      return [slots[slot], value => { slots[slot] = value; }];
    },
    useCallback(callback) { return callback; },
    useEffect() {},
  };
  const exports = {};
  new Function('require', 'exports', outputText)(name => {
    assert.equal(name, 'react');
    return React;
  }, exports);

  const calls = [];
  const adapter = {
    fetch(id, after, afterId) {
      return new Promise(resolve => calls.push({ id, after, afterId, resolve }));
    },
    id: detail => detail.id,
    messages: detail => detail.messages,
    withMessages: (detail, messages) => ({ ...detail, messages }),
  };
  const seen = [];
  const accept = detail => seen.push(detail.id);
  const render = () => {
    index = 0;
    return exports.useSupportDetail(adapter, accept, () => assert.fail('Unexpected fetch error'));
  };
  const complete = async (call, ids = []) => {
    call.resolve({ id: call.id, messages: ids.map(id => ({ id, createdAt: '2026-12-14T00:00:00Z' })) });
    await Promise.resolve();
    await Promise.resolve();
  };
  return { calls, complete, render, seen };
}

test('select A then B, ignore a late response for A', async () => {
  const { calls, complete, render, seen } = mount();
  render().select('A');
  const isOldA = render().captureSelection();
  render().select('B');
  assert.equal(render().actionId, null);
  await complete(calls[1]);
  await complete(calls[0]);
  assert.equal(isOldA(), false);
  assert.equal(render().actionId, 'B');
  assert.equal(render().detail.id, 'B');
  assert.deepEqual(seen, ['B']);
});

test('A to B to A ignores responses from the first selection of A', async () => {
  const { calls, complete, render } = mount();
  render().select('A');
  const isOldA = render().captureSelection();
  render().select('B');
  render().select('A');
  await complete(calls[2], ['new']);
  await complete(calls[0], ['old']);
  await complete(calls[1], ['unrelated']);
  assert.equal(isOldA(), false);
  assert.equal(render().actionId, 'A');
  assert.deepEqual(render().detail.messages.map(message => message.id), ['new']);
});

test('coalesces overlapping refreshes and a full refresh takes precedence', async () => {
  const { calls, complete, render } = mount();
  render().select('A');
  await complete(calls[0], ['01']);
  const load = render().loadDetail;
  const pending = load('A', true);
  load('A', true);
  load('A', false);
  load('A', true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].afterId, '01');
  await complete(calls[1], ['02']);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].after, undefined);
  await complete(calls[2], ['01', '02', '03']);
  await pending;
  assert.deepEqual(render().detail.messages.map(message => message.id), ['01', '02', '03']);
});


const SupportRequestStatus = { Open: 0, InProgress: 1, EscalatedToAdmin: 3, Resolved: 4, Closed: 5 };
const { outputText: chatModule } = ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../utils/supportChat.ts'), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }
);
const chatExports = {};
new Function('require', 'exports', chatModule)(name => {
  assert.equal(name, '@ticketshield/types');
  return { SupportRequestStatus };
}, chatExports);
const { buildSupportChat } = chatExports;
const resolvedAt = '2026-12-14T08:30:00Z';
const earlier = '2026-12-14T07:00:00Z';
const later = '2026-12-14T09:00:00Z';
function chatMessage(id, createdAt, senderRole = 'Moderator', content = 'Ticket email resent.') {
  return { id, createdAt, senderRole, content, isInternal: false };
}

test('puts the two actions on the latest resolve message even if earlier staff and customer messages have identical text', () => {
  const chat = buildSupportChat({
    status: SupportRequestStatus.Resolved, resolvedAt, resolutionSummary: 'Ticket email resent.',
    messages: [
      chatMessage('previous-resolution', earlier),
      chatMessage('customer', resolvedAt, 'Customer'),
      { ...chatMessage('internal', resolvedAt), isInternal: true },
      chatMessage('current-resolution', resolvedAt),
    ],
  });
  assert.equal(chat.resolutionActionId, 'current-resolution');
  assert.deepEqual(chat.lines.map(message => message.id), ['previous-resolution', 'customer', 'current-resolution']);
});

test('inserts a legacy resolution into the thread at the resolution time and removes actions when the request closes', () => {
  const ticket = {
    status: SupportRequestStatus.Resolved, resolvedAt, resolutionSummary: 'Ticket email resent.',
    messages: [chatMessage('earlier', earlier), chatMessage('later', later, 'Admin', 'Follow-up')],
  };
  const chat = buildSupportChat(ticket);
  assert.deepEqual(chat.lines.map(message => message.id), ['earlier', 'resolution-summary', 'later']);
  assert.equal(chat.resolutionActionId, 'resolution-summary');
  const closed = buildSupportChat({ ...ticket, status: SupportRequestStatus.Closed });
  assert.equal(closed.resolutionActionId, undefined);
  assert.deepEqual(closed.lines, chat.lines);
});

test('retains the existing public outcome without duplicating it after reopening', () => {
  const chat = buildSupportChat({
    status: SupportRequestStatus.Open, resolvedAt: null, resolutionSummary: 'Ticket email resent.',
    messages: [chatMessage('resolved-reply', resolvedAt)],
  });
  assert.deepEqual(chat.lines.map(message => message.id), ['resolved-reply']);
  assert.equal(chat.resolutionActionId, undefined);
});


test('sorts all returned queue rows by creation time or activity without modifying the server response', () => {
  const source = fs.readFileSync(path.join(__dirname, '../utils/supportQueueOrder.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const exports = {};
  new Function('exports', outputText)(exports);
  const { sortSupportQueue } = exports;
  const queue = [
    { id: 'older', status: 3, createdAt: '2026-12-14T08:00:00Z', updatedAt: '2026-12-14T09:30:00Z' },
    { id: 'newer-b', status: 0, createdAt: '2026-12-14T16:00:00+07:00', updatedAt: '2026-12-14T09:00:00Z' },
    { id: 'newer-a', status: 0, createdAt: '2026-12-14T09:00:00Z', updatedAt: '2026-12-14T09:00:00Z' },
  ];
  assert.deepEqual(sortSupportQueue(queue, 'newest').map(row => row.id), ['newer-a', 'newer-b', 'older']);
  assert.deepEqual(sortSupportQueue(queue, 'oldest').map(row => row.id), ['older', 'newer-a', 'newer-b']);
  assert.deepEqual(sortSupportQueue(queue, 'updated').map(row => row.id), ['older', 'newer-a', 'newer-b']);
  assert.deepEqual(queue.map(row => row.id), ['older', 'newer-b', 'newer-a']);
});

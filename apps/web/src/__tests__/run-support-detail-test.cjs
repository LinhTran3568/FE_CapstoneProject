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

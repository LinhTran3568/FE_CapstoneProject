// Run with: node apps/web/e2e/checkout-recovery.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import puppeteer from 'puppeteer';
import { SELECTORS as ui } from './shared.mjs';

const webRoot = fileURLToPath(new URL('../', import.meta.url));
const bundle = await build({
  absWorkingDir: webRoot, bundle: true, write: false, jsx: 'automatic',
  define: { 'import.meta.env': JSON.stringify({ VITE_RECAPTCHA_SITE_KEY: 'test-widget' }), 'process.env.NODE_ENV': '"production"' },
  stdin: { resolveDir: webRoot, loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { MemoryRouter } from 'react-router-dom';
    import { OGTicketStorePage } from './src/pages/storefront/OGTicketStorePage';
    import { setOrganizerApiBaseUrl } from '@ticketshield/api-client';
    setOrganizerApiBaseUrl(location.origin);
    createRoot(document.body.appendChild(document.createElement('div'))).render(<MemoryRouter><OGTicketStorePage /></MemoryRouter>);
  ` },
});
const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || puppeteer.executablePath();
const browser = await puppeteer.launch({
  ...(existsSync(executablePath) ? { executablePath } : { channel: 'chrome' }),
  pipe: true,
});

async function openStore(responses, delayPrefetch = false) {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (request.isNavigationRequest() && request.url() === 'https://checkout.test/') {
      void request.respond({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
    } else {
      void request.abort();
    }
  });
  await page.goto('https://checkout.test/');
  await page.evaluate((responses, delayPrefetch) => {
    const state = window.fixture = { posts: [], issued: [], tierReads: 0, release: [], refreshLimit: false };
    const tiers = ['VIP Zone A', 'GA Standing'].map((tierName, i) => ({
      id: 'tier-' + i, tierName, price: 60000, totalQuantity: 100, availableQuantity: 40,
    }));
    window.fetch = async (input, init) => {
      const url = new URL(input);
      if (url.pathname.endsWith('/tiers')) {
        state.tierReads++;
        return Response.json(tiers);
      }
      if (url.pathname.includes('/orders/session')) {
        if (state.refreshLimit && url.pathname.endsWith('/refresh')) {
          state.refreshLimit = false;
          return Response.json({ code: 'RefreshLimitExceeded' }, { status: 429 });
        }
        const tierId = url.searchParams.get('tierId');
        const id = state.issued.length + 1;
        const session = { tierId, sessionToken: 'session-' + id, nonce: 'nonce-' + id, issuedAtUtc: new Date().toISOString(), expiresInSeconds: 300 };
        state.issued.push({ ...session, previous: url.searchParams.get('previousToken') });
        if (delayPrefetch && (id <= 2 || id === 5 || id === 6)) await new Promise(resolve => state.release.push(resolve));
        return Response.json(session);
      }
      if (!url.pathname.includes('/orders/checkout') || init.method !== 'POST') throw Error('Unexpected fixture request');
      const body = JSON.parse(init.body);
      state.posts.push(body);
      const reply = responses.shift();
      if (!reply) throw Error('Unexpected checkout');
      if (reply.status) return Response.json(reply.body, { status: reply.status, headers: reply.headers });
      tiers.forEach(tier => {
        const line = [body, ...(body.additionalItems || [])].find(item => item.tierId === tier.id);
        if (line) tier.availableQuantity -= line.quantity;
      });
      return Response.json({ orderId: 'order-' + state.posts.length, tickets: [{ ticketCode: 'ticket-' + state.posts.length }] });
    };
    window.grecaptcha = {
      ready: callback => callback(), reset() {},
      render(container, options) {
        const button = document.createElement('button');
        button.id = 'widget-answer';
        button.textContent = 'Complete test challenge';
        button.onclick = () => options.callback('widget-result');
        container.appendChild(button);
        state.widgetError = options['error-callback'];
        state.expire = options['expired-callback'];
        return 1;
      },
    };
  }, responses, delayPrefetch);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.waitForSelector('#increase-tier-0');
  return page;
}

async function openForm(page, multi = false) {
  await page.click('#increase-tier-0');
  if (multi) await page.click('#increase-tier-1');
  await page.click(ui.proceedButton);
  await page.type(ui.nameInput, 'Checkout Test');
  await page.type(ui.emailInput, 'buyer@example.invalid');
  await page.type(ui.phoneInput, '0912345678');
  await page.click(ui.termsCheckbox);
}
async function clickText(page, text) {
  await page.waitForFunction(text => Array.from(document.querySelectorAll('button')).some(b => !b.disabled && b.textContent.trim() === text), {}, text);
  await page.evaluate(text => Array.from(document.querySelectorAll('button')).find(b => !b.disabled && b.textContent.trim() === text).click(), text);
}
const challenge = { status: 403, body: { challengeRequired: true, preferredProvider: 'recaptcha' } };
try {
  for (const failures of [1, 2]) {
    const page = await openStore([{}]);
    await openForm(page, failures === 2);
    await page.evaluate(failures => {
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      window.fixture.digestCalls = 0;
      crypto.subtle.digest = (...args) => {
        if (++window.fixture.digestCalls <= failures) return Promise.reject(new Error('Temporary digest failure'));
        return digest(...args);
      };
    }, failures);
    await page.click(ui.confirmButton);
    if (failures === 2) {
      await page.waitForFunction(() => document.body.innerText.includes('Please try again.'));
      assert.equal(await page.evaluate(() => window.fixture.posts.length), 0);
      assert.equal(await page.$eval(ui.emailInput, el => el.value), 'buyer@example.invalid');
      await new Promise(resolve => setTimeout(resolve, 650));
      await page.click(ui.confirmButton);
    }
    await page.waitForSelector('#btn-goto-marketplace-modal');
    const posts = await page.evaluate(() => window.fixture.posts);
    assert.equal(posts.length, 1);
    assert.match(posts[0].telemetry.device_fingerprint, /^[0-9a-f]{32}$/);
    await page.close();
  }
  console.log('PASS automatic fingerprint recovery and retry in the same cart');
  const cart = await openStore([{}, {}], true);
  await openForm(cart, true);
  await cart.click('[aria-label="Close checkout"]');
  await cart.click(ui.proceedButton);
  assert.equal(await cart.$eval(ui.emailInput, x => x.value), 'buyer@example.invalid');
  await cart.click(ui.confirmButton);
  await cart.waitForSelector('#btn-goto-marketplace-modal');
  await cart.click('[aria-label="Close checkout"]');
  await cart.waitForFunction(() => window.fixture.issued.length === 6 && document.body.innerText.includes('39 / 100'));
  assert.equal(await cart.$(ui.proceedButton), null);
  // Deliver the previous purchase's prefetch while the new purchase's prefetch is still pending.
  await cart.evaluate(() => window.fixture.release.splice(0, 2).forEach(resolve => resolve()));
  await openForm(cart, true);
  await cart.click(ui.confirmButton);
  await cart.waitForSelector('#btn-goto-marketplace-modal');
  const cartPosts = await cart.evaluate(() => window.fixture.posts);
  assert.deepEqual(cartPosts.map(p => [p.sessionToken, p.additionalItems[0].sessionToken]), [['session-3','session-4'], ['session-7','session-8']]);
  await clickText(cart, 'Close and Complete');
  assert.equal(await cart.$(ui.proceedButton), null);
  await cart.evaluate(() => window.fixture.release.splice(0).forEach(resolve => resolve()));
  await cart.close();
  console.log('PASS two multi-tier purchases, both receipt exits, stock, preserved form and stale prefetch');

  const widget = await openStore([challenge, {}]);
  await widget.setViewport({ width: 390, height: 844 });
  await openForm(widget);
  await widget.click(ui.confirmButton);
  for (const action of ['widgetError', 'expire']) {
    await widget.waitForSelector('#widget-answer');
    await widget.evaluate(action => window.fixture[action](), action);
    await clickText(widget, 'Try again');
    assert.equal(await widget.evaluate(() => window.fixture.posts.length), 1);
  }
  await widget.waitForSelector('#widget-answer');
  await widget.click('#widget-answer');
  await widget.waitForSelector('#btn-goto-marketplace-modal');
  const posts = await widget.evaluate(() => window.fixture.posts);
  assert.equal(posts.length, 2);
  assert.equal(posts[1].challengeToken, 'widget-result');
  assert.notEqual(posts[0].telemetry.nonce, posts[1].telemetry.nonce);
  await widget.close();
  console.log('PASS mobile widget load error and expiry, one confirm, two checkout POSTs');

  const recovery = await openStore([challenge,
    { status: 403, body: { code: 'ChallengeTokenInvalid', message: 'internal detail' } },
    { status: 503, body: { code: 'ChallengeVerificationUnavailable' }, headers: { 'Retry-After': '1' } }, {}]);
  await openForm(recovery);
  await recovery.click(ui.confirmButton);
  for (const status of [403, 503]) {
    await recovery.waitForSelector('#widget-answer');
    await recovery.click('#widget-answer');
    await recovery.waitForSelector('[role=dialog] [role=alert]');
    assert.ok(!(await recovery.$eval('[role=alert]', e => e.textContent)).includes('internal detail'));
    if (status === 503) assert.ok(await recovery.$('[role=dialog] button:disabled'));
    await clickText(recovery, 'Try again');
  }
  await recovery.waitForSelector('#widget-answer');
  await recovery.click('#widget-answer');
  await recovery.waitForSelector('#btn-goto-marketplace-modal');
  const nonces = await recovery.evaluate(() => window.fixture.posts.map(p => p.telemetry.nonce));
  assert.equal(new Set(nonces).size, 4);
  await recovery.close();
  console.log('PASS server verification rejection, 503 Retry-After, fresh nonce for every submission');

  const locked = await openStore([challenge, {
    status: 429, body: { code: 'CheckoutCooldown', isHardCutoff: true, retryAfterSeconds: 900 },
  }]);
  await openForm(locked);
  await locked.click(ui.confirmButton);
  await locked.waitForSelector('#widget-answer');
  await locked.click('#widget-answer');
  await locked.waitForFunction(() => !document.querySelector('#widget-answer'));
  assert.ok(await locked.$eval(ui.confirmButton, button => button.disabled));
  assert.equal(await locked.evaluate(() => window.fixture.posts.length), 2);
  await locked.close();
  console.log('PASS hard cutoff closes verification and disables checkout');

  const limit = await openStore([{ status: 429, body: { code: 'ReplayBlocked', message: 'Replay Attack Blocked' } }, {}]);
  await openForm(limit);
  await limit.click(ui.confirmButton);
  await limit.waitForFunction(() => document.body.innerText.includes('already submitted'));
  assert.equal(await limit.$eval(ui.confirmButton, x => x.disabled), false);
  assert.ok(!(await limit.$eval('body', e => e.innerText)).includes('Replay Attack Blocked'));
  await limit.evaluate(() => { window.fixture.refreshLimit = true; });
  // Allow the duplicate-click debounce to elapse before making a deliberate retry.
  await new Promise(resolve => setTimeout(resolve, 650));
  await limit.click(ui.confirmButton);
  await limit.waitForFunction(() => document.body.innerText.includes('Start again'));
  await new Promise(resolve => setTimeout(resolve, 650));
  await limit.click(ui.confirmButton);
  await limit.waitForFunction(() => !document.body.innerText.includes('Start again'));
  assert.equal(await limit.evaluate(() => window.fixture.posts.length), 1);
  assert.equal(await limit.$eval(ui.emailInput, x => x.value), 'buyer@example.invalid');
  await limit.click(ui.confirmButton);
  await limit.waitForSelector('#btn-goto-marketplace-modal');
  await limit.close();
  console.log('PASS replay without invented cooldown and explicit session restart without an automatic order');
} finally {
  await browser.close();
}

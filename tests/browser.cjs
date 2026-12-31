const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdirSync, readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const root = join(__dirname, '..');
const file = pathToFileURL(join(root, 'index.html')).href;
const assets = new Map([
  ['/new-year/', ['index.html', 'text/html']],
  ['/new-year/styles.css', ['styles.css', 'text/css']],
  ['/new-year/app.js', ['app.js', 'text/javascript']],
  ['/new-year/cloud-letters.js', ['cloud-letters.js', 'text/javascript']],
  ['/new-year/supabase-config.js', ['supabase-config.js', 'text/javascript']],
]);
const midnight = Date.parse('2027-01-01T00:00:00+07:00');
const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const screens = process.env.SURPRISE_SCREENSHOTS;
const cloudSdkFixture = `window.supabase = { createClient: (url, key) => {
  window.__surpriseMock = window.__surpriseMock || {};
  let session = null;
  let authListener = null;
  const post = async (path, body) => {
    if (path === 'rpc/surprise_reply_to_letter' && authListener && window.__surpriseMock.initialDuringReply) {
      window.__surpriseMock.initialDuringReply = false;
      authListener('INITIAL_SESSION', null);
    }
    const drop = path === 'rpc/surprise_reply_to_letter' && window.__surpriseMock.dropNextReply;
    window.__surpriseMock.dropNextReply = false;
    const response = await fetch('/__mock/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Fixture-Tenant': window.__surpriseTenantId }, body: JSON.stringify(body) });
    const payload = await response.json();
    if (drop && response.ok) throw new Error('fixture dropped response after commit');
    window.__surpriseMock.lastError = response.ok ? null : payload.error;
    return response.ok ? { data: payload.data, error: null } : { data: null, error: payload.error };
  };
  return { auth: {
    getSession: async () => ({ data: { session }, error: null }),
    signInWithPassword: async ({ email, password }) => {
      const response = await fetch('/__mock/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      const payload = await response.json();
      session = response.ok ? payload.session : null;
      if (response.ok && authListener) authListener('SIGNED_IN', session);
      return response.ok ? { data: { session }, error: null } : { data: { session: null }, error: payload.error };
    },
    signOut: async () => { session = null; if (authListener) authListener('SIGNED_OUT', null); return { error: null }; },
    onAuthStateChange: callback => { authListener = callback; return { data: { subscription: { unsubscribe() {} } } }; }
  }, rpc: (name, args) => post('rpc/' + name, args) };
} };`;

async function text(page, selector, expected) {
  assert.equal((await page.locator(selector).textContent()).trim(), expected, selector);
}

async function visible(page, selector, expected = true) {
  assert.equal(await page.locator(selector).isVisible(), expected, selector);
}

async function countdown(page, year, units) {
  await text(page, '.title-counting', 'นับถอยหลังสู่ปี');
  await visible(page, '.title-counting');
  await text(page, '#year-display', year);
  assert.deepEqual(await page.locator('.time-value').allTextContents(), units);
  await visible(page, '#countdown');
  await visible(page, '#celebration', false);
  await visible(page, '#fireworks', false);
}

async function layout(page) {
  const { width, height } = page.viewportSize();
  for (const selector of ['.title-counting', '#year-display', '.timer', '.couple']) {
    await visible(page, selector);
    const box = await page.locator(selector).boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0 && box.x >= 0 && box.y >= 0 &&
      box.x + box.width <= width && box.y + box.height <= height, `${selector} does not fit ${width}x${height}`);
  }
  assert.deepEqual(await page.evaluate(() => [document.documentElement.clientWidth,
    document.documentElement.scrollWidth]), [width, width], 'horizontal overflow');
}

async function celebration(page) {
  await text(page, '.title-party', 'สวัสดีปีใหม่');
  await visible(page, '.title-party');
  await text(page, '#year-display', '2027');
  await text(page, '#greeting-year', '2027');
  await visible(page, '.greeting');
  await visible(page, '#countdown', false);
}

async function painted(page) {
  assert.ok(await page.locator('#fireworks').evaluate(canvas => {
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 0) return true;
    return false;
  }), 'fireworks did not paint any pixels');
}

async function broadFireworks(page) {
  const zones = await page.locator('#fireworks').evaluate(canvas => {
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    const regions = [[0.1, 0.35, 0.15, 0.4], [0.65, 0.9, 0.15, 0.4],
      [0.1, 0.35, 0.6, 0.85], [0.65, 0.9, 0.6, 0.85]];
    const counts = regions.map(([left, right, top, bottom]) => {
      let bright = 0;
      for (let y = Math.floor(height * top); y < height * bottom; y++) {
        for (let x = Math.floor(width * left); x < width * right; x++) {
          const i = (y * width + x) * 4;
          const max = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]);
          const min = Math.min(pixels[i], pixels[i + 1], pixels[i + 2]);
          if (pixels[i + 3] > 80 && max > 150 && max - min > 50) bright++;
        }
      }
      return bright;
    });
    let transparent = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] === 0) transparent++;
    return { counts, transparentFraction: transparent / (width * height) };
  });
  assert.ok(zones.counts.filter(count => count >= 8).length >= 2 &&
    zones.counts.slice(2).some(count => count >= 8), `fireworks missed distant lower zones: ${zones.counts}`);
  assert.ok(zones.transparentFraction > 0.1, `fireworks covered canvas: ${zones.transparentFraction}`);
}

async function screenshot(page, name) {
  if (screens) await page.screenshot({ path: join(screens, `${name}.png`), scale: 'css' });
}

async function sharedLetter(page, url, mobile) {
  const trigger = page.locator('#open-letter');
  const dialog = page.getByRole('dialog');
  await (mobile ? trigger.tap() : trigger.press('Enter'));
  await text(page, '#letter-title', '\u0e16\u0e36\u0e07\u0e04\u0e19\u0e2a\u0e33\u0e04\u0e31\u0e0d');
  await visible(page, '#letter-compose');
  await page.locator('#letter-compose summary').click();
  await visible(page, '#partner-reply', false);
  await page.locator('#letter-name').fill('  ');
  await page.locator('#letter-wish').fill('\u0e02\u0e49\u0e32\u0e21\u0e1b\u0e35\u0e14\u0e49\u0e27\u0e22\u0e01\u0e31\u0e19\u0e19\u0e30 \u2661 <b>\u0e02\u0e49\u0e2d\u0e04\u0e27\u0e32\u0e21</b>');
  await page.locator('#letter-form button[type="submit"]')[mobile ? 'tap' : 'click']();
  await visible(page, '#letter-share', false);
  assert.equal(await page.locator('#letter-name').evaluate(input => input.validity.customError), true);
  await page.locator('#letter-name').fill('\u0e04\u0e19\u0e42\u0e1b\u0e23\u0e14 & \u0e40\u0e1e\u0e37\u0e48\u0e2d');
  await page.locator('#letter-form button[type="submit"]')[mobile ? 'tap' : 'click']();
  const generated = new URL(await page.locator('#letter-url').inputValue());
  assert.equal(generated.origin + generated.pathname, url);
  assert.equal(generated.search, '');
  const params = new URLSearchParams(generated.hash.slice(1));
  assert.equal(params.get('mode'), 'reply-first');
  assert.equal(params.get('to'), '\u0e04\u0e19\u0e42\u0e1b\u0e23\u0e14 & \u0e40\u0e1e\u0e37\u0e48\u0e2d');
  assert.equal(params.get('wish'), '\u0e02\u0e49\u0e32\u0e21\u0e1b\u0e35\u0e14\u0e49\u0e27\u0e22\u0e01\u0e31\u0e19\u0e19\u0e30 \u2661 <b>\u0e02\u0e49\u0e2d\u0e04\u0e27\u0e32\u0e21</b>');
  assert.equal(params.has('reply'), false);
  const copy = page.locator('#copy-letter');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await copy.click();
  await page.waitForFunction(() => document.getElementById('copy-status').textContent.startsWith('\u0e04\u0e31\u0e14\u0e25\u0e2d\u0e01\u0e25\u0e34\u0e07'));
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), generated.href);
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('Clipboard denied')); });
  await copy.press('Enter');
  await page.waitForFunction(() => document.getElementById('copy-status').textContent.startsWith('คัดลอกลิงก์จาก'));
  assert.equal(await page.locator('#letter-url').evaluate(input => input === document.activeElement && input.selectionEnd === input.value.length), true);
  await page.locator('#letter-name').fill('New');
  await visible(page, '#letter-share', false);
  if (mobile) await dialog.locator('button').last().tap();
  else await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(), false);
  assert.equal(await trigger.evaluate(button => button === document.activeElement), true);
  return generated.href;
}

async function setupCloudFixture(page, tenantId = require('node:crypto').randomUUID()) {
  await page.route('**/supabase-config.js', route => route.fulfill({
    contentType: 'text/javascript', body: "window.SURPRISE_SUPABASE = { url: 'https://surprise-test.supabase.co', publishableKey: 'sb_publishable_fixture' };"
  }));
  await page.addInitScript(tenant => { window.__surpriseTenantId = tenant; window.__surpriseMock = {}; }, tenantId);
  await page.addInitScript(cloudSdkFixture);
}

async function configuredLegacy(browser, options, url) {
  const page = await browser.newPage({ ...options });
  await setupCloudFixture(page);
  await page.goto(url + '#to=Configured&wish=OldLink&reply=OldReply');
  assert.equal(await page.evaluate(() => window.SURPRISE_SUPABASE?.publishableKey), 'sb_publishable_fixture');
  await page.locator('#open-cloud-owner').waitFor({ state: 'visible' });
  await page.locator('#open-letter').click();
  await text(page, '#letter-message', 'OldLink');
  await text(page, '#letter-reply', 'OldReply');
  await page.close();
}

async function cloudLetters(browser, options, url, name, errors) {
  const track = page => {
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', request => { if (request.url().includes('supabase-js@2.121.0')) errors.push(`${request.url()}: ${request.failure().errorText}`); });
  };
  const tenantId = require('node:crypto').randomUUID();
  const owner = await browser.newPage({ ...options });
  track(owner);
  owner.setDefaultTimeout(5000);
  await setupCloudFixture(owner, tenantId);
  await owner.goto(url);
  await owner.locator('#open-cloud-owner').click();
  await visible(owner, '#cloud-letter');
  await visible(owner, '#cloud-inbox', false);
  await owner.locator('#cloud-login [name="email"]').fill('owner@example.test');
  await owner.locator('#cloud-login [name="password"]').fill('correct-horse');
  await owner.locator('#cloud-login button[type="submit"]').click();
  await owner.locator('#cloud-create').waitFor({ state: 'visible' });
  await owner.locator('#cloud-create [name="recipient_name"]').fill('New Year friend');
  await owner.locator('#cloud-create [name="author_message"]').fill('Private original message');
  await owner.locator('#cloud-create button[type="submit"]').click();
  await owner.locator('#cloud-created').waitFor({ state: 'visible' });
  const inviteUrl = new URL(await owner.locator('#cloud-invite-url').inputValue());
  const inviteParams = new URLSearchParams(inviteUrl.hash.slice(1));
  assert.equal(inviteParams.get('mode'), 'cloud');
  assert.match(inviteParams.get('invite'), /^[0-9a-f-]{36}$/i);
  assert.deepEqual([...inviteParams.keys()].sort(), ['invite', 'mode']);
  assert.equal(inviteUrl.search, '');
  const invite = inviteParams.get('invite');
  await screenshot(owner, `cloud-owner-${name}`);

  const recipient = await browser.newPage({ ...options });
  track(recipient);
  recipient.setDefaultTimeout(5000);
  await setupCloudFixture(recipient, tenantId);
  await recipient.goto(inviteUrl.href);
  if (!(await recipient.locator('#cloud-letter').isVisible())) await recipient.locator('#open-letter').click();
  await visible(recipient, '#cloud-letter');
  await visible(recipient, '#cloud-original', false);
  await screenshot(recipient, `cloud-recipient-locked-${name}`);
  await recipient.locator('#cloud-reply [name="reply_message"]').fill('Reply saved once');
  await recipient.evaluate(() => { window.__surpriseMock.initialDuringReply = true; window.__surpriseMock.dropNextReply = true; });
  await recipient.locator('#cloud-reply button[type="submit"]').click();
  await recipient.locator('#cloud-status').filter({ hasText: 'ส่งไม่สำเร็จ' }).waitFor({ state: 'visible' });
  assert.equal(await recipient.locator('#cloud-reply [name="reply_message"]').inputValue(), 'Reply saved once');
  assert.equal(await recipient.locator('#cloud-reply button[type="submit"]').isEnabled(), true);
  await recipient.locator('#cloud-reply button[type="submit"]').click();
  await recipient.locator('#cloud-original').waitFor({ state: 'visible' });
  await text(recipient, '#cloud-original p', 'Private original message');
  await screenshot(recipient, `cloud-recipient-opened-${name}`);

  await owner.locator('#cloud-refresh').click();
  await owner.waitForFunction(() => document.querySelector('#cloud-inbox').textContent.includes('Reply saved once'));
  await owner.locator('#cloud-sign-out').click();
  await visible(owner, '#cloud-inbox', false);
  await visible(owner, '#cloud-create', false);
  assert.equal(await owner.locator('#cloud-inbox').textContent(), '');

  const used = await browser.newPage({ ...options });
  track(used);
  await setupCloudFixture(used, tenantId);
  await used.goto(inviteUrl.href);
  if (!(await used.locator('#cloud-letter').isVisible())) await used.locator('#open-letter').click();
  await visible(used, '#cloud-original', false);
  await used.locator('#cloud-reply [name="reply_message"]').fill('Second reply must fail');
  await used.locator('#cloud-reply button[type="submit"]').click();
  await used.locator('#cloud-status').filter({ hasText: 'ไม่ถูกต้องหรือถูกใช้แล้ว' }).waitFor({ state: 'visible' });
  await visible(used, '#cloud-original', false);
  assert.equal(await used.evaluate(() => window.__surpriseMock.lastError.code), 'P0002');
  await used.close();
  await recipient.close();
  await owner.close();
  console.log(`${name}: mocked Supabase cloud invite, retry, one-time reply and sign-out passed`);
}

async function main() {
  const { chromium } = require('playwright');
  if (screens) mkdirSync(screens, { recursive: true });
  const tenants = new Map();
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0];
    const send = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
    if (path.startsWith('/__mock/')) {
      let body = '';
      for await (const chunk of req) body += chunk;
      const input = body ? JSON.parse(body) : {};
      const tenantId = req.headers['x-fixture-tenant'] || 'default';
      if (!tenants.has(tenantId)) tenants.set(tenantId, { letters: new Map(), receipts: new Map() });
      const { letters, receipts } = tenants.get(tenantId);
      if (path === '/__mock/login') {
        if (input.email !== 'owner@example.test' || input.password !== 'correct-horse') return send(401, { error: { message: 'Invalid login' } });
        return send(200, { session: { access_token: 'fixture-owner-token', token_type: 'bearer', user: { id: 'fixture-owner-id', email: input.email } } });
      }
      if (path === '/__mock/rpc/surprise_create_letter') {
        const invite = require('node:crypto').randomUUID();
        letters.set(invite, { invite, recipient_name: input.recipient_name, created_at: new Date().toISOString(), replied_at: null, reply: null, author_message: input.author_message });
        return send(200, { data: invite });
      }
      if (path === '/__mock/rpc/surprise_list_letters') return send(200, { data: [...letters.values()].map(({ invite, recipient_name, created_at, replied_at, reply }) => ({ invite, recipient_name, created_at, replied_at, reply })) });
      if (path === '/__mock/rpc/surprise_reply_to_letter') {
        const receiptKey = `${input.invite_id}:${input.submission_id}`;
        const prior = receipts.get(receiptKey);
        const letter = letters.get(input.invite_id);
        if (prior) {
          if (prior.reply_message !== input.reply_message) return send(409, { error: { code: 'P0002', message: 'Receipt message mismatch' } });
          return send(200, { data: prior.author_message });
        }
        if (!letter || letter.reply !== null) return send(404, { error: { code: 'P0002', message: 'Invalid or used invite' } });
        letter.reply = input.reply_message;
        letter.replied_at = new Date().toISOString();
        receipts.set(receiptKey, { reply_message: input.reply_message, author_message: letter.author_message });
        return send(200, { data: letter.author_message });
      }
      return send(404, { error: { message: 'Unknown fixture endpoint' } });
    }
    const asset = assets.get(path);
    if (!asset) return res.writeHead(404).end();
    const [name, type] = asset;
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` }).end(readFileSync(join(root, name)));
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  let browser;
  try {
    await listening;
    const url = `http://127.0.0.1:${server.address().port}/new-year/`;
    browser = await chromium.launch({ channel: 'chrome' });
    const errors = [];
    const required = requestUrl => assets.has(new URL(requestUrl).pathname) ||
      ['index.html', 'styles.css', 'app.js', 'cloud-letters.js', 'supabase-config.js'].some(name => requestUrl === new URL(name, file).href) ||
      requestUrl.startsWith('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/');
    async function open(options, time, urlToOpen = url, rollover = false) {
      const page = await browser.newPage({ timezoneId: 'Asia/Bangkok', ...options });
      page.setDefaultTimeout(5000);
      await page.route('**/supabase-config.js', route => route.fulfill({
        contentType: 'text/javascript', body: 'window.SURPRISE_SUPABASE = {};'
      }));
      page.on('pageerror', error => errors.push(error.message));
      page.on('requestfailed', request => {
        if (required(request.url())) errors.push(`${request.url()}: ${request.failure().errorText}`);
      });
      page.on('response', response => {
        if (required(response.url()) && !response.ok()) errors.push(`${response.url()}: ${response.status()}`);
      });
      if (rollover) {
        await page.clock.install({ time: midnight - 10000 });
        await page.clock.pauseAt(time);
        await page.addInitScript(() => {
          const { clearRect } = CanvasRenderingContext2D.prototype;
          window.fireworksFrames = 0;
          CanvasRenderingContext2D.prototype.clearRect = function (...args) {
            if (this.canvas.id === 'fireworks') window.fireworksFrames++;
            return clearRect.apply(this, args);
          };
        });
      } else {
        await page.clock.setFixedTime(time);
      }
      await page.goto(urlToOpen);
      return page;
    }

    for (const [name, options] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['mobile', mobile]]) {
      const page = await open(options, midnight - 1250, url, true);
      await countdown(page, '2027', ['00', '00', '00', '02']);
      await layout(page);
      await screenshot(page, name);
      await page.clock.runFor(1000);
      await countdown(page, '2027', ['00', '00', '00', '01']);
      await page.locator('#open-letter').click();
      await visible(page, '#letter');
      await page.clock.runFor(650);
      await celebration(page);
      await visible(page, '#letter');
      await page.getByRole('dialog').getByRole('button', { name: 'ปิดจดหมาย' }).click();
      await visible(page, '#fireworks');
      await painted(page);
      if (name === 'desktop') await screenshot(page, 'celebration');
      await page.clock.runFor(5800);
      await visible(page, '#fireworks');
      await painted(page);
      await broadFireworks(page);
      await screenshot(page, `fireworks-mid-${name}`);
      await page.clock.runFor(800);
      await visible(page, '#fireworks');
      await screenshot(page, `fireworks-finale-${name}`);
      await page.clock.runFor(1150);
      await visible(page, '#fireworks', false);
      const frames = await page.evaluate(() => window.fireworksFrames);
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.clock.runFor(250);
      await visible(page, '#fireworks', false);
      assert.equal(await page.evaluate(() => window.fireworksFrames), frames, 'fireworks kept drawing or restarted');
      await page.locator('#replay-fireworks')[options.hasTouch ? 'tap' : 'click']();
      await page.clock.runFor(100);
      await visible(page, '#fireworks');
      await painted(page);
      await page.close();
      const sender = await open(options, midnight - 3600000, `${url}?utm_source=private`);
      const link = await sharedLetter(sender, url, options.hasTouch);
      await sender.close();
      const recipient = await open(options, midnight + 3600000, link);
      await celebration(recipient);
      await recipient.locator('#open-letter')[options.hasTouch ? 'tap' : 'click']();
      await visible(recipient, '#letter-message', false);
      assert.equal((await recipient.locator('#letter-message').textContent()).trim(), '');
      await visible(recipient, '#letter-reply', false);
      await visible(recipient, '#partner-form');
      await visible(recipient, '#reveal-letter', false);
      await screenshot(recipient, `letter-locked-${name}`);
      await recipient.locator('#partner-reply').fill('   ');
      await recipient.locator('#partner-form button[type="submit"]')[options.hasTouch ? 'tap' : 'click']();
      await visible(recipient, '#return-share', false);
      await recipient.locator('#partner-reply').fill('reply <b>text</b>');
      await recipient.locator('#partner-form button[type="submit"]')[options.hasTouch ? 'tap' : 'click']();
      await visible(recipient, '#return-share');
      const returnUrl = new URL(await recipient.locator('#return-url').inputValue());
      const returnParams = new URLSearchParams(returnUrl.hash.slice(1));
      assert.equal(returnUrl.origin + returnUrl.pathname, url);
      assert.equal(returnParams.get('mode'), 'reply');
      assert.equal(returnParams.get('to'), new URLSearchParams(new URL(link).hash.slice(1)).get('to'));
      assert.equal(returnParams.has('wish'), false);
      assert.equal(returnParams.get('reply'), 'reply <b>text</b>');
      assert.deepEqual([...returnParams.keys()].sort(), ['mode', 'reply', 'to']);
      await recipient.locator('#partner-reply').fill('edited reply');
      await visible(recipient, '#return-share', false);
      await visible(recipient, '#reveal-letter', false);
      await recipient.locator('#partner-form button[type="submit"]')[options.hasTouch ? 'tap' : 'click']();
      const revisedUrl = await recipient.locator('#return-url').inputValue();
      await recipient.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await recipient.locator('#copy-return').click();
      assert.equal(await recipient.evaluate(() => navigator.clipboard.readText()), revisedUrl);
      await visible(recipient, '#letter-message', false);
      await visible(recipient, '#reveal-letter');
      await recipient.locator('#reveal-letter')[options.hasTouch ? 'tap' : 'click']();
      assert.equal(await recipient.locator('#letter-message b, #letter-reply b').count(), 0);
      await recipient.keyboard.press('Escape');
      await visible(recipient, '#letter', false);
      await recipient.locator('#open-letter')[options.hasTouch ? 'tap' : 'click']();
      const firstLetter = new URLSearchParams(new URL(link).hash.slice(1));
      await visible(recipient, '#letter-message');
      await visible(recipient, '#partner-form', false);
      await text(recipient, '#letter-message', firstLetter.get('wish'));
      await text(recipient, '#letter-reply', 'edited reply');
      await screenshot(recipient, `letter-opened-${name}`);
      const fresh = await open(options, midnight + 7200000, revisedUrl);
      await fresh.locator('#open-letter')[options.hasTouch ? 'tap' : 'click']();
      await visible(fresh, '#letter-message', false);
      assert.equal((await fresh.locator('#letter-message').textContent()).trim(), '');
      await visible(fresh, '#letter-reply');
      await text(fresh, '#letter-reply', 'edited reply');
      await visible(fresh, '#partner-form', false);
      await visible(fresh, '#reveal-letter', false);
      const legacy = await open(options, midnight + 7200000, url + '#to=Recipient&wish=Legacy&reply=OldReply');
      await legacy.locator('#open-letter')[options.hasTouch ? 'tap' : 'click']();
      await text(legacy, '#letter-message', 'Legacy');
      await text(legacy, '#letter-reply', 'OldReply');
      await legacy.close();
      const bounded = await open(options, midnight + 7200000, url + '#to=Recipient&wish=Legacy&reply=' + 'x'.repeat(241));
      await bounded.locator('#open-letter')[options.hasTouch ? 'tap' : 'click']();
      assert.equal((await bounded.locator('#letter-reply').textContent()).length, 240);
      await bounded.close();
      await fresh.evaluate(() => { location.hash = '#reply=Orphan'; });
      await fresh.waitForFunction(() => document.getElementById('letter-title').textContent === '\u0e16\u0e36\u0e07\u0e04\u0e19\u0e2a\u0e33\u0e04\u0e31\u0e0d');
      await visible(fresh, '#letter-compose');
      await visible(fresh, '#partner-form', false);
      assert.equal(await fresh.locator('#letter-name').inputValue(), '');
      await visible(fresh, '#letter-message');
      assert.equal(await fresh.locator('#letter-wish').inputValue(), '');
      await fresh.evaluate(() => { location.hash = '#mode=reply-first&to=Only'; });
      await fresh.waitForFunction(() => document.getElementById('letter-title').textContent === '\u0e16\u0e36\u0e07\u0e04\u0e19\u0e2a\u0e33\u0e04\u0e31\u0e0d');
      await visible(fresh, '#partner-form', false);
      await fresh.evaluate(() => { location.hash = '#to=&wish=Bad'; });
      await fresh.waitForFunction(() => document.getElementById('letter-title').textContent === '\u0e16\u0e36\u0e07\u0e04\u0e19\u0e2a\u0e33\u0e04\u0e31\u0e0d');
      await visible(fresh, '#partner-form', false);
      await visible(fresh, '#letter-compose');
      assert.equal(await fresh.locator('#letter-name').inputValue(), '');
      assert.equal(await fresh.locator('#letter-wish').inputValue(), '');
      await visible(fresh, '#letter-message');
      await fresh.close();
      await recipient.close();
      console.log(`${name}: layout, rollover, fireworks replay and shareable letter passed`);
    }

    for (const [name, options] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['mobile', mobile]]) {
      await configuredLegacy(browser, options, url);
      await cloudLetters(browser, options, url, name, errors);
    }

    for (const [name, options] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['mobile', mobile]]) {
      const preview = await open(options, midnight - 5000, `${url}?preview=midnight`, true);
      await countdown(preview, '2027', ['00', '00', '00', '05']);
      await preview.clock.runFor(4000);
      await countdown(preview, '2027', ['00', '00', '00', '01']);
      await preview.clock.runFor(1000);
      await celebration(preview);
      await preview.clock.runFor(100);
      await visible(preview, '#fireworks');
      await painted(preview);
      await preview.clock.runFor(6100);
      await visible(preview, '#fireworks');
      await broadFireworks(preview);
      await screenshot(preview, `preview-fireworks-mid-${name}`);
      await preview.clock.runFor(500);
      await visible(preview, '#fireworks');
      await screenshot(preview, `preview-fireworks-finale-${name}`);
      await preview.clock.runFor(1150);
      await visible(preview, '#fireworks', false);
      await preview.locator('#replay-fireworks')[options.hasTouch ? 'tap' : 'click']();
      await visible(preview, '#fireworks');
      await preview.clock.runFor(100);
      await painted(preview);
      await preview.clock.runFor(2900);
      await preview.locator('#replay-fireworks')[options.hasTouch ? 'tap' : 'click']();
      await visible(preview, '#fireworks');
      const replayFrames = await preview.evaluate(() => window.fireworksFrames);
      await preview.clock.runFor(5000);
      await visible(preview, '#fireworks');
      assert.ok(await preview.evaluate(frames => window.fireworksFrames > frames, replayFrames),
        'mid-show replay stopped at original deadline');
      await painted(preview);
      await preview.clock.runFor(2900);
      await visible(preview, '#fireworks', false);
      const stoppedFrames = await preview.evaluate(() => window.fireworksFrames);
      await preview.clock.runFor(250);
      assert.equal(await preview.evaluate(() => window.fireworksFrames), stoppedFrames,
        'replayed fireworks kept drawing after stop');
      await preview.locator('#replay-fireworks')[options.hasTouch ? 'tap' : 'click']();
      await visible(preview, '#fireworks');
      await preview.clock.runFor(100);
      await painted(preview);
      await preview.clock.setSystemTime(midnight - 5000);
      await preview.reload();
      await countdown(preview, '2027', ['00', '00', '00', '05']);
      await preview.close();
      console.log(`${name}: local midnight preview, burst replay and reload passed`);
    }

    const publicPage = await browser.newPage({ timezoneId: 'Asia/Bangkok' });
    await publicPage.clock.setFixedTime(midnight + 86400000);
    await publicPage.route('https://public.example/**', route => {
      const path = new URL(route.request().url()).pathname;
      const asset = assets.get(path);
      if (!asset) return route.fulfill({ status: 404 });
      const [name, type] = asset;
      return route.fulfill({ contentType: type, body: readFileSync(join(root, name)) });
    });
    await publicPage.goto('https://public.example/new-year/?preview=midnight');
    await countdown(publicPage, '2028', ['364', '00', '00', '00']);
    await publicPage.close();
    console.log('public-origin preview query ignored passed');

    const jan1 = midnight + 12 * 3600000;
    const direct = await open(mobile, jan1, file);
    await celebration(direct);
    await visible(direct, '#replay-fireworks');
    await direct.locator('#open-letter').tap();
    await visible(direct, '#letter-local-note');
    await visible(direct, '#letter-compose', false);
    const reduced = await open({ ...mobile, reducedMotion: 'reduce' }, jan1);
    await celebration(reduced);
    await visible(reduced, '#fireworks', false);
    await visible(reduced, '#replay-fireworks', false);
    const narrow = await open({ ...mobile, viewport: { width: 320, height: 844 } }, midnight + 86400000);
    await countdown(narrow, '2028', ['364', '00', '00', '00']);
    await layout(narrow);
    assert.ok(await narrow.locator('#days').evaluate(days => {
      const digits = days.getBoundingClientRect();
      const card = days.parentElement.getBoundingClientRect();
      return digits.left >= card.left && digits.right <= card.right;
    }), 'three-digit day value overflows its card');
    assert.deepEqual(errors, [], 'browser errors or failed required requests');
    console.log('Jan 1 direct file, reduced motion, Jan 2 at 320px and required requests passed');
  } finally {
    try { await browser?.close(); } finally { server.close(); }
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

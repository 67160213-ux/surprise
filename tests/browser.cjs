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
]);
const midnight = Date.parse('2027-01-01T00:00:00+07:00');
const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const screens = process.env.SURPRISE_SCREENSHOTS;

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

async function screenshot(page, name) {
  if (screens) await page.screenshot({ path: join(screens, `${name}.png`), scale: 'css' });
}

async function main() {
  const { chromium } = require('playwright');
  if (screens) mkdirSync(screens, { recursive: true });
  const server = createServer((req, res) => {
    const asset = assets.get(req.url);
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
      ['index.html', 'styles.css', 'app.js'].some(name => requestUrl === new URL(name, file).href);
    async function open(options, time, urlToOpen = url, rollover = false) {
      const page = await browser.newPage({ timezoneId: 'Asia/Bangkok', ...options });
      page.setDefaultTimeout(5000);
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
      await page.clock.runFor(650);
      await celebration(page);
      await visible(page, '#fireworks');
      await painted(page);
      if (name === 'desktop') await screenshot(page, 'celebration');
      await page.clock.runFor(1100);
      await visible(page, '#fireworks');
      await page.clock.runFor(100);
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
      console.log(`${name}: layout, rollover, fireworks stop, visibility and replay passed`);
    }

    const jan1 = midnight + 12 * 3600000;
    const direct = await open(mobile, jan1, file);
    await celebration(direct);
    await visible(direct, '#replay-fireworks');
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

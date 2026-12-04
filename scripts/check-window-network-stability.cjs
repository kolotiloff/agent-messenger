// Delay network reads independently and measure the actual settings cards.
// Optional: PLAYWRIGHT_MODULE, BROWSER_ENGINE, SCREENSHOT_DIR.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { projects, reply } = require('./check-window-project-split.cjs');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const engine = process.env.BROWSER_ENGINE || 'chromium';
const assets = path.resolve(__dirname, '../internal/localui/assets');
const output = process.env.SCREENSHOT_DIR;
const base = { host: { addresses: [], devices: [] }, member: {}, peers: [] };
const connectedAt = '2026-12-01T12:00:00Z';
const hosted = { ...base, host: { ...base.host, enabled: true, running: true, scope: 'lan', port: 47100, addresses: ['192.0.2.20:47100'] } };
const paired = { ...base, member: { connected: true, reachable: true, address: '192.0.2.20:47100',
  checked_at: connectedAt, broker_id: 'fixture-host', device_id: 'fixture-device', connected_at: connectedAt } };
const team = { name: 'Тестовая команда', gateway: '192.0.2.20:47100', can_create: true,
  grant: { policy: 'deny', revision: 'fixture' }, since: connectedAt };
const types = { js: 'application/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', html: 'text/html' };

function gate() {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  return { wait, release };
}

async function settings(browser, initial) {
  const page = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1050, height: 850 }, colorScheme: 'dark' });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    window.amDesktop = 'mac';
    window.messengerInitialTheme = 'dark';
    window.webkit = { messageHandlers: { app: { postMessage() {} }, composerDictation: { postMessage() {} } } };
  });
  const fixture = { snapshot: initial, network: gate(), details: gate(), team, action: gate() };
  await page.route('https://messenger-preview.test/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/server') {
      const snapshot = fixture.snapshot;
      if (url.searchParams.has('team')) {
        const response = fixture.team;
        await fixture.details.wait;
        return route.fulfill({ json: { ...snapshot, paired_team: response } });
      }
      await fixture.network.wait;
      return route.fulfill({ json: snapshot });
    }
    if (url.pathname === '/api/server-action') {
      await fixture.action.wait;
      return route.fulfill({ status: 400, json: { detail: 'Не удалось сохранить разрешение команды.' } });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: reply(url, 'game', projects) });
    const filename = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const contentType = types[path.extname(filename).slice(1)];
    const body = await fs.readFile(path.join(assets, filename)).catch(() => null);
    if (!body) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType, body: filename === 'index.html'
      ? body.toString().replace('id="am-concept"', 'id="am-concept" class="am-task-sidebar-preview"') : body });
  });
  await page.goto('https://messenger-preview.test/#preview-only');
  const networkTab = page.locator('button[data-tab=server]');
  const enter = async () => {
    await page.locator('#settings-open').click();
    await page.locator('#settings-menu-open').click();
    await networkTab.click();
  };
  await enter();
  return { page, fixture, errors, enter, networkTab };
}

function geometry(page, selector) {
  return page.locator(selector).evaluateAll(nodes => {
    const top = document.querySelector('[data-team-tabs=scope]').getBoundingClientRect().bottom;
    return nodes.map(node => {
      const rect = node.getBoundingClientRect();
      return [rect.top - top, rect.height].map(Math.round);
    });
  });
}

async function capture(page, name, fullWindow = false) {
  if (output) {
    await fs.mkdir(output, { recursive: true });
    const target = fullWindow ? page : page.locator('.am-server');
    await target.screenshot({ path: path.join(output, engine + '-' + name + '.png'), animations: 'disabled' });
  }
}

(async () => {
  const browser = await playwright[engine].launch();
  try {
    const local = await settings(browser, hosted);
    const mode = local.page.locator('#network-load-status');
    const localCards = '#team-local > section:not([hidden])';
    assert(await mode.isVisible());
    assert(await local.page.locator('#member-code').isHidden());
    await capture(local.page, 'network-loading');
    local.fixture.network.release();
    await local.page.locator('#host-running').waitFor();
    const loaded = await geometry(local.page, localCards);
    await local.page.locator('#settings-close').click();
    await local.enter();
    assert.deepEqual(await geometry(local.page, localCards), loaded);
    if (output) {
      await local.page.locator('#team-local-roster-title').scrollIntoViewIfNeeded();
      await capture(local.page, 'network-reopened', true);
    }
    assert.deepEqual(local.errors, []);
    await local.page.close();

    const { page, fixture, errors, networkTab } = await settings(browser, paired);
    const shared = page.locator('#team-tab-shared');
    const mine = page.locator('#team-tab-local');
    const pending = page.locator('#team-paired-status');
    const connection = page.locator('#team-link-status');
    const joinForm = page.locator('#team-join-form');
    const cards = '#team-shared > .am-card';
    const nextRead = (details = false) => page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/server' && new URL(response.url()).searchParams.has('team') === details);
    const waitConnection = text => connection.getByText(text, { exact: true }).waitFor();

    await shared.click();
    assert(await joinForm.isHidden());
    const connectionTop = (await geometry(page, cards))[1][0];
    fixture.network.release();
    await pending.getByText('Проверяем команду на сервере сети…').waitFor();
    assert(await joinForm.isHidden());
    assert.equal((await geometry(page, cards))[1][0], connectionTop);
    await capture(page, 'team-loading');
    const firstDetails = nextRead(true);
    fixture.details.release();
    await firstDetails;
    await waitConnection('Подключено');
    const stable = await geometry(page, cards);
    assert.equal(stable[1][0], connectionTop);

    // Refresh with a plain snapshot while away from Team, then reopen it
    // while the detailed response is still in flight.
    fixture.details = gate();
    await mine.click();
    const plain = nextRead();
    await page.locator('#settings-general').click();
    await plain;
    await networkTab.click();
    await shared.click();
    assert(await connection.isVisible());
    assert(await pending.isHidden());
    assert(await joinForm.isHidden());
    assert.deepEqual(await geometry(page, cards), stable);
    await capture(page, 'team-reopened');
    const repeatedDetails = nextRead(true);
    fixture.details.release();
    await repeatedDetails;
    await waitConnection('Подключено');
    assert.deepEqual(await geometry(page, cards), stable);

    await page.locator('[aria-controls=team-policy-menu]').click();
    await page.getByRole('option', { name: 'Спрашивать каждый раз', exact: true }).click();
    assert.deepEqual(await geometry(page, cards), stable);
    fixture.action.release();
    await page.locator('#toasts').getByText('Не удалось сохранить разрешение команды', { exact: true }).waitFor();
    assert.deepEqual(await geometry(page, cards), stable);
    await capture(page, 'team-action-error', true);
    await page.locator('#toasts .am-toast-close').click();

    fixture.team = { problem: 'Сервер сети не отвечает.' };
    await mine.click();
    await shared.click();
    await waitConnection('Нет связи');
    assert(await page.locator('[aria-controls=team-policy-menu]').isDisabled());
    assert.deepEqual(await geometry(page, cards), stable);
    await capture(page, 'team-offline');

    // A different pairing must load its own state before showing any form.
    fixture.snapshot = { ...paired, member: { ...paired.member, broker_id: 'other-fixture-host' } };
    await mine.click();
    await nextRead();
    fixture.details = gate();
    fixture.team = { can_create: true };
    await shared.click();
    await pending.getByText('Проверяем команду на сервере сети…').waitFor();
    assert(await connection.isHidden());
    assert(await joinForm.isHidden());
    fixture.details.release();
    await joinForm.waitFor();
    assert(await pending.isHidden());
    assert.deepEqual(errors, []);
    console.log(engine + ': cold and repeat entry, delayed reads, fixed card positions, action and connection errors, and changed pairing passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

// T-371. Exercise the real window assets with fictional network responses.
// Requires Playwright and its browser. BROWSER_ENGINE selects chromium or webkit.
const {strict: assert} = require('node:assert');
const fs = require('node:fs/promises');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assets = path.resolve(__dirname, '../internal/localui/assets');

(async () => {
  const engine = process.env.BROWSER_ENGINE || 'chromium';
  const browser = await playwright[engine].launch({headless: true});
  try {
    const page = await browser.newPage({viewport: {width: 1250, height: 800}, locale: 'ru'});
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const at = new Date().toISOString();
    const task = {id: 'task-1', project: 'Game', title: 'Первая задача', agent: 'codex', state: 'done',
      created_at: at, finished_at: at, keep_open: true, edit: {title: 0, archive: 0}};
    const legacy = {...task, id: 'task-2', title: 'Старый клиент', state: 'running', edit: undefined};
    const peer = {peer: 'fixture-origin', name: 'Источник', age: 0, tasks: [task, legacy]};
    const writes = [];
    let accepted = false;
    let result = '';
    let noticesAvailable = true;
    let oldClient = true;
    let dropSubmitReply = true;
    let seen = '';
    const first = 'http://127.0.0.1:18731';
    const second = 'http://127.0.0.1:18732';
    await page.route(/^http:\/\/127\.0\.0\.1:1873[12]\//, async route => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/api/task-metadata-submit') {
        if (oldClient) return route.fulfill({status: 502, json: {ok: false, state: 'client_outdated'}});
        writes.push(route.request().postDataJSON());
        result = 'pending';
        accepted = false;
        seen = '';
        if (dropSubmitReply) {
          dropSubmitReply = false;
          return route.abort('failed');
        }
        return route.fulfill({json: {ok: true, result: {state: result}}});
      }
      if (pathname === '/api/task-metadata-notices') {
        if (oldClient) return route.fulfill({status: 502, json: {ok: false, state: 'client_outdated'}});
        if (!noticesAvailable) return route.fulfill({status: 503, json: {ok: false, state: 'unconfirmed'}});
        const r = writes.at(-1);
        if (result === 'committed' && !accepted) {
          accepted = true;
          if (r.action === 'rename') {
            task.title = r.title;
            task.edit.title++;
          } else {
            task.archived = r.action === 'archive';
            task.keep_open = !task.archived;
            task.edit.archive++;
          }
        }
        const notices = r && seen !== result ? [{id: r.id, peer: r.peer, task: r.task, title: task.title, state: result,
          ...(result === 'rejected' ? {reason: 'Название задачи уже изменилось.'} : {})}] : [];
        return route.fulfill({json: {ok: true, result: notices}});
      }
      if (pathname === '/api/task-metadata-ack') {
        const {id, state} = route.request().postDataJSON();
        assert.equal(id, writes.at(-1).id);
        if (result === state) seen = state;
        return route.fulfill({json: {ok: true}});
      }
      const api = {
        '/api/window': {project: 'Game', projects: [{name: 'Game'}], folder: '/fictional/Game',
          tasks: [], agents: [], shared: [peer], tasks_enabled: true, computer_name: 'Наблюдатель'},
        '/api/onboarding': {pending: false},
        '/api/client-info': {client: 'running', outdated: false},
        '/api/server': {host: {running: false}, member: {connected: true},
          peers: [{id: peer.peer, name: peer.name, age: 0, agents: []}], updates: []},
        '/api/window-watch': {window: String(writes.length), feed: '0'},
        '/api/discovery': {agents: []},
        '/api/machine-order': {order: []},
      };
      if (pathname.startsWith('/api/')) return route.fulfill({json: api[pathname] || {ok: true}});
      const filename = pathname === '/' ? 'index.html' : pathname.slice(1);
      if (!['index.html', 'app.js', 'app.css', 'i18n.js', 'file-viewer.js', 'file-viewer.css'].includes(filename)) {
        return route.fulfill({status: 404, body: ''});
      }
      let body = await fs.readFile(path.join(assets, filename), 'utf8');
      if (filename === 'index.html') body = body.replace('id="am-concept"', 'id="am-concept" class="am-task-sidebar-preview"');
      return route.fulfill({body, contentType: filename.endsWith('.js') ? 'text/javascript' : filename.endsWith('.css') ? 'text/css' : 'text/html'});
    });
    await page.goto(first + '/#fixture');
    const row = title => page.locator('.am-sidebar-task, #task-list .am-task').filter({hasText: title});
    const menu = page.locator('#device-menu:popover-open');
    const menuItem = text => menu.getByText(text, {exact: true});
    const openMenu = async (title, item) => {
      await row(title).click({button: 'right'});
      await menuItem(item).click();
    };

    const pending = page.getByText('Ожидаем подтверждения изменения от компьютера-источника', {exact: true});
    const confirmed = page.locator('.am-chat-footer .am-toast[role=status]').filter({
      has: page.getByText('Изменение задачи подтверждено', {exact: true}),
    });
    const acknowledge = async () => {
      await confirmed.getByRole('button', {name: 'Закрыть', exact: true}).click();
      await confirmed.waitFor({state: 'hidden'});
    };
    const rename = async () => {
      await openMenu(task.title, 'Переименовать задачу');
      await page.getByRole('textbox', {name: 'Название задачи', exact: true}).fill('Новое название');
      await page.locator('#confirm-go').click();
    };
    await row(task.title).click();
    await rename();
    await page.locator('#confirm-error').getByText('В фоне старая версия клиента, перезапустите его', {exact: true}).waitFor();
    assert.equal(writes.length, 0);
    assert.equal(await confirmed.count(), 0);
    oldClient = false;
    // Reload the upgraded client first. The edit reply is then lost after the
    // local client records the request, while its list is also unavailable.
    await page.reload();
    noticesAvailable = false;
    await rename();
    await page.locator('.am-chat-footer .am-toast').getByText('Ответ не получен, результат неизвестен. Проверьте состояние, прежде чем повторять', {exact: true}).waitFor();
    assert.equal(writes.length, 1);
    assert.deepEqual({...writes[0], id: undefined}, {id: undefined, peer: peer.peer, task: task.id,
      action: 'rename', previous: 'Первая задача', title: 'Новое название', version: 0});
    assert.equal(await confirmed.count(), 0);

    await page.goto(second + '/#fixture');
    await row('Первая задача').waitFor({state: 'visible'});
    assert.equal(await confirmed.count(), 0);
    noticesAvailable = true;
    await pending.waitFor();
    assert.equal(await confirmed.count(), 0);
    await rename();
    await page.locator('#confirm-error').getByText('Ожидаем подтверждения изменения от компьютера-источника').waitFor();
    assert.equal(writes.length, 1);
    await page.keyboard.press('Escape');
    result = 'committed';
    await confirmed.waitFor();
    assert.equal(writes.length, 1);
    await page.reload();
    await confirmed.waitFor();
    await acknowledge();
    await row('Новое название').click();
    await page.locator('#task-head, .am-pane-tab').getByText('Новое название', {exact: true}).first().waitFor();

    await openMenu('Новое название', 'Отправить в архив');
    await page.getByText('Ожидаем подтверждения изменения от компьютера-источника').waitFor();
    assert.equal(writes[1].version, 0);
    assert.equal(writes[1].finished_at, at);
    result = 'committed';
    await confirmed.waitFor();
    await acknowledge();
    await page.locator('#list-toggle').click();
    const archived = page.locator('#task-list .am-archive-task').filter({hasText: 'Новое название'});
    await archived.waitFor();
    await archived.click({button: 'right'});
    assert.equal(await menuItem('Убрать из архива навсегда').count(), 0);
    await menuItem('Восстановить из архива').click();
    await page.getByText('Ожидаем подтверждения изменения от компьютера-источника').waitFor();
    assert.equal(writes[2].version, 1);
    result = 'committed';
    await confirmed.waitFor();
    await acknowledge();
    await page.locator('.am-sidebar-task').filter({hasText: 'Новое название'}).waitFor();

    await rename();
    await pending.waitFor();
    result = 'rejected';
    const rejected = page.locator('.am-chat-footer .am-toast[role=status]').filter({
      has: page.getByText('Название задачи уже изменилось', {exact: true}),
    });
    await rejected.waitFor();
    await rejected.getByRole('button', {name: 'Закрыть', exact: true}).click();
    await rejected.waitFor({state: 'hidden'});

    await row(legacy.title).click({button: 'right'});
    assert.equal(await menuItem('Переименовать задачу').count(), 0);
    assert.equal(await menuItem('Отправить в архив').count(), 0);
    assert.deepEqual(errors, []);
    console.log(`Remote task metadata window passed (${engine})`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

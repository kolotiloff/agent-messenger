// T-156. Exercise shared chat reads and sends using the real window assets.
const {strict: assert} = require('node:assert');
const fs = require('node:fs/promises');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assets = path.resolve(__dirname, '../internal/localui/assets');
const shots = process.env.SCREENSHOT_DIR;

(async () => {
  const engine = process.env.BROWSER_ENGINE || 'chromium';
  const browser = await playwright[engine].launch({headless: true});
  try {
    const page = await browser.newPage({viewport: {width: 1200, height: 760}, locale: 'ru',
      ...(shots ? {colorScheme:'dark',deviceScaleFactor:2} : {})});
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const at = new Date().toISOString();
    const task = {id: 'shared', project: 'Game', title: 'Чат в сети', agent: 'codex', state: 'running',
      chat: true, chat_write: true, created_at: at};
    const legacy = {...task, id: 'legacy', title: 'Старый клиент', chat: undefined, chat_write: undefined, report: 'Короткий отчёт'};
    const legacyEmpty = {...legacy, id: 'legacy-empty', title: 'Задача без отчёта', report: ''};
    const empty = {...task, id: 'empty', title: 'Пустая переписка'};
    const peer = {peer: 'origin', name: 'ПК-2', age: 0, tasks: [task, legacy, legacyEmpty, empty]};
    const lost = {...legacy, id: 'lost', title: 'Задача другого компьютера'};
    const offline = {peer: 'offline', name: 'ПК-3', age: -1, tasks: [lost]};
    const ownLost = {...lost, id: 'own-lost', title: 'Моя задача на другом компьютере',
      remote: {id: offline.peer, name: offline.name, lost: true, last_seen: new Date(Date.now() - 120000).toISOString()}};
    const part = (n, text = 'Сообщение ' + n) => ({key: String(n), message: n,
      item: {kind: 'text', author: 'worker', text, at}});
    const parts = (start, end) => Array.from({length: end - start}, (_, i) => part(start + i));
    let updated = false, failOlder = true, failInitial = true, sourceOffline = false;
    const requests = [], submissions = [];
    let releaseInitial;
    const initial = new Promise(resolve => { releaseInitial = resolve; });
    let gap = false;
    let noteState = '';
    const noteText = 'Сообщение с третьего компьютера';
    const notePart = state => ({key: 'note-'+state, message: 30, item: {
      kind: 'note', author: 'owner', sender_computer: 'Наблюдатель', text: noteText, at, state,
    }});
    await page.route('http://127.0.0.1:18735/**', async route => {
      const url = new URL(route.request().url());
      const pathname = url.pathname;
      if (pathname === '/api/shared-task-note') {
        assert.equal(route.request().method(), 'POST');
        const note = route.request().postDataJSON();
        assert.equal(note.peer, peer.peer);
        assert.equal(note.task, task.id);
        assert.equal(note.text, noteText);
        submissions.push(note);
        if (submissions.length === 1) return route.fulfill({status: 503, json: {ok: false, state: 'unconfirmed'}});
        noteState = 'sent';
        return route.fulfill({json: {ok: true, result: {state: 'queued'}}});
      }
      if (pathname === '/api/shared-task-chat-cache') {
        if(sourceOffline && url.searchParams.get('task')===task.id) return route.fulfill({json:{
          state:'ready',start:29,known:'cached',parts:[part(29,'Сохранённый ответ с ПК-2')]}});
        return route.fulfill({json:{state:'missing'}});
      }
      if (pathname === '/api/shared-task-chat') {
        const q = Object.fromEntries(url.searchParams);
        requests.push(q);
        assert.equal(q.peer, peer.peer);
        if (q.task === empty.id) return route.fulfill({json: q.known
          ? {state: 'unchanged'} : {state: 'ready', start: 0, known: 'empty', parts: []}});
        assert.equal(q.task, task.id);
        if (sourceOffline) return route.fulfill({json:{state:'offline'}});
        if (failInitial) {
          failInitial = false;
          await initial;
          return route.fulfill({json: {state: 'timeout'}});
        }
        if (gap) {
          if (q.before === '60.59') return route.fulfill({json: {state:'ready',start:45,before:'45.44',parts:parts(45,60)}});
          if (q.before === '45.44') return route.fulfill({json: {state:'ready',start:30,before:'30.updated',parts:[notePart('delivered'),...parts(31,45)]}});
          if (q.known === 'gap') return route.fulfill({json:{state:'unchanged'}});
          return route.fulfill({json:{state:'ready',start:60,previous:'59',before:'60.59',known:'gap',parts:parts(60,65)}});
        }
        if (q.before) {
          await new Promise(resolve => setTimeout(resolve, 300));
          if (failOlder) {
            failOlder = false;
            return route.fulfill({json: {state: 'timeout'}});
          }
          assert.equal(q.before, '10.9');
          return route.fulfill({json: {state: 'ready', start: 0, parts: parts(0, 10)}});
        }
        if (noteState && q.known) {
          const version = 'note-'+noteState;
          if (q.known === version) return route.fulfill({json: {state: 'unchanged'}});
          return route.fulfill({json: {state: 'ready', start: 30, previous: 'updated',
            known: version, after: '30.updated', parts: [notePart(noteState)]}});
        }
        if (q.known) {
          if (!updated || q.known === 'v2') return route.fulfill({json: {state: 'unchanged'}});
          assert.equal(q.after, '29.28');
          return route.fulfill({json: {state: 'ready', start: 29, previous: '28', before: '29.28',
            after: '29.28', known: 'v2', parts: [{...part(29, 'Обновлённый ответ'), key: 'updated'}]}});
        }
        if (updated) return route.fulfill({json: {state: 'ready', start: 10, previous: '9', before: '10.9',
          after: '29.28', known: 'v2', parts: [...parts(10, 29), {...part(29, 'Обновлённый ответ'), key: 'updated'}]}});
        await new Promise(resolve => setTimeout(resolve, 500));
        if (failInitial) {
          failInitial = false;
          await new Promise(resolve => setTimeout(resolve, 300));
          return route.fulfill({json: {state: 'timeout'}});
        }
        return route.fulfill({json: {state: 'ready', start: 10, previous: '9', before: '10.9',
          after: '29.28', known: 'v1', parts: parts(10, 30)}});
      }
      const api = {
        '/api/window': {project: 'Game', projects: [{name: 'Game'}], folder: '/fictional/Game',
          tasks: [ownLost], agents: [], shared: [peer, offline], tasks_enabled: true, computer_name: 'Наблюдатель'},
        '/api/onboarding': {pending: false},
        '/api/client-info': {client: 'running', outdated: false},
        '/api/server': {host: {running: false}, member: {connected: true},
          peers: [peer, offline].map(({peer: id, name, age}) => ({id, name, age, agents: []})), updates: []},
        '/api/project-activity': {project: 'Game'},
        '/api/discovery': {agents: []},
        '/api/machine-order': {order: []},
      };
      if (pathname.startsWith('/api/')) return route.fulfill({json: api[pathname] || {ok: true}});
      const filename = pathname === '/' ? 'index.html' : pathname.slice(1);
      if (filename === 'activity-mark.png') return route.fulfill({contentType:'image/png',body:await fs.readFile(path.join(assets,filename))});
      if (!['index.html', 'app.js', 'app.css', 'i18n.js', 'file-viewer.js', 'file-viewer.css'].includes(filename)) {
        return route.fulfill({status: 404, body: ''});
      }
      let body = await fs.readFile(path.join(assets, filename), 'utf8');
      if (filename === 'index.html') body = body.replace('id="am-concept"', 'id="am-concept" class="am-task-sidebar-preview"');
      return route.fulfill({body, contentType: filename.endsWith('.js') ? 'text/javascript' : filename.endsWith('.css') ? 'text/css' : 'text/html'});
    });
    await page.goto('http://127.0.0.1:18735/#fixture');
    const row = title => page.locator('.am-sidebar-task, #task-list .am-task').filter({hasText: title});
    const lostLabel = title => row(title).getByText('Связь потеряна', {exact: true});
    assert.match(await lostLabel(ownLost.title).getAttribute('title'), /^«ПК-3» не на связи с /);
    assert.equal(await lostLabel(lost.title).getAttribute('title'), '«ПК-3» больше нет в сети');
    await row(task.title).click();
    const thread = page.locator('#thread');
    const message = text => thread.getByText(text, {exact: true});
    const composer = page.locator('#shared-compose');
    const retry = thread.getByRole('button', {name: 'Повторить'});
    const loading = thread.getByRole('status', {name:'Загружаем переписку с ПК-2…'});
    await loading.waitFor();
    assert.equal(await loading.textContent(),'');
    const mark = loading.locator('.am-activity-mark');
    assert.equal(await mark.isVisible(),true);
    assert.match(await mark.evaluate(node=>getComputedStyle(node).maskImage),/activity-mark\.png/);
    assert.equal(await mark.evaluate(node=>getComputedStyle(node).animationName),'am-spin');
    if (shots) await page.screenshot({path:path.join(shots,`chat-opening-${engine}.png`)});
    releaseInitial();
    assert.equal(await composer.isVisible(), false, 'hide the composer while opening the chat');
    await message('Нет ответа от ПК-2').waitFor();
    assert.equal(await composer.isVisible(), false, 'a failed first page leaves the composer hidden');
    await retry.click();
    await loading.waitFor();
    assert.equal(await composer.isVisible(), false, 'keep the composer hidden during retry');
    await message('Сообщение 29').waitFor();
    await loading.waitFor({state:'detached'});
    await composer.waitFor();
    const composerStyles = id => page.locator(id + ' .am-compose-field').evaluate(field => {
      const {backgroundColor, borderTopWidth, borderTopLeftRadius, paddingLeft} = getComputedStyle(field);
      return {backgroundColor, borderTopWidth, borderTopLeftRadius, paddingLeft};
    });
    assert.deepEqual(await composerStyles('#shared-compose'), await composerStyles('#compose'));
    assert.notEqual((await composerStyles('#shared-compose')).paddingLeft, '0px');
    assert.equal(await message('Сообщение 0').count(), 0);
    assert.equal(await page.locator('#compose').isVisible(), false);
    assert.ok(await thread.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop < 2));
    await thread.evaluate(node => { node.scrollTop = 0; });
    const olderLoading = thread.getByRole('status', {name:'Загружаем предыдущие сообщения…'});
    assert.equal(await olderLoading.count(),0);
    await thread.evaluate(node => node.dispatchEvent(new WheelEvent('wheel', {deltaY:-64})));
    await olderLoading.waitFor();
    assert.equal(await olderLoading.locator('.am-activity-mark').isVisible(),true);
    await message('Нет ответа от ПК-2').waitFor();
    assert.equal(await composer.isVisible(), true, 'a failed older page keeps the loaded chat writable');
    const anchor = message('Сообщение 10');
    const anchorY = (await anchor.boundingBox()).y;
    const anchorNode = await anchor.elementHandle();
    await retry.click();
    await message('Сообщение 0').waitFor();
    assert.ok(Math.abs((await anchor.boundingBox()).y - anchorY) < 32, 'the reading position moved');
    assert.equal(await anchorNode.evaluate(node => node.isConnected), true);
    assert.equal(await retry.count(), 0);
    assert.equal(await thread.getByRole('button', {name: 'Загрузить предыдущие сообщения'}).count(), 0);
    updated = true;
    await message('Обновлённый ответ').waitFor();
    assert.equal(await message('Сообщение 29').count(), 0);
    assert.equal(await message('Сообщение 0').count(), 1);
    assert.ok(await thread.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop > 40));
    await page.locator('#to-bottom').click();
    await page.waitForFunction(() => { const n = document.querySelector('#thread'); return n.scrollHeight - n.clientHeight - n.scrollTop < 2; });
    const input = page.locator('#shared-note-text');
    const send = page.locator('#shared-note-send');
    const status = page.locator('#shared-note-status');
    await input.fill(noteText);
    await input.press('Enter');
    await status.getByText('Отправка не подтверждена. Можно повторить без дубликата', {exact: true}).waitFor();
    assert.equal(await input.inputValue(), noteText);
    assert.equal(submissions.length, 1);
    await row(legacy.title).click();
    assert.equal(await input.isVisible(), false);
    await row(task.title).click();
    await input.waitFor();
    assert.equal(await input.inputValue(), noteText);
    await message('Обновлённый ответ').waitFor();
    await send.click();
    await message(noteText).waitFor();
    assert.equal(await input.inputValue(), '');
    assert.equal(submissions.length, 2);
    assert.equal(submissions[0].op_id, submissions[1].op_id);
    const bubble = thread.locator('.am-message-group').filter({hasText: noteText});
    await bubble.getByText('Наблюдатель', {exact: true}).waitFor();
    await bubble.getByText('В очереди', {exact: true}).waitFor();
    noteState = 'delivered';
    await bubble.getByText('Передано исполнителю', {exact: true}).waitFor();
    assert.equal(await message(noteText).count(), 1);
    gap = true;
    const savedNode = await message('Обновлённый ответ').elementHandle();
    await message('Сообщение 64').waitFor();
    await message('Сообщение 45').waitFor();
    const bridge = thread.getByRole('button', {name:'Загрузить пропущенные сообщения'});
    await bridge.click();
    await message('Сообщение 31').waitFor();
    assert.equal(await bridge.count(),0);
    assert.equal(await message(noteText).count(),1);
    assert.equal(await savedNode.evaluate(n=>n.isConnected),true);
    gap = false;
    await row(legacy.title).click();
    sourceOffline=true;
    await row(task.title).click();
    await message('Сохранённый ответ с ПК-2').waitFor();
    await message('Нет ответа от ПК-2').waitFor();
    assert.equal(await message('Сохранённый ответ с ПК-2').count(),1);
    sourceOffline=false;
    await row(empty.title).click();
    await message('Сообщений пока нет').waitFor();
    await composer.waitFor();
    await row(legacy.title).click();
    await message(legacy.report).waitFor();
    await thread.locator('.am-chat-status').getByText('Полная история задачи на ПК-2', {exact: true}).waitFor();
    await row(legacyEmpty.title).click();
    await thread.locator('.am-chat-status').getByText('Отчёта пока нет. Полная история задачи на ПК-2', {exact: true}).waitFor();
    const sent = requests.length;
    await page.waitForTimeout(4000);
    assert.equal(requests.length, sent);
    assert.equal(await input.isVisible(), false);
    await page.evaluate(() => localStorage.setItem('messenger-lang', 'en'));
    await page.reload();
    for (const task of [ownLost, lost]) {
      await row(task.title).getByText('Contact lost', {exact: true}).waitFor();
    }
    assert.deepEqual(errors, []);
    console.log(engine + ': shared chat, pagination, retry, note delivery, legacy summary, and localized lost-contact captions');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

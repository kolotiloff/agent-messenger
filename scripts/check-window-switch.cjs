// Browser check with fictional HTTP responses only (T-265). No Kotel
// process, model or user profile is opened. Switching projects shows
// the new conversation's activity mark while it loads. An
// empty project on a computer that has seen tasks says that it has none.
// Requires Playwright. Optional: PLAYWRIGHT_MODULE, BROWSER_ENGINE
// (chromium/webkit), SCREENSHOT_DIR.
const {strict: assert} = require('node:assert');
const fs = require('node:fs/promises');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assets = path.resolve(__dirname, '../internal/localui/assets');
const shots = process.env.SCREENSHOT_DIR;

async function assertOpening(loader) {
  await loader.waitFor();
  assert.equal(await loader.textContent(), '');
  assert.equal(await loader.evaluate(node => {
    const mark = node.querySelector('.am-activity-mark');
    const box = mark.getBoundingClientRect(), pane = node.parentElement.getBoundingClientRect();
    return getComputedStyle(mark).maskImage.includes('activity-mark.png') &&
      Math.abs(box.x + box.width / 2 - pane.x - pane.width / 2) < 1 &&
      Math.abs(box.y + box.height / 2 - pane.y - pane.height / 2) < 1;
  }), true, 'the Kotel mark is centered in the newly selected chat');
}

(async () => {
  const engine = process.env.BROWSER_ENGINE || 'chromium';
  const browser = await playwright[engine].launch({headless: true});
  try {
    for (const scheme of ['light', 'dark']) {
      const context = await browser.newContext({viewport: {width: 1100, height: 700}, colorScheme: scheme, deviceScaleFactor: shots ? 2 : 1});
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const began = new Date(Date.now() - 4 * 60 * 1000).toISOString();
      const task = (id, project, title, state) => ({id, project, title, agent: 'codex', state, created_at: began, started_at: began, updated_at: began, model: 'gpt-6.2-sol[effort=medium]'});
      const tasks = {
        Frame: [task('frame-1', 'Frame', 'Проверить сборку сцены', 'running'), task('frame-2', 'Frame', 'Обновить меню', 'done')],
        Site: [task('site-1', 'Site', 'Собрать страницу загрузки', 'done')],
        Server: [],
      };
      let feedDelay = 0, windowDelay = 0, windowUnavailable = false, windowMalformed = false;
      let launchState = {}, resumePosts = 0;
      let firstRun = false, desktopPreview = false, folder = '', modelReady = false;
      let draftStart, draftPosts = 0;
      let draftMessage = 'Первая задача';
      let archiveFrame, archivedFeed, archivedReply, releaseOlder, shortOlderRequested, mismatchedArchive=false, sharedArchive=null;
      let archiveReads = 0;
      const shortArchiveReads=[];
      let archivePosts = 0;
      let deletePosts = 0, steerPosts = 0;
      let liveChunks = [], newTask, newTaskItems = [], newTaskArchiveRequests = 0, draftProjectReady = false;
      let readingText = '';
      const followupAt = new Date(Date.parse(began) + 1000).toISOString();
      const chunkAt = new Date(Date.parse(began) + 2000).toISOString();
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (route.request().method() === 'POST') {
          if (url.pathname === '/api/resume') {
            resumePosts++;
            launchState = {};
            return route.fulfill({json: {ok:true}});
          }
          if (url.pathname === '/api/task-start' && draftStart) {
            draftPosts++;
            assert.equal(route.request().postDataJSON().text, draftMessage);
            await draftStart;
            return route.fulfill({status: 400, json: {ok: false, detail: 'Агент не авторизован.'}});
          }
          if (url.pathname === '/api/task-start') {
            const payload = route.request().postDataJSON();
            newTask = {...task('new-chat', payload.project, payload.text, 'running'), model: payload.model};
            tasks[payload.project].push(newTask);
            return route.fulfill({json: {ok: true, result: newTask.id}});
          }
          if (firstRun && url.pathname === '/api/project-folder') folder = route.request().postDataJSON().folder;
          if (url.pathname === '/api/task-archive') archivePosts++;
          if (url.pathname === '/api/task-note-steer') {
            assert.deepEqual(route.request().postDataJSON(), {task: 'live', note: 'steered-note'});
            steerPosts++;
            const note = liveChunks.find(item => item.note_id === 'steered-note');
            note.state = 'steer_requested';
            delete note.deletable_note;
            return route.fulfill({json:{ok:true}});
          }
          if (url.pathname === '/api/task-note-delete') {
            const {task, note: id} = route.request().postDataJSON();
            assert.equal(task, 'live');
            deletePosts++;
            const note = liveChunks.find(item => item.deletable_note === id);
            assert(note, 'only a note with a recall action may be recalled');
            if (note.state === 'pending') liveChunks = liveChunks.filter(item => item !== note);
            else {
              note.state = 'deleting';
              delete note.deletable_note;
            }
          }
          if (url.pathname === '/api/task-note' && route.request().postDataJSON().task === 'archive-1') {
            archivedReply = route.request().postDataJSON().text;
            Object.assign(tasks.Frame.find(t => t.id === 'archive-1'), {archived: false, archive_version: 2, can_continue: false, state: 'running'});
          }
          return route.fulfill({json: {ok: true}});
        }
        if (url.pathname === '/api/window') {
          if (windowUnavailable) return route.fulfill({status:503, json:{detail:'Клиент Kotel не запущен или не отвечает. Данные не обновляются.'}});
          if (windowMalformed) return route.fulfill({json:{}});
          if (firstRun) return route.fulfill({json: {projects: [{name: 'Frame', folder}], project: 'Frame', folder,
            agents: modelReady ? [{agent: 'codex', models: ['gpt-6.2-sol[effort=medium]']}] : [],
            tasks: [], shared: [], computer_name: 'Fixture Mac', tasks_enabled: true}});
          const name = url.searchParams.get('project') || 'Frame';
          const shortArchivePane=new URL(route.request().frame().url()).searchParams.get('task')==='archive-short';
          if (windowDelay) await wait(windowDelay);
          return route.fulfill({json: {projects: Object.keys(tasks).map(name => ({name, ...(draftProjectReady ? {folder: '/fictional/' + name} : {})})), project: name,
            folder: '/fictional/' + name, messenger: '/fictional/messenger', data_root: '/fictional/data',
            agents: [{agent: 'codex', cli: '/fictional/codex', models: desktopPreview ? ['gpt-6.2-sol[effort=medium]', 'gpt-6.2-astra[effort=high]'] : []}], tasks: tasks[name],
            shared: name==='Frame'&&sharedArchive?[{peer:'pc2',name:'ПК-2',age:0,tasks:[sharedArchive]}]:[],
            coordinator: {connected: true, client: 'codex', active: true}, cursor_link: {state: 'connected'},
            computer_name: 'Fixture Mac', tasks_enabled: true, change_watch:shortArchivePane, ...launchState}});
        }
        if (url.pathname==='/api/window-changes') {
          assert.equal(url.searchParams.get('task'),'archive-short');
          if(url.searchParams.has('window'))await wait(1500);
          return route.fulfill({json:{window:'1',feed:'1'}}).catch(()=>{});
        }
        if (url.pathname === '/api/task') {
          if (feedDelay) await wait(feedDelay);
          const id = url.searchParams.get('id');
          if (id === newTask?.id) {
            if(url.searchParams.has('history')){
              newTaskArchiveRequests++;
              return route.fulfill({json:{task:newTask,history_version:'new-v1',
                history_before:url.searchParams.has('before')?'':'new-older',items:newTaskItems.slice(-2)}});
            }
            return route.fulfill({json:{task:newTask,items:[
              {kind:'task',author:'owner',text:newTask.title,at:began},...newTaskItems,
            ]}});
          }
          if (id === 'archive-1' && archivedFeed) await archivedFeed;
          if(id==='archive-1'&&mismatchedArchive){
            mismatchedArchive=false;
            return route.fulfill({json:{task:tasks.Frame[0],items:[]}});
          }
          const row = Object.values(tasks).flat().find(t => t.id === id);
          if(id==='archive-short'&&url.searchParams.has('history')){
            shortArchiveReads.push(url.searchParams.get('before'));
            if(url.searchParams.has('before')){
              await new Promise(resolve=>{releaseOlder=resolve;shortOlderRequested?.();});
              return route.fulfill({json:{task:row,history_version:'short-v1',items:[
                {kind:'text',text:'Начало короткого архива. '.repeat(240),at:began},
              ]}});
            }
            await wait(120);
            return route.fulfill({json:{task:row,history_version:'short-v1',history_before:'short-older',items:[
              {kind:'text',text:'Последнее сообщение короткого архива.',at:chunkAt},
            ]}});
          }
          const paged = id === 'archive-1' && url.searchParams.has('history');
          if (paged && url.searchParams.has('before')) {
            archiveReads++;
            await new Promise(resolve => { releaseOlder = resolve; });
            return route.fulfill({json:{task:row, history_version:'v1', items:[
              {kind:'task', author:'owner', text:'Начало архивной переписки.', at:began},
            ]}});
          }
          if (paged && url.searchParams.get('version') === 'v1') {
            return route.fulfill({json:{task:row, history_state:'unchanged', history_version:'v1', owner_thread:true}});
          }
          return route.fulfill({json: {task: row, ...(paged ? {history_version:'v1', history_before:'older', owner_thread:true} : {}), items: [
            {kind: 'task', author: id === 'live' ? 'owner' : 'coordinator', text: id === 'live' ? 'Ты координатор проекта. Задача: ' + row.title : 'Задача: ' + row.title, at: began, sender_agent: 'codex'},
            ...(id === 'live' ? [{kind: 'accepted', text: 'ПК-1', at: began}] : []),
            {kind: 'text', text: 'Работаю над задачей.', at: began, run: 1},
            ...(id==='frame-1'&&readingText?[{kind:'text',text:readingText,at:chunkAt,run:1}]:[]),
            ...(id === 'live' || id === 'archive-1' ? [{kind: 'answer', author: 'owner', text: 'Уточнение владельца.', at: followupAt}] : []),
            ...(id === 'archive-1' ? [{kind: 'text', text: 'Длинная история. '.repeat(400), at: chunkAt, run: 2}] : []),
            ...(id === 'archive-1' && archivedReply ? [{kind: 'answer', author: 'owner', text: archivedReply, at: chunkAt}] : []),
            ...(id === 'live' ? liveChunks : []),
          ]}});
        }
        const fixtures = {
          '/api/shared-task-chat': {state:'ready',start:0,known:'shared-archive',parts:[
            {key:'1',message:1,item:{kind:'text',author:'worker',text:'Ответ с другого компьютера.',at:began}},
          ]},
          '/api/client-info': {client: 'running', outdated: false},
          '/api/server': {host: {running: false, enabled: false, addresses: []}, member: {connected: false}, peers: [], updates: [], accept: true},
          '/api/discovery': {agents: []},
          '/api/agent-setup-status': [],
          '/api/self-update': {current: '0.0.0-preview.96'},
          '/api/machine-order': {order: null},
        };
        if (url.pathname.startsWith('/api/')) return route.fulfill({json: fixtures[url.pathname] || {ok: true}});
        if (url.pathname === '/blank') return route.fulfill({body: '', contentType: 'text/html'});
        if (url.pathname === '/task-pane' && url.searchParams.get('task')==='archive-1' && archiveFrame) await archiveFrame;
        const filename = ['/', '/task-pane'].includes(url.pathname) ? 'index.html'
          : url.pathname === '/html-preview' ? 'html-preview.html' : url.pathname.slice(1);
        if (filename === 'activity-mark.png') return route.fulfill({contentType:'image/png',body:await fs.readFile(path.join(assets,filename))});
        if (!['index.html', 'app.js', 'app.css', 'i18n.js', 'file-viewer.js', 'file-viewer.css', 'html-preview.html', 'icon.svg'].includes(filename)) return route.fulfill({status: 404, body: ''});
        const source = await fs.readFile(path.join(assets, filename), 'utf8');
        const body = (firstRun || desktopPreview) && filename === 'index.html'
          ? source.replace('<body>', '<body class="am-mac-titlebar">')
              .replace('id="am-concept"', 'id="am-concept" class="am-task-sidebar-preview"') : source;
        await route.fulfill({body, contentType:
          filename.endsWith('.js') ? 'text/javascript' : filename.endsWith('.css') ? 'text/css' : filename.endsWith('.svg') ? 'image/svg+xml' : 'text/html'});
      });
      // Record every welcome that is ever attached to the conversation pane.
      await page.addInitScript(() => {
        window.audioActions = [];
        Object.defineProperty(navigator, 'clipboard', {value: {writeText: async text => { window.copiedText = text; }}});
        window.webkit ??= {};
        window.webkit.messageHandlers ??= {};
        window.webkit.messageHandlers.conversationAudio = {postMessage: action => window.audioActions.push(action)};
        window.dictationActions = [];
        window.webkit.messageHandlers.composerDictation = {postMessage: action => window.dictationActions.push(action)};
        window.welcomeSeen = 0;
        new MutationObserver(() => { if (document.querySelector('#thread .am-welcome')) window.welcomeSeen++; })
          .observe(document, {childList: true, subtree: true});
      });
      await page.goto('http://messenger.test/#fictional');
      await page.locator('#thread').getByText('Работаю над задачей.').waitFor();
      const clientNotice = page.locator('#notice-cards').getByText('Клиент Kotel не запущен или не отвечает. Данные не обновляются.');
      const taskPanelTop = () => page.locator('#task-layout').evaluate(node => node.getBoundingClientRect().top);
      const connectedTop = await taskPanelTop();
      windowUnavailable = true;
      await clientNotice.waitFor();
      assert.equal(await taskPanelTop(), connectedTop, 'a disconnect does not move the task panel');
      assert.equal(await page.locator('.am-main > :is(.am-notice,.am-toasts)').count(), 0);
      windowUnavailable = false;
      await clientNotice.waitFor({state:'hidden'});
      launchState = {pending_launch:1, tasks_enabled:false};
      await page.locator('#notice-cards').getByText(/без разрешения --allow-tasks/).waitFor();
      launchState = {pending_launch:1, paused:true};
      const resume = page.locator('#notice-cards').getByRole('button', {name:'Продолжить', exact:true});
      await resume.click();
      await resume.waitFor({state:'hidden'});
      assert.equal(resumePosts, 1);
      const select = async name => {
        await page.locator('[aria-controls="project-select-menu"]').click();
        await page.locator('#project-select-menu').getByRole('option', {name, exact: true}).click();
      };

      // A slow switch immediately replaces the outgoing chat with the activity mark.
      const mic = page.locator('#compose .am-dictation-button');
      await page.evaluate(() => window.messengerDictationModels({supported:true, enabled:true, ready:true, models:[]}));
      assert.equal(await mic.isEnabled(), true);
      readingText='Развёрнутый ответ для проверки позиции. '.repeat(160);
      const firstThread=page.locator('#thread');
      await firstThread.getByText(readingText.trim(),{exact:true}).waitFor();
      const readingPosition=await firstThread.evaluate(async node=>{
        node.scrollTop=120;
        await new Promise(requestAnimationFrame);
        return node.scrollTop;
      });
      assert.equal(readingPosition,120);
      windowDelay = 700; feedDelay = 700;
      await page.evaluate(() => { window.welcomeSeen = 0; });
      await select('Site');
      await page.waitForFunction(() => document.querySelector('#thread').getAttribute('aria-busy') === 'true');
      await assertOpening(page.locator('.am-chat-body > .am-pane-loading'));
      assert.equal(await firstThread.getByText('Задача: Проверить сборку сцены').count(), 0);
      assert.equal(await mic.isVisible(), false, 'the outgoing composer is hidden while opening a chat');
      if (shots) await page.screenshot({path: path.join(shots, `switch-pending-${scheme}.png`)});
      await page.locator('#thread').getByText('Задача: Собрать страницу загрузки').waitFor();
      assert.equal(await page.evaluate(() => window.welcomeSeen), 0, 'welcome flashed during a slow switch');

      // The previously visited chat restores the reading position before its refresh arrives.
      windowDelay = 0;
      await select('Frame');
      await firstThread.getByText(readingText.trim(),{exact:true}).waitFor();
      assert.equal(await firstThread.evaluate(node=>node.scrollTop),readingPosition);
      assert.equal(await mic.isEnabled(), true, 'the microphone is enabled again in a writable chat');
      await page.waitForResponse(response=>new URL(response.url()).searchParams.get('id')==='frame-1');
      assert.equal(await firstThread.evaluate(node=>node.scrollTop),readingPosition);
      feedDelay = 0;
      assert.equal(await page.evaluate(() => window.welcomeSeen), 0, 'welcome flashed during a fast switch');
      if (shots) await page.screenshot({path: path.join(shots, `switch-task-${scheme}.png`)});

      // An empty project on a computer that has seen tasks says so.
      await select('Server');
      const empty = page.locator('#thread .am-pane-empty');
      await empty.getByText('Задач пока нет', {exact: true}).waitFor();
      assert.equal(await page.locator('#thread .am-welcome').count(), 0);
      if (shots) await page.screenshot({path: path.join(shots, `empty-project-${scheme}.png`)});

      // A computer that has never seen a task still gets the welcome.
      // Clear storage from an empty page, so the running window cannot
      // record the earlier tasks again.
      tasks.Frame = []; tasks.Site = [];
      // Leaving the page cancels the window's pending requests; WebKit
      // reports each as an access control failure. Only those, and only
      // while the check itself leaves and comes back, are expected.
      const before = errors.length;
      await page.goto('http://messenger.test/blank');
      await page.evaluate(() => localStorage.clear());
      await page.goto('http://messenger.test/#fictional');
      errors.splice(before, Infinity, ...errors.slice(before).filter(message => !/\/api\/[^ ]* due to access control checks\.$/.test(message)));
      await page.locator('#thread .am-welcome').getByRole('heading', {name: 'Добро пожаловать в Kotel', exact: true}).waitFor();
      if (shots && scheme === 'light') await page.screenshot({path: path.join(shots, `first-run-welcome-${scheme}.png`)});

      // A new desktop window guides setup, then opens the real task composer.
      firstRun = true;
      await page.goto('https://messenger.test/#fictional');
      const welcome = page.locator('#thread .am-welcome');
      await welcome.getByRole('heading', {name: 'Добро пожаловать в Kotel', exact: true}).waitFor();
      const setup = page.locator('#settings-dialog');
      const projectStep = welcome.locator('.am-step').filter({hasText: 'Укажите папку проекта на этом компьютере.'});
      await projectStep.getByRole('button', {name: 'Указать папку', exact: true}).click();
      await setup.locator('[data-screen=project]').waitFor();
      const projectFolder = setup.locator('#project-page-folder');
      await projectFolder.fill('/fictional/Frame');
      const saving = page.waitForResponse(response => response.url().endsWith('/api/project-folder'));
      await projectFolder.press('Enter');
      await saving;
      await setup.locator('#settings-close').click();
      await welcome.getByText('Frame', {exact: true}).waitFor();
      await welcome.getByRole('button', {name: 'Настроить подключение', exact: true}).click();
      await setup.locator('[data-screen=server]').waitFor();
      await setup.locator('#settings-close').click();
      await page.setViewportSize({width: 600, height: 720});
      await welcome.getByRole('button', {name: 'Настроить агентов', exact: true}).click();
      await setup.locator('[data-screen=agents]').waitFor();
      modelReady = true;
      await page.evaluate(() => window.messengerRefresh());
      assert.equal(await page.locator('#task-draft').isVisible(), false, 'the settings stay open while setup changes');
      await setup.locator('#settings-close').click();
      await page.locator('#task-draft').waitFor();
      await page.locator('#task-head h3').getByText('Новая задача', {exact: true}).waitFor();
      assert.equal(await welcome.count(), 0);
      const draftText = page.locator('#task-draft-text');
      const draftSend = page.locator('#task-draft-send');
      await draftText.fill('Первая задача');
      assert.equal(await draftSend.isEnabled(), true);
      let rejectDraft;
      draftStart = new Promise(resolve => { rejectDraft = resolve; });
      const draftField = page.locator('#task-draft .am-compose-field');
      const draftLayout = () => Promise.all([draftField, draftText, draftSend].map(node => node.boundingBox()));
      const beforeSend = await draftLayout();
      await draftSend.click();
      const sending = draftField.getByRole('status').filter({hasText: 'Отправляем задачу…'});
      await sending.waitFor();
      assert.deepEqual(await draftLayout(), beforeSend);
      assert.equal(await draftSend.isDisabled(), true);
      assert.equal(await draftText.inputValue(), 'Первая задача');
      await draftText.press('Enter');
      rejectDraft();
      await page.locator('#task-draft-status').getByText('Агент не авторизован', {exact: true}).waitFor();
      assert.equal(draftPosts, 1);
      assert.equal(await sending.count(), 0);
      assert.equal(await draftText.inputValue(), 'Первая задача');
      assert.equal(await draftSend.isEnabled(), true);
      draftMessage = 'Первая задача с длинным описанием, которое занимает несколько строк в сжатой вкладке.\nЕщё одна строка черновика.';
      await draftText.fill(draftMessage);
      draftStart = new Promise(resolve => { rejectDraft = resolve; });
      const beforeRetry = await draftLayout();
      assert.ok(beforeRetry[0].height > beforeSend[0].height, 'the narrow composer grows for a multiline draft');
      await draftSend.click();
      await sending.waitFor();
      const duringRetry = await draftLayout();
      assert.equal(duringRetry[0].height, beforeSend[0].height, 'the pending status uses a one-line composer');
      assert.equal(duringRetry[0].width, beforeRetry[0].width);
      assert.equal(await draftSend.isDisabled(), true);
      rejectDraft();
      await page.locator('#task-draft-status').getByText('Агент не авторизован', {exact: true}).waitFor();
      assert.equal(await draftText.inputValue(), draftMessage);
      assert.equal((await draftField.boundingBox()).height, beforeRetry[0].height);
      assert.equal(await draftSend.isEnabled(), true);
      draftStart = null;

      firstRun = false;
      desktopPreview = true;
      liveChunks = [];
      tasks.Frame = [
        {...task('live', 'Frame', 'Текущий чат', 'running'), chat_coordinator: true, keep_open: true},
        {...task('archive-1', 'Frame', 'Мой архивный чат', 'done'), archived: true, archive_version: 1, can_continue: true},
        {...task('archive-short', 'Frame', 'Короткий архивный чат', 'done'), archived:true},
        {...task('archive-2', 'Frame', 'Архивный чат с другого компьютера', 'done'), remote: {from: true, id: 'pc1', name: 'ПК-1'}},
      ];
      await page.setViewportSize({width: 1100, height: 410});
      if (scheme === 'dark') {
        await page.evaluate(() => localStorage.setItem('kotel-conversation-audio', JSON.stringify({
          questions: true, finished: false, coordinatorMessages: true, sender: 'all', when: 'background',
        })));
      }
      await page.reload();
      const current = page.locator('#thread').getByText('Ты координатор проекта. Задача: Текущий чат', {exact: true});
      await current.waitFor();
      const thread = page.locator('#thread');
      await thread.locator('.am-chat-date').waitFor();
      const toolbarTop = () => page.locator('.am-task-toolbar').evaluate(node => node.getBoundingClientRect().top);
      const beforeNotice = await toolbarTop();
      windowMalformed = true;
      const renderNotice = page.locator('#notice-cards').getByText('Окно не смогло показать данные:', {exact:true});
      await renderNotice.waitFor();
      assert.equal(await toolbarTop(), beforeNotice, 'render errors do not move the desktop tabs');
      assert.equal(await page.locator('.am-main > :is(.am-notice,.am-toasts)').count(), 0);
      windowMalformed = false;
      await renderNotice.waitFor({state:'hidden'});
      const assertAtEnd = async (conversation, message) => assert(await conversation.evaluate(node =>
        node.scrollHeight > node.clientHeight && Math.abs(node.scrollHeight - node.clientHeight - node.scrollTop) <= 1), message);
      await assertAtEnd(thread, 'an active chat opens at the end on its first render');
      const outgoing = current.locator('xpath=ancestor::article').first();
      const outgoingActions = outgoing.locator('.am-message-actions');
      const waiting = thread.locator('.am-turn-progress').getByText('Ожидаем ответ', {exact: true});
      const opacity = element => element.evaluate(node => getComputedStyle(node).opacity);
      assert.equal(await outgoing.locator('.am-message-delivery-footer').count(), 0);
      assert.equal(await outgoing.getByText('Принято на компьютере ПК-1').count(), 0);
      const chatWidths = () => thread.evaluate(node => {
        return [node, node.querySelector('.am-outgoing .am-message-content'),
          node.querySelector('.am-message:not(.am-outgoing) .am-message-content'),
          document.querySelector('#compose')].map(element => {
          const {left, width} = element.getBoundingClientRect();
          return {left, width};
        });
      });
      await page.mouse.move(1, 1);
      assert.equal(await opacity(outgoingActions), '0');
      assert.equal(await thread.locator('.am-outgoing .am-chat-status').count(), 0);
      assert.equal(await thread.getByText('Ответ записан. Исполнитель продолжит в той же сессии.', {exact: true}).count(), 0);
      const tooltip = page.locator('.am-button-tooltip:popover-open');
      const tooltipSurface = () => tooltip.evaluate(node => {
        const style=getComputedStyle(node);
        return [style.backgroundColor,style.borderRadius,style.boxShadow,style.fontSize,style.padding];
      });
      await page.locator('#stats-open').hover();
      await tooltip.getByText('Статистика',{exact:true}).waitFor();
      const statsTooltip = await tooltipSurface();
      if (shots) await page.screenshot({path:path.join(shots,`chat-tooltip-stats-${scheme}.png`)});
      await page.mouse.move(1,1);
      const taskMeta = page.locator('#machines .am-sidebar-task').filter({hasText:'Текущий чат'}).locator('.am-sidebar-task-meta');
      const metadataHint = await taskMeta.getAttribute('title');
      assert(metadataHint);
      await taskMeta.evaluate(node=>node.dispatchEvent(new PointerEvent('pointerover',{pointerType:'mouse',bubbles:true})));
      await tooltip.getByText(metadataHint,{exact:true}).waitFor();
      assert.deepEqual(await tooltipSurface(),statsTooltip);
      if (shots) await page.screenshot({path:path.join(shots,`chat-tooltip-task-${scheme}.png`)});
      assert.equal(await taskMeta.getAttribute('title'),'');
      await taskMeta.evaluate(node=>node.dispatchEvent(new PointerEvent('pointerout',{
        pointerType:'mouse',bubbles:true,relatedTarget:document.body,
      })));
      assert.equal(await tooltip.count(),0);
      assert.equal(await taskMeta.getAttribute('title'),metadataHint);
      const idleWidths = await chatWidths();
      await current.hover();
      assert.equal(await opacity(outgoingActions), '1');
      assert.deepEqual(await chatWidths(), idleWidths);
      await page.mouse.move(1, 1);
      assert.equal(await opacity(outgoingActions), '0');
      await thread.evaluate(node => { node.scrollTop = 0; });
      await page.waitForFunction(() => {
        const thread = document.querySelector('#thread');
        const date = thread.firstElementChild;
        const dateBox = date.getBoundingClientRect();
        const above = dateBox.top - thread.getBoundingClientRect().top;
        const below = date.nextElementSibling.getBoundingClientRect().top - dateBox.bottom;
        const tabBottom = document.querySelector('.am-task-toolbar').getBoundingClientRect().bottom;
        return thread.scrollHeight > thread.clientHeight && thread.scrollTop === 0 &&
          above >= 32 && Math.abs(dateBox.top - tabBottom - below) < 1;
      });
      await page.setViewportSize({width: 330, height: 700});
      const narrowWidths = await chatWidths();
      await current.hover();
      assert.equal(await opacity(outgoingActions), '1');
      assert.deepEqual(await chatWidths(), narrowWidths);
      await page.setViewportSize({width: 1100, height: 700});
      liveChunks.push({kind: 'thinking_start', at: chunkAt, run: 1});
      const thinking = thread.getByRole('status').filter({hasText: 'Размышляю'});
      await thinking.locator('.am-activity-sweep').waitFor();
      const thinkingMark=thinking.locator('.am-activity-mark');
      await thinkingMark.waitFor();
      assert.equal(await thinkingMark.evaluate(mark=>getComputedStyle(mark).animationName),'am-spin');
      await page.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await thinkingMark.isVisible(),true);
      assert.equal(await thinkingMark.evaluate(mark=>getComputedStyle(mark).animationName),'none');
      await page.emulateMedia({reducedMotion:'no-preference'});
      const coordinatorRow = page.locator('#machines .am-sidebar-task').filter({hasText: 'Текущий чат'});
      const coordinatorMark = coordinatorRow.getByRole('img', {name: 'Координатор'});
      const runningCoordinator = coordinatorRow.locator('.am-coordinator-running');
      await coordinatorMark.waitFor();
      const iconLayout = await coordinatorMark.evaluate(mark => {
        const box = node => node.getBoundingClientRect();
        const title = mark.previousElementSibling;
        const initial = box(mark);
        const {width, height} = box(mark.querySelector('svg'));
        const originalText = title.lastChild.data;
        title.lastChild.data = originalText.repeat(12);
        const longTitle = box(title), after = box(mark);
        const ellipsis = title.scrollWidth > title.clientWidth && getComputedStyle(title).textOverflow === 'ellipsis';
        title.lastChild.data = originalText;
        return {width, height, ellipsis,
          afterTitle: title.matches('.am-sidebar-task-title') && after.left > longTitle.right,
          atEdge: Math.abs(initial.right - box(mark.parentElement).right) < 0.5 && Math.abs(after.right - initial.right) < 0.5,
        };
      });
      assert.deepEqual(iconLayout, {width: 12, height: 12, ellipsis: true, afterTitle: true, atEdge: true});
      const markColor = () => coordinatorMark.evaluate(node => getComputedStyle(node).color);
      const activeMarkColor = scheme === 'dark' ? 'rgb(140, 205, 166)' : 'rgb(35, 116, 73)';
      const coordinatorTitleStyle = () => coordinatorRow.locator('.am-sidebar-task-title').evaluate(title => {
        const {color, animationName} = getComputedStyle(title);
        return {color, animationName, sweep: Boolean(title.querySelector('.am-activity-sweep'))};
      });
      const titleStyle = await coordinatorTitleStyle();
      assert.equal(titleStyle.animationName, 'none');
      assert.equal(titleStyle.sweep, false);
      const assertIdleCoordinator = async () => {
        await runningCoordinator.waitFor({state:'detached'});
        assert.equal(await coordinatorMark.evaluate(node => getComputedStyle(node).color ===
          getComputedStyle(node.closest('.am-sidebar-task').querySelector('.am-sidebar-task-title .am-muted')).color), true);
        assert.deepEqual(await coordinatorTitleStyle(), titleStyle);
      };
      assert.equal(await markColor(), activeMarkColor);
      const liveTask = tasks.Frame[0];
      for (const condition of [
        {pending_launch: true}, {quiet: {final_at: chunkAt}}, {state:'waiting_owner'},
      ]) {
        Object.assign(liveTask, condition);
        await page.evaluate(() => window.messengerRefresh());
        await assertIdleCoordinator();
        for (const key of Object.keys(condition)) delete liveTask[key];
        liveTask.state = 'running';
        await page.evaluate(() => window.messengerRefresh());
        await runningCoordinator.waitFor();
        assert.equal(await markColor(), activeMarkColor);
      }
      windowUnavailable = true;
      await page.evaluate(() => window.messengerRefresh());
      await assertIdleCoordinator();
      windowUnavailable = false;
      await page.evaluate(() => window.messengerRefresh());
      await runningCoordinator.waitFor();
      const chunk = text => ({kind: 'text_delta', at: chunkAt, run: 1, text});
      const ownerReply=thread.locator('.am-message-group').filter({hasText: 'Уточнение владельца.'});
      const replyActions=ownerReply.locator('.am-message-actions');
      const ownerText=ownerReply.getByText('Уточнение владельца.');
      await ownerText.hover();
      assert.equal(await opacity(replyActions),'1','the owner reply reveals its actions');
      await replyActions.getByRole('button',{name:'Скопировать сообщение'}).click();
      assert.equal(await page.evaluate(()=>window.copiedText),'Уточнение владельца.');
      // Exercise the pointer event path independently of the engine's :hover state.
      await page.mouse.move(1,1);
      const box=await ownerText.boundingBox();
      await ownerText.dispatchEvent('pointermove',{pointerType:'mouse',clientX:box.x+box.width/2,clientY:box.y+box.height/2,bubbles:true});
      assert.equal(await opacity(replyActions),'1','a pointer event reveals actions even without CSS hover');
      await page.evaluate(() => {
        const requestFrame = requestAnimationFrame.bind(window);
        window.requestAnimationFrame = callback => {
          if (callback.name !== 'advanceStreamTyping') return requestFrame(callback);
          // Keep the live tail unfinished even when the fixture polls slowly.
          const scheduledAt = performance.now();
          window.advanceTypingFrame = elapsed => callback(scheduledAt + elapsed);
          return requestFrame(() => {});
        };
      });
      const firstChunk = '👩🏽‍💻 Часть первая';
      const secondChunk = ' и вторая.';
      const liveParagraph = thread.locator('.am-rich[data-streaming] p');
      const liveTail = liveParagraph.locator('.am-live-text-pending');
      liveChunks.push(chunk(firstChunk));
      await thinking.waitFor({state: 'detached'});
      await thread.getByText(firstChunk, {exact: true}).waitFor();
      await thinking.waitFor({state: 'hidden'});
      assert.equal(await opacity(replyActions),'1','a refresh keeps the owner reply actions under a stationary pointer');
      assert.equal(await liveTail.evaluate(tail => tail.previousSibling.data), '👩🏽‍💻', 'the first grapheme appears intact immediately');
      assert.equal(await opacity(liveTail), '0');
      await page.evaluate(() => window.advanceTypingFrame(70));
      assert(await liveTail.evaluate(tail => tail.previousSibling.length > '👩🏽‍💻'.length && tail.textContent.length > 0),
        'an intermediate frame reveals more text with some letters still pending');
      const originalParagraph = await liveParagraph.elementHandle();
      liveChunks.push(chunk(secondChunk));
      await thread.getByText(firstChunk + secondChunk, {exact: true}).waitFor();
      assert.equal(await liveParagraph.evaluate((paragraph, original) => paragraph === original, originalParagraph), true);
      assert.equal(await liveTail.evaluate(tail => tail.parentNode.previousSibling.data + tail.previousSibling.data),
        firstChunk + ' и', 'a new delta completes the previous text before it starts typing');
      const liveHeight = await liveParagraph.evaluate(node => node.offsetHeight);
      await page.evaluate(() => window.advanceTypingFrame(250));
      assert.equal(await liveTail.count(), 0);
      assert.equal(await liveParagraph.innerText(), firstChunk + secondChunk);
      assert.equal(await liveParagraph.evaluate(node => node.offsetHeight), liveHeight, 'settling preserves the message height');
      assert.equal(await thread.evaluate(el => el.scrollTop), 0, 'feed refresh keeps the start of the chat visible');
      await page.setViewportSize({width: 1100, height: 1300});
      await page.waitForFunction(() => {
        const thread = document.getElementById('thread');
        return thread.scrollHeight === thread.clientHeight && thread.scrollTop === 0;
      });
      const beforeOverflow=await chatWidths();
      await page.emulateMedia({reducedMotion: 'reduce'});
      liveChunks.push(chunk(' Новая строка.'.repeat(900)));
      await thread.getByText(/Часть первая и вторая\. Новая строка/).waitFor();
      assert.equal(await liveTail.count(), 0, 'reduced motion displays newly streamed text immediately');
      assert(await thread.evaluate(el => el.scrollHeight > el.clientHeight), 'the short chat now overflows');
      assert.deepEqual(await chatWidths(),beforeOverflow,'the scrollbar does not shift or resize the conversation');
      await assertAtEnd(thread, 'new output follows the end when the previous transcript fit in the window');
      await thread.evaluate(node => { node.scrollTop = 100; });
      liveChunks.push(chunk(' Последняя строка.'));
      await thread.getByText(/Последняя строка\.$/).waitFor();
      assert.equal(await thread.evaluate(node => node.scrollTop), 100, 'new output keeps the reading position above the end');
      liveChunks.pop();
      liveChunks.pop();
      await thread.getByText(firstChunk + secondChunk, {exact: true}).waitFor();
      await page.emulateMedia({reducedMotion: 'no-preference'});
      await page.setViewportSize({width: 1100, height: 700});
      const workerMessage=thread.locator('.am-message-group').filter({hasText:'Работаю над задачей.'});
      const workerActions=workerMessage.locator('.am-message-actions');
      const actionPositions=await workerActions.locator('button').evaluateAll(buttons=>buttons.map(button=>[button.offsetLeft,button.offsetWidth]));
      assert.equal(actionPositions[1][0]-actionPositions[0][0],24,'message action buttons sit directly next to one another');
      assert(actionPositions.every(([,width])=>width===24));
      await workerMessage.getByText('Работаю над задачей.').hover();
      assert.equal(await opacity(workerActions),'1','the worker message reveals its actions');
      const playback = workerMessage.getByRole('button', {name: 'Озвучить', exact: true});
      await playback.click();
      const message = await page.evaluate(() => window.audioActions.find(action => action.action === 'speak').id);
      await page.evaluate(playing => window.kotelConversationAudio({playing}), message);
      await thread.getByRole('button', {name: 'Приостановить озвучку', exact: true}).click();
      await page.evaluate(playing => window.kotelConversationAudio({playing, paused: true}), message);
      await thread.getByRole('button', {name: 'Продолжить озвучку', exact: true}).click();
      assert.deepEqual(await page.evaluate(() => window.audioActions.slice(-2)), [{action: 'pause', id: message}, {action: 'resume', id: message}]);
      const bubbleText = 'Проверь отступы вокруг сообщения.';
      liveChunks.push({kind: 'command_start', title: 'Shell', text: 'npm test', at: chunkAt, run: 1},
        {kind: 'answer', author: 'owner', text: bubbleText, at: chunkAt},
        {kind: 'tool', title: 'kotel.wait', text: '', at: chunkAt, run: 1});
      const bubble = thread.getByText(bubbleText, {exact: true});
      await bubble.waitFor();
      const turnSpacing = () => bubble.evaluate(node => {
        const group = node.closest('.am-message-group');
        const bounds = group.querySelector('.am-outgoing').getBoundingClientRect();
        const previous = group.previousElementSibling.querySelector('.am-message-content > :last-child');
        const next = group.nextElementSibling.querySelector('.am-message-content > :first-child');
        return [bounds.top - previous.getBoundingClientRect().bottom, next.getBoundingClientRect().top - bounds.bottom];
      });
      await page.mouse.move(1, 1);
      assert.deepEqual(await turnSpacing(), [48, 48], 'a live tool row and a command leave the same gap around the reply');
      await bubble.hover();
      assert.deepEqual(await turnSpacing(), [48, 48], 'showing message actions does not move either turn');
      const actionInsets = await bubble.evaluate(node => {
        const group = node.closest('.am-message-group').previousElementSibling;
        const action = group.querySelector('.am-message-actions > button').getBoundingClientRect();
        return [action.top - group.getBoundingClientRect().bottom, node.closest('.am-outgoing').getBoundingClientRect().top - action.bottom];
      });
      assert.deepEqual(actionInsets, [8, 16], 'worker actions have space above and below the controls');
      if (shots) {
        await bubble.evaluate(node => node.scrollIntoView({block: 'center', behavior: 'instant'}));
        await page.mouse.move(1, 1);
        await thread.screenshot({path: path.join(shots, `chat-turn-spacing-${scheme}.png`)});
      }
      const plainReply = 'Подготовил ответ.';
      liveChunks.splice(-2, 2,
        {kind: 'note', state: 'sent', author: 'owner', text: bubbleText, at: chunkAt},
        {kind: 'text', text: plainReply, at: chunkAt, run: 1});
      await thread.getByText(plainReply, {exact: true}).waitFor();
      assert.deepEqual(await turnSpacing(), [48, 48], 'a saved outgoing note has the same spacing before a text reply');
      liveChunks.splice(-3);
      const noteDelivery = [
        ['pending', null],
        ['sent', null],
        ['delivered', null],
        ['steer_deferred', 'В очереди'],
        ['undelivered', 'Не передано исполнителю'],
        ['delete_unknown', 'Отзыв не подтверждён'],
        ['delete_refused', 'Сообщение уже нельзя вернуть'],
      ];
      const assertCaptionAtBubbleEdge = async caption => {
        const offset = await caption.evaluate(node => {
          const bubble = node.closest('.am-message-group').querySelector('.am-outgoing');
          return bubble.getBoundingClientRect().right - node.getBoundingClientRect().right;
        });
        assert(Math.abs(offset) < 1, 'the status ends at the right edge of the outgoing bubble: '+offset);
      };
      for (const [state] of noteDelivery) {
        liveChunks.push({kind: 'note', state, author: 'owner', text: 'Сообщение ' + state, at: chunkAt});
      }
      for (const [state, caption] of noteDelivery) {
        const note = thread.locator('.am-message-group').filter({hasText: 'Сообщение ' + state});
        await note.waitFor();
        const footer = note.locator('.am-message-delivery-footer');
        if (caption) {
          const label = footer.getByText(caption, {exact: true});
          await label.waitFor();
          await assertCaptionAtBubbleEdge(label);
          assert.equal(await footer.getByRole('button', {name:'Скопировать сообщение', exact:true}).count(), 1);
          assert.equal(await note.locator('time').count(), 0);
        } else assert.equal(await footer.count(), 0, 'no queue caption for an old or delivered note');
      }
      const steered = {kind:'note', state:'pending', author:'owner', text:'Тест.',
        at:chunkAt, note_id:'steered-note', deletable_note:'steered-note', steerable_note:true};
      liveChunks.push(steered);
      const steerMessage = thread.locator('.am-message-group').filter({hasText:steered.text});
      const sendNow = steerMessage.getByRole('button', {name:'Отправить сейчас', exact:true});
      await sendNow.waitFor();
      await page.mouse.move(0, 0);
      const queuedActions = steerMessage.locator('.am-message-delivery-footer');
      const hoverActions = queuedActions.locator('.am-message-actions');
      const copyQueued = queuedActions.getByRole('button', {name:'Скопировать сообщение', exact:true});
      const recallQueued = steerMessage.getByRole('button', {name:'Вернуть в поле ввода', exact:true});
      assert.equal(await opacity(sendNow), '1', 'Send now stays visible');
      assert.equal(await opacity(hoverActions), '0', 'queued copy and recall start hidden');
      assert.equal(await hoverActions.evaluate(node => getComputedStyle(node).pointerEvents), 'none');
      assert.equal(await steerMessage.locator('.am-message-delivery').count(), 0, 'the send action replaces the queue caption');
      assert.equal(await queuedActions.locator('time').count(), 0);
      assert.equal(await queuedActions.getByRole('button', {name:'Озвучить', exact:true}).count(), 0);
      await steerMessage.evaluate(message => {
        const bubble = message.querySelector('.am-outgoing').getBoundingClientRect();
        const footer = message.querySelector('.am-message-queue-actions').getBoundingClientRect();
        if (!(bubble.width < footer.width && Math.abs(bubble.right - footer.right) < 1)) {
          throw new Error('The short bubble keeps its own width and shares the footer’s right edge.');
        }
      });
      await sendNow.evaluate(async button => {
        getComputedStyle(button).paddingTop;
        await Promise.allSettled(button.getAnimations().map(animation => animation.finished));
      });
      const controlCenters = await queuedActions.locator('button').evaluateAll(buttons =>
        buttons.map(button => {
          const {top, height} = button.getBoundingClientRect();
          return top + height / 2;
        }));
      assert.equal(controlCenters.length, 3);
      assert(Math.max(...controlCenters) - Math.min(...controlCenters) < 1, 'the queue controls share a center line');
      const spacing = await queuedActions.evaluate(row => {
        const icon = row.querySelector('.am-close-x svg');
        const {x, width} = icon.querySelector('path').getBBox();
        const iconBox = icon.getBoundingClientRect();
        const label = row.querySelector('.am-message-steer');
        const text = document.createRange();
        text.selectNodeContents(label);
        const {left, right} = text.getBoundingClientRect();
        return {
          gap: left - (iconBox.left + (x + width) * iconBox.width / 24),
          inset: label.getBoundingClientRect().right - right,
          paddingTop: getComputedStyle(label).paddingTop,
          paddingBottom: getComputedStyle(label).paddingBottom,
          iconCenter: iconBox.top + iconBox.height / 2,
          rowCenter: row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2,
        };
      });
      assert(spacing.gap >= 10 && spacing.gap <= 15, JSON.stringify(spacing));
      assert(Math.abs(spacing.inset) < 1, JSON.stringify(spacing));
      assert.equal(spacing.paddingTop, spacing.paddingBottom);
      assert(Math.abs(spacing.iconCenter - spacing.rowCenter) < 1, JSON.stringify(spacing));
      const sendStyle = () => sendNow.evaluate(button => {
        const {backgroundColor, color} = getComputedStyle(button);
        return {backgroundColor, color};
      });
      const idle = await sendStyle();
      assert.equal(idle.backgroundColor, 'rgba(0, 0, 0, 0)');
      const idlePosition = await sendNow.boundingBox();
      if (shots) await steerMessage.screenshot({path:path.join(shots, `queue-idle-${engine}-${scheme}.png`)});
      await steerMessage.locator('.am-outgoing').hover();
      assert.equal(await opacity(hoverActions), '1', 'hovering the message reveals copy and recall');
      assert.equal(await recallQueued.isVisible(), true);
      assert.deepEqual(await sendNow.boundingBox(), idlePosition, 'revealing the other actions leaves Send now in place');
      assert.deepEqual(await sendStyle(), idle);
      await sendNow.hover();
      await sendNow.evaluate(async button => {
        await Promise.allSettled(button.getAnimations().map(animation => animation.finished));
      });
      const hover = await sendStyle();
      assert.equal(hover.backgroundColor, idle.backgroundColor);
      assert.notEqual(hover.color, idle.color);
      if (scheme === 'dark') assert.equal(hover.color, 'rgb(255, 255, 255)');
      if (shots) {
        await steerMessage.screenshot({path:path.join(shots, `queue-hover-${engine}-${scheme}.png`)});
        await page.screenshot({path:path.join(shots, `queue-window-${engine}-${scheme}.png`)});
      }
      await copyQueued.click();
      assert.equal(await page.evaluate(() => window.copiedText), steered.text);
      await page.mouse.move(0, 0);
      await page.keyboard.press('Tab');
      await sendNow.focus();
      assert.equal(await sendNow.evaluate(button => button.matches(':focus-visible')), true);
      assert.equal(await opacity(hoverActions), '1', 'keyboard focus reveals queued copy and recall');
      const bubbleWidth = (await steerMessage.locator('.am-outgoing').boundingBox()).width;
      const checkCaption = async text => {
        const caption = steerMessage.getByText(text, {exact:true});
        await caption.waitFor();
        const edges = await caption.evaluate(label => {
          const bubble = label.closest('.am-message-group').querySelector('.am-outgoing').getBoundingClientRect();
          return {width:bubble.width, offset:bubble.right-label.getBoundingClientRect().right};
        });
        assert.equal(edges.width, bubbleWidth, 'the status leaves the short bubble at its content width');
        assert(Math.abs(edges.offset) < 1, 'the status ends at the right edge of the outgoing bubble');
      };
      await sendNow.click();
      await checkCaption('Отправляем…');
      assert.equal(await copyQueued.count(), 1);
      assert.equal(await steerMessage.locator('time').count(), 0);
      assert.equal(await sendNow.count(), 0, 'a sending note cannot be sent again');
      steered.state = 'steer_inflight';
      await page.setViewportSize({width: 330, height: 700});
      await checkCaption('Отправляем…');
      steered.state = 'steer_unknown';
      await checkCaption('Доставка не подтверждена');
      assert.equal(await sendNow.count(), 0, 'an uncertain note cannot be sent again');
      await page.setViewportSize({width: 1100, height: 700});
      assert.equal(steerPosts, 1);
      steered.state = 'steered';
      await steerMessage.locator('.am-message-delivery-footer').waitFor({state:'detached'});
      assert.equal(await steerMessage.locator('time').count(), 1);
      assert.equal(await steerMessage.getByRole('button', {name:'Скопировать сообщение'}).count(), 1);
      assert.equal(await sendNow.count(), 0);
      assert.equal(await recallQueued.count(), 0);
      tasks.Frame[0].remote = {id:'legacy-peer', name:'ПК-2', worker:'running'};
      const unconfirmed = {kind:'note', state:'sent', author:'owner', text:'Вопрос на старую сборку', at:chunkAt};
      liveChunks.push(unconfirmed);
      const waitingMessage = thread.locator('.am-message-group').filter({hasText:unconfirmed.text});
      await waitingMessage.waitFor();
      assert.equal(await waitingMessage.locator('.am-message-delivery-footer').count(), 0, 'an old remote note has no unconfirmed action');
      liveChunks.pop();
      delete tasks.Frame[0].remote;
      const queuedText = 'Сообщение для возврата';
      const queued = {kind: 'note', state: 'sent', author: 'owner', text: queuedText, at: chunkAt, note_id: 'queued-note'};
      liveChunks.push(queued);
      const queuedMessage = thread.locator('.am-message-group').filter({hasText: queuedText});
      const recallLabel = 'Вернуть в поле ввода';
      const deleteButton = queuedMessage.getByRole('button', {name: recallLabel, exact: true});
      await queuedMessage.waitFor();
      assert.equal(await deleteButton.count(), 0, 'no delete action before the remote queue acknowledges a note');
      assert.equal(await queuedMessage.getByRole('button', {name:'Отправить сейчас', exact:true}).filter({visible:true}).and(queuedMessage.locator('button:enabled')).count(), 0);
      queued.state = 'queued_remote';
      queued.deletable_note = 'queued-note';
      await deleteButton.waitFor();
      await queuedMessage.getByText('В очереди', {exact: true}).waitFor();
      await assertCaptionAtBubbleEdge(queuedMessage.locator('.am-message-delivery'));
      assert.equal(await queuedMessage.getByRole('button', {name:'Скопировать сообщение', exact:true}).count(), 1);
      assert.equal(await queuedMessage.locator('time').count(), 0);
      const taking = {kind: 'note', state: 'pending', author: 'owner', at: chunkAt,
        text: 'Локальное сообщение в очереди', note_id: 'taking-note', deletable_note: 'taking-note'};
      liveChunks.push(taking);
      const takingMessage = thread.locator('.am-message-group').filter({hasText: taking.text});
      const takingButton = takingMessage.getByRole('button', {name: recallLabel, exact: true});
      await takingMessage.getByText('В очереди', {exact: true}).waitFor();
      await assertCaptionAtBubbleEdge(takingMessage.locator('.am-message-delivery'));
      const placement = await takingButton.evaluate(button => {
        const caption = button.nextElementSibling.getBoundingClientRect();
        const icon = button.querySelector('svg').getBoundingClientRect();
        const footer = button.closest('.am-message-delivery-footer');
        const bubble = footer.previousElementSibling.getBoundingClientRect();
        return {
          gap: caption.left - button.getBoundingClientRect().right,
          footerGap: footer.getBoundingClientRect().top - bubble.bottom,
          buttonGap: button.getBoundingClientRect().top - bubble.bottom,
          centerOffset: (icon.top + icon.bottom - caption.top - caption.bottom) / 2,
          glyph: button.querySelector('path').getAttribute('d'),
          outsideHoverActions: !button.closest('.am-message-actions'),
        };
      });
      assert(placement.outsideHoverActions, 'the close button is part of the status');
      assert(Math.abs(placement.centerOffset) <= 1.5 && placement.gap >= 0 && placement.gap <= 8, 'the close icon sits to the left and is centered vertically: '+JSON.stringify(placement));
      assert(placement.footerGap === 4 && placement.buttonGap >= 0, 'the queued footer stays close to the bubble without overlapping it: '+JSON.stringify(placement));
      assert.equal(placement.glyph, 'M6 6l12 12M18 6L6 18', 'recall uses the close icon');
      taking.state = 'delivered';
      delete taking.deletable_note;
      await takingMessage.locator('.am-message-delivery-footer').waitFor({state: 'detached'});
      assert.equal(await takingMessage.getByRole('button', {name: 'Скопировать сообщение', exact: true}).count(), 1);
      const buttonBackground = () => deleteButton.evaluate(button => getComputedStyle(button).backgroundColor);
      const clearBackground = await buttonBackground();
      assert.equal(clearBackground, 'rgba(0, 0, 0, 0)', 'the close button starts without a fill');
      const checkBackground = (hovered) => page.waitForFunction(({clearBackground, hovered}) => {
        const button = document.querySelector('[data-recall-note="queued-note"]');
        return button && (getComputedStyle(button).backgroundColor !== clearBackground) === hovered;
      }, {clearBackground, hovered});
      await deleteButton.hover();
      await checkBackground(true);
      await page.mouse.move(0, 0);
      await checkBackground(false);
      const accepted = {kind: 'note', state: 'queued_remote', author: 'owner', at: chunkAt,
        text: 'Сообщение передано после ожидания', note_id: 'accepted-note', deletable_note: 'accepted-note'};
      liveChunks.push(accepted);
      const acceptedMessage = thread.locator('.am-message-group').filter({hasText: accepted.text});
      await acceptedMessage.getByRole('button', {name: recallLabel, exact: true}).waitFor();
      await acceptedMessage.getByText('В очереди', {exact: true}).waitFor();
      accepted.state = 'delivered';
      delete accepted.deletable_note;
      await acceptedMessage.locator('.am-message-delivery-footer').waitFor({state: 'detached'});
      const composer = page.locator('#answer-text');
      await composer.fill('Текущий черновик');
      await deleteButton.click();
      await queuedMessage.waitFor({state: 'detached'});
      assert.equal(await page.getByRole('alertdialog').count(), 0, 'recall does not ask for confirmation');
      assert.equal(await composer.inputValue(), 'Текущий черновик\n\nСообщение для возврата');
      assert.equal(await page.locator('#answer-send').isDisabled(),true,'confirmation prevents a duplicate send');
      liveChunks = liveChunks.filter(item => item !== queued);
      await page.waitForFunction(() => !document.querySelector('#answer-send').disabled);
      assert.equal(await composer.inputValue(), 'Текущий черновик\n\nСообщение для возврата');
      assert.equal(deletePosts, 1);
      await composer.fill('');
      const local = {kind: 'note', state: 'pending', author: 'owner', at: chunkAt,
        text: 'Вернуть файл\n\nВложения\nnotes.txt', note_id: 'local-note', deletable_note: 'local-note',
        note_files: [{path: 'notes.txt', data: 'aGk='}]};
      liveChunks.push(local);
      const localMessage = thread.locator('.am-message-group').filter({hasText: 'Вернуть файл'});
      await localMessage.getByRole('button', {name: recallLabel, exact: true}).click();
      await localMessage.waitFor({state: 'detached'});
      assert.equal(await composer.inputValue(), 'Вернуть файл');
      await page.getByRole('button', {name: 'Убрать вложение notes.txt'}).click();
      await composer.fill('');
      const taken = {kind: 'note', state: 'queued_remote', author: 'owner', at: chunkAt,
        text: 'Уже забрано исполнителем', note_id: 'taken-note', deletable_note: 'taken-note'};
      liveChunks.push(taken);
      const takenMessage = thread.locator('.am-message-group').filter({hasText: taken.text});
      const takenButton = takenMessage.getByRole('button', {name: recallLabel, exact: true});
      await takenButton.click();
      await takenButton.waitFor({state: 'hidden'});
      assert.equal(await composer.inputValue(),taken.text);
      taken.state = 'delete_refused';
      await takenMessage.getByText('Сообщение уже нельзя вернуть').waitFor();
      await page.waitForFunction(() => document.querySelector('#answer-text').value === '');
      assert.equal(await thread.getByRole('button', {name: recallLabel, exact: true}).count(), 0);
      await page.locator('#machines .am-sidebar-task').filter({hasText: 'Текущий чат'}).click({button: 'right'});
      await page.getByRole('menuitem', {name: 'Открыть во вкладке', exact: true}).click();
      await page.locator('#list-toggle').click();
      const archive = page.locator('#task-list');
      let releaseFrame,releaseArchive;
      archiveFrame = new Promise(resolve => { releaseFrame = resolve; });
      archivedFeed = new Promise(resolve => { releaseArchive = resolve; });
      const requested = page.waitForRequest(request => /\/api\/task\?id=archive-1(?:&|$)/.test(request.url()));
      await archive.getByRole('button', {name: /Мой архивный чат/}).click();
      const archivePane = page.locator('[data-task-pane="archive-1"]');
      const own = archivePane.frameLocator('iframe');
      assert.equal(await page.getByRole('tab', {name:'Мой архивный чат', exact:true}).getAttribute('aria-selected'), 'true');
      assert.equal(await page.locator('[data-task-pane="live"]').isVisible(), false);
      const archiveOpening = archivePane.locator('.am-pane-frame-loading');
      await assertOpening(archiveOpening);
      const openingBox = await archiveOpening.boundingBox();
      releaseFrame();
      await requested;
      await archivePane.locator('iframe[data-ready]').waitFor({state:'attached'});
      assert.deepEqual(await archiveOpening.boundingBox(),openingBox,'the same centered cover stays through both loading phases');
      assert.equal(await archivePane.locator('iframe').evaluate(node=>getComputedStyle(node).visibility),'hidden');
      if (shots) await page.screenshot({path: path.join(shots, `archive-pending-${scheme}.png`)});
      mismatchedArchive=true;
      releaseArchive();
      await own.getByText('Не удалось загрузить чат.', {exact:true}).waitFor();
      assert.equal(await page.getByRole('tab', {name:'Мой архивный чат', exact:true}).getAttribute('aria-selected'), 'true');
      await own.getByRole('button',{name:'Повторить',exact:true}).click();
      await own.getByText('Задача: Мой архивный чат', {exact: true}).waitFor();
      await archiveOpening.waitFor({state:'hidden'});
      await assertAtEnd(own.locator('#thread'), 'the archive pane opens at the end');
      const archiveThread = own.locator('#thread');
      const historyLoader = own.getByRole('status', {name:'Загружаем предыдущие сообщения…'});
      assert.equal(await archiveThread.getByRole('button', {name:'Загрузить предыдущие сообщения'}).count(), 0);
      await archiveThread.evaluate(node => { node.scrollTop = 160; });
      assert.equal(await archiveThread.evaluate(node => node.scrollTop), 160);
      assert.equal(await historyLoader.count(), 0);
      assert.equal(await archiveReads,0,'position alone does not start history loading');
      const olderRequested=page.waitForRequest(request=>/id=archive-1&history=1.*&before=older/.test(request.url()));
      await archiveThread.evaluate(node => {
        // One input moves into range without actually reaching the edge.
        node.dispatchEvent(new WheelEvent('wheel',{deltaY:-64}));
        node.scrollTop=96;
        node.dispatchEvent(new Event('scroll'));
      });
      await olderRequested;
      assert.equal(await historyLoader.isVisible(),false,'no mark over messages while approaching the edge');
      const anchor=archiveThread.getByText('Задача: Мой архивный чат',{exact:true});
      const topWithLoader=await archiveThread.evaluate(node=>{
        const first=node.firstElementChild;
        const top=first.offsetTop;
        node.scrollTop=0;
        node.dispatchEvent(new Event('scroll'));
        return [top,first.offsetTop];
      });
      assert.equal(topWithLoader[0],topWithLoader[1],'the mark does not move the transcript');
      await historyLoader.waitFor();
      const historyMark = historyLoader.locator('.am-activity-mark');
      assert.match(await historyMark.evaluate(node=>getComputedStyle(node).maskImage),/activity-mark\.png/);
      assert.equal(await historyMark.evaluate(node=>getComputedStyle(node).animationName),'am-spin');
      if (shots) await own.locator('.am-chat-body').screenshot({path:path.join(shots,`chat-history-loading-${scheme}.png`)});
      await archiveThread.evaluate(node=>{node.scrollTop=76;});
      await historyLoader.waitFor({state:'hidden'});
      const anchorY=(await anchor.boundingBox()).y;
      releaseOlder();
      await archiveThread.getByText('Начало архивной переписки.', {exact:true}).waitFor();
      await historyLoader.waitFor({state:'detached'});
      assert.ok(Math.abs((await anchor.boundingBox()).y-anchorY)<=2,'prepending preserves the new reading position');
      const inPane=own.locator('.am-message-group').filter({hasText:'Уточнение владельца.'});
      await inPane.getByText('Уточнение владельца.').hover();
      assert.equal(await opacity(inPane.locator('.am-message-actions')),'1','hover also works in a separate chat pane');
      await archiveThread.evaluate(node => { node.scrollTop = 0; });
      await archive.getByRole('button', {name: /Архивный чат с другого компьютера/}).click();
      await page.locator('[data-task-pane="archive-2"]').frameLocator('iframe')
        .getByText('Задача: Архивный чат с другого компьютера', {exact:true}).waitFor();
      await archive.getByRole('button', {name: /Мой архивный чат/}).click();
      await own.getByText('Задача: Мой архивный чат', {exact:true}).waitFor();
      await assertAtEnd(archiveThread, 'returning to an archive starts at the latest message');
      assert.equal(await archiveThread.getByText('Начало архивной переписки.', {exact:true}).count(), 1);
      assert.equal(archiveReads, 1, 'reopening keeps the page already read');
      const restore = own.getByRole('button', {name: 'Восстановить из архива', exact: true});
      assert.equal(await restore.count(), 0);
      assert.equal(await own.locator('#answer-text').isEnabled(), true);
      assert.equal(await own.locator('#answer-model').isEnabled(), true);
      await own.locator('html').evaluate(() => window.messengerDictationModels({enabled: true, ready: true, supported: true, selected: null, models: []}));
      await own.getByRole('button', {name: 'Диктовать', exact: true}).click();
      await page.evaluate(() => {
        const {id} = window.dictationActions.at(-1);
        window.messengerDictationEvent({id, event: 'recording'});
        window.messengerDictationEvent({id, event: 'text', text: 'Продолжи, пожалуйста.'});
      });
      assert.equal(await own.locator('#answer-text').inputValue(), 'Продолжи, пожалуйста.');
      assert.equal(await own.locator('#answer-send').isEnabled(), true);
      await own.locator('#answer-send').click();
      await own.getByText('Продолжи, пожалуйста.', {exact: true}).waitFor();
      assert.equal(archivePosts, 0);
      await page.locator('#machines .am-sidebar-task').filter({hasText: 'Мой архивный чат'}).waitFor();
      await archive.getByRole('button', {name: /Архивный чат с другого компьютера/}).click();
      const incoming = page.locator('[data-task-pane="archive-2"]').frameLocator('iframe');
      await incoming.getByText('Задача: Архивный чат с другого компьютера', {exact: true}).waitFor();
      const reply = incoming.locator('#answer-text');
      assert.equal(await reply.isVisible(), true);
      assert.equal(await reply.isDisabled(), true);
      assert.match(await reply.getAttribute('placeholder'), /ПК-1/);
      await page.setViewportSize({width:1100,height:760});
      await archive.getByRole('button',{name:/Короткий архивный чат/}).click();
      const short=page.locator('[data-task-pane="archive-short"]').frameLocator('iframe');
      await short.getByText('Последнее сообщение короткого архива.').waitFor();
      const shortThread=short.locator('#thread');
      const shortLoader=short.locator('.am-chat-body > .am-history-loader-top');
      const shortAnchor=short.getByText('Последнее сообщение короткого архива.',{exact:true});
      const shortY=(await shortAnchor.boundingBox()).y;
      assert.equal(await shortThread.evaluate(node=>node.scrollHeight-node.clientHeight),0);
      await shortThread.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.deepEqual(shortArchiveReads,[null],'opening a short archive reads exactly one page');
      assert.equal(await shortLoader.count(),0);
      const shortOlder=new Promise(resolve=>{shortOlderRequested=resolve;});
      await shortThread.dispatchEvent('wheel',{deltaY:-64});
      await shortLoader.waitFor();
      await shortOlder;
      assert.deepEqual(shortArchiveReads,[null,'short-older']);
      assert(await shortLoader.evaluate(node=>node.getBoundingClientRect().top>=node.parentElement.getBoundingClientRect().top));
      assert.equal((await shortAnchor.boundingBox()).y,shortY,'the short page stays in place while loading');
      if(shots&&scheme==='dark')await short.locator('.am-chat-body').screenshot({path:path.join(shots,'archive-short-loading.png')});
      releaseOlder();
      await short.getByText(/^Начало короткого архива\./).waitFor();
      await shortLoader.waitFor({state:'detached'});
      assert.ok(Math.abs((await shortAnchor.boundingBox()).y-shortY)<=2,'prepending preserves the short page position');
      await shortThread.evaluate(node=>{node.scrollTop=0;});
      await shortThread.evaluate(node=>new Promise(resolve=>requestAnimationFrame(()=>{
        if(node.style.getPropertyValue('--am-history-anchor-room'))node.dispatchEvent(new Event('scroll'));
        resolve();
      })));
      assert.equal(await shortThread.evaluate(node=>node.style.getPropertyValue('--am-history-anchor-room')),'');

      sharedArchive={...task('shared-archive','Frame','Общий архив из сети','done'),chat:true,archived:true};
      await page.evaluate(()=>window.messengerRefresh());
      const sharedRow=archive.getByRole('button',{name:/Общий архив из сети/});
      await sharedRow.click();
      await page.locator('#thread').getByText('Ответ с другого компьютера.',{exact:true}).waitFor();
      assert.equal(await archive.locator('.am-archive-task[aria-pressed=true]').count(),1);
      assert.equal(await sharedRow.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('[data-task-pane="archive-short"]').isVisible(),false);
      await archive.getByRole('button',{name:/Короткий архивный чат/}).click();
      await short.getByText('Последнее сообщение короткого архива.').waitFor();
      assert.equal(await sharedRow.getAttribute('aria-pressed'),'false');

      await page.locator('#settings-open').click();
      await page.locator('#settings-menu-open').click();
      const settings = page.locator('#settings-dialog');
      if(shots&&scheme==='dark')await settings.locator('#settings-page .am-settings').screenshot({path:path.join(shots,'settings-general.png')});
      await settings.getByRole('button',{name:'Агенты',exact:true}).click();
      const codexRow=settings.locator('article[data-provider=codex]');
      const cliRemove=codexRow.getByRole('button',{name:'Удалить',exact:true});
      assert.equal(await cliRemove.locator('svg').count(),1);
      await cliRemove.click();
      await page.locator('#confirm-title').getByText('Удалить Codex CLI?',{exact:true}).waitFor();
      await page.locator('#confirm-cancel').click();
      const codexGear=codexRow.getByRole('button',{name:'Настройки',exact:true});
      await codexGear.click();
      const agentSettings=page.locator('#agent-setup');
      await agentSettings.waitFor();
      assert.equal(await agentSettings.getByRole('button',{name:/^(Войти|Выйти|Установить|Удалить)$/}).count(),0);
      if(shots&&scheme==='dark')await agentSettings.screenshot({path:path.join(shots,'settings-agent-dialog.png')});
      await agentSettings.locator('#agent-setup-close').click();
      if(shots&&scheme==='dark')await settings.locator('[data-agent-group=local]').screenshot({path:path.join(shots,'settings-agent-actions.png')});
      const noticeDismissal = settings.locator('[aria-controls="notice-dismissal-menu"]');
      assert.equal(await noticeDismissal.isVisible(), false, 'popup dismissal belongs under Notifications');
      await settings.getByRole('button', {name: 'Озвучка', exact: true}).click();
      await page.evaluate(() => window.kotelConversationAudio({voices: [
        {id: 'installed', name: 'Denis', language: 'ru', installed: true},
        {id: 'downloadable', name: 'Dmitri', language: 'ru', size: 21129441},
      ]}));
      const speech = settings.locator('#speech-page');
      const voiceRow=speech.locator('.am-speech-voice-row');
      const voiceSelect=voiceRow.locator('.am-select-trigger');
      const sample=voiceRow.locator('#speech-sample');
      if(shots&&scheme==='dark')await speech.locator('.am-card').first().screenshot({path:path.join(shots,'settings-voice.png')});
      assert.equal(await sample.getAttribute('aria-label'),'Прослушать пример');
      assert.equal(await sample.locator('path').getAttribute('d'),await own.locator('[data-read-message] svg path').first().getAttribute('d'));
      await sample.click();
      assert.equal(await page.evaluate(()=>window.audioActions.at(-1).id),'sample');
      await page.evaluate(()=>window.kotelConversationAudio({playing:'sample',voices:[
        {id:'installed',name:'Denis',language:'ru',installed:true},
        {id:'downloadable',name:'Dmitri',language:'ru',size:21129441},
      ]}));
      assert.equal(await sample.getAttribute('aria-label'),'Остановить озвучку');
      await sample.click();
      assert.deepEqual(await page.evaluate(()=>window.audioActions.at(-1)),{action:'stop'});
      await page.evaluate(()=>window.kotelConversationAudio({voices:[
        {id:'installed',name:'Denis',language:'ru',installed:true},
        {id:'downloadable',name:'Dmitri',language:'ru',size:21129441},
      ]}));
      const voices = speech.getByRole('region', {name: 'Голоса для скачивания'});
      assert.equal(await voices.locator('.am-settings-card-title').evaluate(node => getComputedStyle(node).borderBottomWidth), '1px');
      assert.deepEqual(await voices.locator('#speech-models > .am-setting-row').evaluateAll(nodes =>
        nodes.map(node => getComputedStyle(node).borderTopWidth)), ['0px', '1px']);
      if(shots&&scheme==='dark')await voices.screenshot({path:path.join(shots,'settings-voice-roster.png')});
      const buttons = voices.locator('#speech-models button');
      assert.deepEqual(await buttons.allTextContents(), ['Удалить', 'Скачать']);
      const layout = button => button.evaluate(node => {
        const bounds = node.getBoundingClientRect(), row = node.parentElement.getBoundingClientRect();
        const css = getComputedStyle(node);
        const rowRight = row.right - parseFloat(getComputedStyle(node.parentElement).paddingRight);
        const text = document.createRange();
        text.selectNodeContents(node);
        const padded = text.getBoundingClientRect().width + parseFloat(css.paddingLeft) + parseFloat(css.paddingRight)
          + parseFloat(css.borderLeftWidth) + parseFloat(css.borderRightWidth);
        return {right: bounds.right, rowRight, width: bounds.width, padded};
      });
      for (const width of [1100, 600]) {
        await page.setViewportSize({width, height: 700});
        const [voiceBounds,sampleBounds]=await Promise.all([voiceSelect.boundingBox(),sample.boundingBox()]);
        assert(Math.abs(voiceBounds.x-sampleBounds.x-sampleBounds.width-8)<1);
        assert(Math.abs(voiceBounds.y+voiceBounds.height/2-sampleBounds.y-sampleBounds.height/2)<1);
        for (const button of await buttons.all()) {
          const {right, rowRight, width, padded} = await layout(button);
          assert(Math.abs(right - rowRight) < 1 && Math.abs(width - padded) < 1, 'voice action fits its label and aligns right');
        }
        if (shots) await speech.screenshot({path: path.join(shots, `speech-${scheme}-${width}.png`)});
      }
      await buttons.last().click();
      assert.deepEqual(await page.evaluate(() => window.audioActions.at(-1)), {action: 'download', id: 'downloadable'});
      const progress = transferred => page.evaluate(transferred => window.kotelConversationAudio({voices: [
        {id: 'installed', name: 'Denis', language: 'ru', installed: true},
        {id: 'downloadable', name: 'Dmitri', language: 'ru', size: 21129441, downloading: transferred >= 0, transferred},
      ]}), transferred);
      await progress(0);
      const cancelVoice = speech.getByRole('button', {name: 'Отменить', exact: true});
      await cancelVoice.hover();
      await cancelVoice.focus();
      const cancelBeforeTick = await cancelVoice.elementHandle();
      await progress(2958122);
      assert.equal(await speech.getByText('Скачивание 14 %', {exact: true}).isVisible(), true);
      assert(await cancelBeforeTick.evaluate(node => node.isConnected && node === document.activeElement && node.matches(':hover')),
        'progress keeps the Cancel button connected, focused and hovered');
      await cancelVoice.click();
      assert.deepEqual(await page.evaluate(() => window.audioActions.at(-1)), {action: 'cancel', id: 'downloadable'});
      await progress(-1);
      assert.equal(await speech.getByRole('button', {name: 'Скачать', exact: true}).isEnabled(), true);
      await buttons.first().click();
      assert.deepEqual(await page.evaluate(() => window.audioActions.at(-1)), {action: 'remove', id: 'installed'});
      await speech.locator('#speech-auto').evaluate(field => {
        field.value = 'coordinator';
        field.dispatchEvent(new Event('change'));
      });
      await settings.getByRole('button', {name: 'Уведомления', exact: true}).click();
      const notifications = settings.locator('#notifications-page');
      await noticeDismissal.click();
      await settings.getByRole('option', {name: 'Закрывать автоматически', exact: true}).click();
      assert.equal(await notifications.locator('#notice-dismissal').inputValue(), 'automatic');
      assert.equal(await page.evaluate(() => localStorage.getItem('messenger-notice-dismissal')), 'automatic');
      const noticeValue = noticeDismissal.locator('.am-select-value');
      for (const width of [390, 1100]) {
        await page.setViewportSize({width, height: 700});
        assert(await noticeValue.evaluate(node => node.scrollWidth <= node.clientWidth), 'the full popup mode must be readable');
      }
      await noticeDismissal.click();
      await settings.getByRole('option', {name: 'Закрывать вручную', exact: true}).click();
      const notificationTest = notifications.locator('#notification-test-row');
      const testLabel = notificationTest.getByText('Проверка уведомлений', {exact: true});
      const runTest = notificationTest.getByRole('button', {name: 'Запустить', exact: true});
      assert((await testLabel.boundingBox()).x < (await runTest.boundingBox()).x);
      await runTest.click();
      assert.deepEqual(await page.evaluate(() => window.audioActions.at(-1)),
        {action: 'notification-test', caption: 'Тестовое уведомление от Kotel'});
      await page.evaluate(() => window.kotelNotificationResult('denied'));
      assert.equal(await notifications.getByText('Разрешите уведомления Kotel в Системных настройках macOS').isVisible(), true);
      await page.evaluate(() => window.kotelNotificationResult('error'));
      assert.equal(await notifications.getByText('Не удалось отправить уведомление').isVisible(), true);
      await page.evaluate(() => window.kotelNotificationResult('sent'));
      assert.equal(await notifications.getByText('Уведомление передано macOS').isVisible(), true);
      const questionsScope = notifications.locator('#notify-questions');
      const finishedScope = notifications.locator('#notify-finished');
      const finishedSelector = notifications.getByRole('button', {name: 'Задача завершена'});
      assert.equal(await questionsScope.inputValue(), 'all');
      assert.equal(await finishedScope.inputValue(), scheme === 'dark' ? 'coordinator' : 'off');
      assert.equal(await notifications.getByText('Координатор прислал сообщение', {exact: true}).count(), 0);
      assert.equal(await notifications.getByText('От кого', {exact: true}).count(), 0);
      await finishedSelector.click();
      await settings.locator('#notify-finished-menu').getByRole('option', {name: 'Только от координаторов', exact: true}).click();
      assert.deepEqual(await page.evaluate(() => {
        const {questions, finished} = JSON.parse(localStorage.getItem('kotel-conversation-audio'));
        return {questions, finished};
      }), {questions: 'all', finished: 'coordinator'});
      for (const width of [390, 600, 1100]) {
        await page.setViewportSize({width, height: 700});
        for (const [tab, section, count] of [['settings','#settings-page',3], ['speech','#speech-page',2], ['notifications','#notifications-page',4]]) {
          await settings.locator(`.am-settings-nav [data-tab=${tab}]`).click();
          const widths=await settings.locator(`${section} .am-select-trigger:visible`).evaluateAll(
            controls=>controls.map(node=>node.getBoundingClientRect().width));
          assert.equal(widths.length,count);
          assert(widths.every(value=>value===224),`${tab} selectors share a 224px resting width at ${width}px`);
        }
        assert(await finishedSelector.locator('.am-select-value').evaluate(node => node.scrollWidth <= node.clientWidth),
          'the coordinator option remains readable');
        if (shots) await notifications.screenshot({path: path.join(shots, `notifications-${scheme}-${width}.png`)});
      }
      await finishedSelector.click();
      const finishedMenu=settings.locator('#notify-finished-menu');
      assert(await finishedMenu.evaluate(menu=>menu.offsetWidth-menu.clientWidth===2));
      const whenSelector=notifications.locator('[aria-controls="notify-when-menu"]');
      if(shots&&scheme==='dark')await notifications.screenshot({path:path.join(shots,'settings-dropdown.png')});
      await page.keyboard.press('Escape');
      await whenSelector.click();
      const whenMenu=settings.locator('#notify-when-menu');
      assert((await whenMenu.boundingBox()).width>(await whenSelector.boundingBox()).width);
      assert(await whenMenu.locator('.am-select-option-label').evaluateAll(labels=>labels.every(label=>label.scrollWidth<=label.clientWidth)));
      await page.keyboard.press('Escape');
      await settings.locator('#settings-close').click();
      const finished = new Date().toISOString();
      liveChunks.push({kind: 'report', text: 'Координатор закончил проверку.', verified: true, at: finished, run: 1});
      Object.assign(tasks.Frame[0], {state: 'done', finished_at: finished});
      const workerQuestion = {...task('worker-question', 'Frame', 'Вопрос исполнителя', 'running'),
        owner_question: {id: 'question', text: 'Продолжать?'}};
      const workerFinished = {...task('worker-finished', 'Frame', 'Исполнитель закончил', 'done'), finished_at: finished};
      tasks.Frame.push(workerFinished, workerQuestion);
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', {value: true, configurable: true});
        window.kotelCheckBackgroundNotifications();
      });
      await page.waitForFunction(() => window.audioActions.some(action => action.action === 'notify' && action.task === 'worker-question') &&
        window.audioActions.some(action => action.action === 'speak' && action.automatic && action.text === 'Координатор закончил проверку.'));
      assert.deepEqual(await page.evaluate(() => window.audioActions.filter(action => action.action === 'notify')
        .map(({task, caption, background}) => ({task, caption, background}))), [
        {task: 'live', caption: 'Задача завершена', background: true},
        {task: 'worker-question', caption: 'Ждёт моего ответа', background: true},
      ]);
      tasks.Frame.splice(-2);
      await assertIdleCoordinator();

      await page.evaluate(() => { delete document.hidden; });
      draftProjectReady = true;
      await page.evaluate(() => window.messengerRefresh());
      await page.locator('#task-new').click();
      await page.locator('#task-draft-text').fill('Новая проверка потока');
      const earlierChats = await thread.evaluateHandle(node => {
        const seen = [];
        const observer = new MutationObserver(() => {
          if (node.querySelector('.am-outgoing')) seen.push(node.querySelector('.am-outgoing').textContent);
        });
        observer.observe(node, {childList: true, subtree: true});
        return seen;
      });
      await page.locator('#task-draft-send').click();
      await thread.getByText('Новая проверка потока', {exact: true}).waitFor();
      await waiting.waitFor();
      const launchedTask = page.locator('#machines .am-sidebar-task').filter({hasText: newTask.title});
      await launchedTask.getByText('Codex Sol 6.2 Med', {exact: true}).waitFor();
      assert.equal(await thread.locator('.am-message:not(.am-outgoing) .am-meta-author').count(), 0);
      newTask.ran_model = 'gpt-6.2-astra[effort=high]';
      await page.evaluate(() => window.messengerRefresh());
      await launchedTask.getByText('Codex Astra 6.2 High', {exact: true}).waitFor();
      assert.equal(await thread.locator('.am-message:not(.am-outgoing) .am-meta-author').count(), 0);
      newTaskItems.push(chunk('Первая часть'));
      await thread.getByText('Первая часть', {exact: true}).waitFor();
      await thread.locator('.am-turn-progress').waitFor({state:'hidden'});
      newTaskItems.push(chunk(' ответа.'));
      await thread.getByText('Первая часть ответа.', {exact: true}).waitFor();
      newTaskItems.push({kind: 'report', text: 'Первая часть ответа.', verified: true, at: finished, run: 1});
      await thread.locator('.am-disposition').waitFor();
      assert.equal(await thread.locator('.am-turn-progress').count(), 0);
      assert.equal(await thread.getByText('Первая часть ответа.', {exact: true}).count(), 1);
      Object.assign(newTask, {state: 'done', finished_at: finished, updated_at: finished});
      newTaskItems.push({kind:'text',text:'Итог короткого чата.',at:finished,run:1});
      await page.evaluate(() => window.messengerRefresh());
      await thread.getByText('Итог короткого чата.',{exact:true}).waitFor();
      await thread.evaluate(node => {
        node.scrollTop=0;
        node.dispatchEvent(new WheelEvent('wheel',{deltaY:-100}));
      });
      assert.equal(newTaskArchiveRequests,0,'a complete live chat must not be replaced by archive pages');
      assert(await thread.locator('.am-chat-date').isVisible());
      assert(await thread.getByText(newTask.title,{exact:true}).isVisible());
      assert.equal(await thread.getByRole('status',{name:'Загружаем предыдущие сообщения…'}).count(),0);
      assert((await earlierChats.jsonValue()).every(text => text === newTask.title), 'the main transcript never shows another chat after submission');
      newTask.state = 'running';
      const html = '<!doctype html><title>Кнопка &amp; счётчик</title><button onclick="this.textContent=\'Нажали\'">Проверить HTML</button>';
      const snippet = {kind:'text', at:chunkAt, run:2, text:'```html\n'+html};
      newTaskItems.push(snippet);
      await page.evaluate(() => window.messengerRefresh());
      await thread.locator('pre').filter({hasText:html}).waitFor();
      assert.equal(await thread.locator('.am-html-snippet').count(), 0);
      snippet.text += '\n```';
      await page.evaluate(() => window.messengerRefresh());
      const htmlPreview = thread.locator('.am-html-snippet');
      const codeButton = htmlPreview.getByRole('button', {name:'Показать код'});
      await codeButton.waitFor();
      assert.equal(await htmlPreview.locator('.am-html-snippet-header > span').textContent(), 'Кнопка & счётчик');
      assert.equal(await htmlPreview.locator('pre').isVisible(), false);
      const rendered = htmlPreview.frameLocator('iframe').frameLocator('iframe');
      await rendered.getByRole('button', {name:'Проверить HTML'}).click();
      await page.waitForFunction(() => document.querySelector('.am-html-snippet iframe').clientHeight < 90);
      await codeButton.click();
      assert.equal(await htmlPreview.locator('pre').isVisible(), true);
      assert.equal(await htmlPreview.locator('pre').textContent(), html);
      await htmlPreview.getByRole('button', {name:'Показать предпросмотр'}).click();
      assert.equal(await rendered.getByRole('button', {name:'Нажали'}).isVisible(), true);
      const menuButton = htmlPreview.getByRole('button', {name:'Действия с HTML'});
      await menuButton.click();
      await htmlPreview.getByRole('menuitem', {name:'Скопировать HTML'}).waitFor();
      await htmlPreview.getByRole('menuitem', {name:'Открыть в отдельном окне'}).waitFor();
      await page.keyboard.press('Escape');
      await htmlPreview.getByRole('menuitem', {name:'Скопировать HTML'}).waitFor({state:'hidden'});
      await menuButton.click();
      await htmlPreview.getByRole('menuitem', {name:'Скопировать HTML'}).click();
      assert.equal(await page.evaluate(() => window.copiedText), html);
      await menuButton.click();
      const popupReady = page.waitForEvent('popup');
      await htmlPreview.getByRole('menuitem', {name:'Открыть в отдельном окне'}).click();
      const popup = await popupReady;
      await popup.frameLocator('iframe').frameLocator('iframe').getByRole('button', {name:'Проверить HTML'}).waitFor();
      await popup.close();
      newTaskItems.push({kind:'text', at:chunkAt, run:2, text:'Следующее сообщение без HTML.'});
      await thread.getByText('Следующее сообщение без HTML.', {exact:true}).waitFor();
      assert.equal(await rendered.getByRole('button', {name:'Нажали'}).isVisible(), true);
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log(JSON.stringify({engine, immediate_chat_switch: true, archive_continuation_and_remote_ownership: true, date_and_streaming: true, coordinator_notifications_and_playback: true, empty_project_message: true, first_run_welcome: true}));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

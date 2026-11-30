// Exercises the three chat-work presentations with a fictional worker feed.
const {strict: assert} = require('node:assert');
const fs = require('node:fs/promises');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assets = path.resolve(__dirname, '../internal/localui/assets');

(async () => {
  const browser = await playwright[process.env.BROWSER_ENGINE || 'chromium'].launch();
  try {
    const context = await browser.newContext({viewport:{width:1060,height:760}});
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const browserErrors = [];
    page.on('pageerror', error => browserErrors.push(error.message));
    const now = Date.now(), at = seconds => new Date(now - 30000 + seconds * 1000).toISOString();
    const task = {id:'chat-work', project:'Fixture', title:'Check chat work', agent:'codex',
      state:'running', created_at:at(0), started_at:at(1), updated_at:at(1)};
    const other = {...task,id:'other-work',title:'Second chat',state:'done',finished_at:at(2),updated_at:at(2)};
    const item = (kind, seconds, fields) => ({kind, at:at(seconds), run:1, ...fields});
    const report = item('report',2,{text:'Earlier result.',verified:true});
    const items = [item('task',0,{author:'owner',text:'Check the commands.'})];
    const openCommand = (title, text, description) => item('command_start',5,{title,text,description});
    const finish = (title, text, seconds) => item('command_end',seconds,{title,text});
    const plan = (status, seconds) => item('tool',seconds,{title:'work_plan',
      text:JSON.stringify([{text:'Проверить два шага',status}])});
    const preferenceWrites = [];
    await page.exposeFunction('saveWorkPreference', value => { preferenceWrites.push(value); });
    await page.addInitScript(() => {
      window.messengerPreferences = {};
      window.webkit = {messageHandlers:{windowPreference:{postMessage:message=>window.saveWorkPreference(message)}}};
    });
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (['/api/window','/api/project-activity'].includes(url.pathname)) return route.fulfill({json:{
        projects:[{name:'Fixture',folder:'/fictional'}], project:'Fixture', folder:'/fictional',
        agents:[{agent:'codex'}], computer_name:'Fixture Mac', tasks_enabled:true, tasks:[task,other], shared:[],
      }});
      if (url.pathname==='/api/task') return route.fulfill({json:url.searchParams.get('id')===task.id
        ? {task,items} : {task:other,items:[item('task',0,{author:'owner',text:other.title}),item('tool',1,{title:'Read',text:'README.md'}),report]}});
      if (url.pathname==='/api/client-info') return route.fulfill({json:{client:'running'}});
      if (url.pathname==='/api/server') return route.fulfill({json:{host:{running:false},member:{connected:false},peers:[],updates:[]}});
      if (url.pathname.startsWith('/api/')) return route.fulfill({json:{ok:true}});
      const filename = ['/','/task-pane'].includes(url.pathname) ? 'index.html' : url.pathname.slice(1);
      if (!['index.html','app.js','app.css','i18n.js','file-viewer.js','file-viewer.css'].includes(filename))
        return route.fulfill({status:404,body:''});
      let body = await fs.readFile(path.join(assets,filename),'utf8');
      if (filename==='index.html') body=body.replace('id="am-concept"','id="am-concept" class="am-task-sidebar-preview"');
      return route.fulfill({body,contentType:filename.endsWith('.js')?'text/javascript':filename.endsWith('.css')?'text/css':'text/html'});
    });
    await page.goto('http://messenger.test/#fixture');
    const thread = page.locator('#thread');
    const history = thread.locator('.am-work-history');
    const openSettings = async () => {
      await page.locator('#settings-open').click();
      await page.locator('#settings-menu-open').click();
    };
    const choose = async label => {
      await openSettings();
      await page.locator('#settings-dialog').getByRole('button',{name:'Ход работы в чате'}).click();
      await page.getByRole('option',{name:label,exact:true}).click();
      await page.locator('#settings-close').click();
    };
    await thread.getByText('Check the commands.',{exact:true}).waitFor();
    assert.equal(await page.locator('#chat-work-select').inputValue(),'compact');
    items.push(plan('in_progress',2),
      openCommand('list','ls docs','list:docs'),finish('list','',6),
      openCommand('search','rg --files'),finish('search','',6),
      openCommand('read','head -20 README.md','read:README.md'),finish('read','',6),
      item('text',7,{title:'commentary',text:'Found the instructions.'}),
      openCommand('first','sleep 4'),openCommand('second','go test ./internal/localui','Проверка локального окна'),
      item('thinking_start',7,{title:'wait-thought'}),
      item('thinking_end',9,{title:'wait-thought'}));
    await thread.getByText('Выполняются 2 команды',{exact:true}).waitFor();
    assert.equal(await thread.locator('[role=status].am-activity-sweep').count(),1);
    assert.equal(await thread.locator('.am-work-plan').count(),0);
    items.push(item('tool',9,{title:'kotel.wait'}),item('tool',9,{title:'kotel.wait'}));
    const waitHeading=thread.locator('.am-tool-group > summary').filter({hasText:/^Ожидание события$/});
    await waitHeading.waitFor();
    const waitGroup=waitHeading.locator('..');
    assert.equal(await waitGroup.evaluate(group=>group.open),false);

    await choose('Подробно');
    await thread.getByText('Запущено 2 команды',{exact:true}).waitFor();
    await thread.getByText('Выполняется Проверка локального окна',{exact:true}).waitFor();
    assert.equal(await thread.locator('.am-tool-group .am-tool-timer').count(),0);
    await choose('По этапам');
    await thread.getByRole('list',{name:'План работы'}).waitFor();
    await thread.getByText('Выполняются 2 команды',{exact:true}).waitFor();
    await thread.getByText('Found the instructions.',{exact:true}).waitFor();
    assert.equal(await history.count(),0);
    assert.equal(await thread.locator('[role=status].am-activity-sweep').count(),1);
    const activePlan=thread.getByRole('img',{name:'В работе',exact:true});
    await activePlan.waitFor();
    assert.equal(await activePlan.evaluate(icon=>getComputedStyle(icon).animationName),'am-spin');
    assert.notEqual(await activePlan.evaluate(icon=>getComputedStyle(icon).strokeDasharray),'none');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await activePlan.evaluate(icon=>getComputedStyle(icon).animationName),'none');
    await page.emulateMedia({reducedMotion:'no-preference'});
    const summary=history.locator(':scope > summary');
    const groups=thread.locator('.am-tool-group');
    const commandGroup=groups.nth(1);
    if (!(await commandGroup.evaluate(group=>group.open))) await commandGroup.locator(':scope > summary').click();
    await commandGroup.getByText('Выполнить команду sleep',{exact:true}).first().waitFor();
    const terminal='M4 5h16v14H4zM7 9l3 3-3 3m5 0h5';
    const icons=group=>group.locator('summary .am-action-icon path').evaluateAll(paths=>paths.map(path=>path.getAttribute('d')));
    assert.deepEqual(await icons(commandGroup),['M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8',terminal,'M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8']);
    assert.deepEqual(await icons(groups.first()),['M4 4h5a3 3 0 0 1 3 3v13a4 4 0 0 0-4-2H4zM20 4h-5a3 3 0 0 0-3 3v13a4 4 0 0 1 4-2h4z','M3 7h7l2 2h9v10H3z',
      'M15 15l5 5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
      'M4 4h5a3 3 0 0 1 3 3v13a4 4 0 0 0-4-2H4zM20 4h-5a3 3 0 0 0-3 3v13a4 4 0 0 1 4-2h4z']);
    await commandGroup.getByText('Думал 2 с',{exact:true}).waitFor();
    assert.equal(await commandGroup.getByText('Ожидание события',{exact:true}).count(),2);
    await commandGroup.locator(':scope > summary').click();
    assert.equal(await thread.getByText('Думал 2 с',{exact:true}).isVisible(),false);
    items.push(finish('first','',10),finish('second','failed',11),plan('completed',12),
      item('text',12,{title:'commentary',text:'Checking the remaining tools.'}),
      ...[
        ['Write','notes.md'],['Bash','python3 check.py'],['Поиск в интернете','build notes'],
        ['WebFetch','https://example.org/'],['Agent','Review the results'],['TodoWrite','[]'],
        ['notes.read_note',''],['CustomTool',''],
      ].map(([title,text])=>item('tool',12,{title,text})),
      item('tool',12,{title:'context_compaction'}),
      item('text',13,{title:'final_answer',text:'Both commands finished.'}));
    await thread.getByText('Both commands finished.',{exact:true}).waitFor();
    assert.equal(await history.count(),1);
    assert.match(await summary.innerText(),/ожидание события.*1 ошибка, \d+ с$/i);
    await summary.click();
    assert.equal(await thread.getByRole('img',{name:'Выполнено',exact:true}).count(),1);
    assert.equal(await history.locator('.am-tool-group').count(),0);
    await history.getByText('Контекст сжат',{exact:true}).waitFor();
    await choose('Подробно');
    const failedGroupSummary=commandGroup.locator(':scope > summary');
    await summary.click();
    assert.equal(await failedGroupSummary.textContent(),'1 команда, запуск тестов, ожидание события, 1 ошибка');
    await commandGroup.locator(':scope > summary').click();
    await history.getByText('Ошибка команды',{exact:true}).waitFor();
    const otherTools=groups.nth(2);
    await otherTools.locator(':scope > summary').click();
    await otherTools.getByText('Открыть страницу https://example.org/',{exact:true}).waitFor();
    const toolIcons=await otherTools.locator('.am-tool .am-action-icon path').evaluateAll(paths=>paths.map(path=>path.getAttribute('d')));
    assert.equal(toolIcons.length,8);
    const scriptIcon=otherTools.getByText('Запустить скрипт Python',{exact:true}).locator('..').locator('.am-action-icon path');
    assert.equal(await scriptIcon.getAttribute('d'),terminal);
    const allActionIcons=await history.locator('.am-tool .am-action-icon path').evaluateAll(paths=>paths.map(path=>path.getAttribute('d')));
    const unknownToolIcon=otherTools.getByText('CustomTool',{exact:true}).locator('..').locator('.am-action-icon path');
    assert.equal(await unknownToolIcon.getAttribute('d'),terminal);
    assert.equal(new Set(allActionIcons).size,12);
    await summary.click();
    items.push(item('report',14,{text:'Both commands finished.',verified:true}));
    items.push(item('text',15,{text:'Both commands finished.',description:'after_report'}));
    Object.assign(task,{state:'done',updated_at:at(14),finished_at:at(14)});
    await page.evaluate(()=>window.messengerRefresh());
    await thread.locator('.am-disposition').waitFor();
    assert.equal(await thread.getByText('Both commands finished.',{exact:true}).count(),1);
    assert.equal(await history.evaluate(details=>details.open),false);
    assert.equal(await failedGroupSummary.textContent(),'1 команда, запуск тестов, ожидание события, 1 ошибка');
    await choose('Компактно');
    assert.match(await summary.innerText(),/^Ход работы \d+ с$/);
    assert.equal(await failedGroupSummary.textContent(),'1 команда, запуск тестов, ожидание события, 1 ошибка');
    assert.equal(await history.locator('.am-work-plan').count(),0);
    assert.deepEqual(preferenceWrites.filter(entry=>entry.key==='kotel-chat-work-display').map(entry=>entry.value),['detailed','stages','detailed','compact']);
    await choose('По этапам');
    await page.reload();
    await thread.getByText('Both commands finished.',{exact:true}).waitFor();
    assert.equal(await page.locator('#chat-work-select').inputValue(),'stages');
    assert.deepEqual(browserErrors,[]);
    console.log('Chat work modes, disclosures, plan updates, single reply, and preference persistence passed');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

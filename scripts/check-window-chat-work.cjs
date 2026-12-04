// Exercises compact chat work with a fictional worker feed.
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
    let chatFeed = {task,items};
    const openCommand = (title, text, description) => item('command_start',5,{title,text,description});
    const finish = (title, text, seconds) => item('command_end',seconds,{title,text});
    const plan = (status, seconds) => item('tool',seconds,{title:'work_plan',
      text:JSON.stringify([{text:'Проверить два шага',status}])});
    const preferenceWrites = [];
    await page.exposeFunction('saveWorkPreference', value => { preferenceWrites.push(value); });
    await page.addInitScript(() => {
      window.messengerPreferences = {'kotel-chat-work-display':'stages'};
      localStorage.setItem('kotel-chat-work-display','detailed');
      window.webkit = {messageHandlers:{windowPreference:{postMessage:message=>window.saveWorkPreference(message)}}};
    });
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (['/api/window','/api/project-activity'].includes(url.pathname)) return route.fulfill({json:{
        projects:[{name:'Fixture',folder:'/fictional'}], project:'Fixture', folder:'/fictional',
        agents:[{agent:'codex'}], computer_name:'Fixture Mac', tasks_enabled:true, tasks:[chatFeed.task,other], shared:[],
      }});
      if (url.pathname==='/api/task') return route.fulfill({json:url.searchParams.get('id')===task.id
        ? chatFeed : {task:other,items:[item('task',0,{author:'owner',text:other.title}),item('tool',1,{title:'Read',text:'README.md'}),report]}});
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
    const thread = page.locator('#thread');
    const questionText = 'Which file should I update?';
    const otherQuestion = 'Which file should I read?';
    const progress = 'I checked the project folder.';
    const oldReply = 'The folder is ready.';
    const questionItem = (kind, seconds, fields) => item(kind,seconds,{author:'worker',...fields});
    const questionItems = [
      items[0],
      questionItem('text',2,{title:'commentary',text:questionText}),
      questionItem('report',3,{text:oldReply,verified:true}),
      item('answer',4,{run:2,author:'owner',text:'Check the config.'}),
      questionItem('text_delta',5,{run:2,text:otherQuestion}),
      questionItem('question',6,{run:2,text:'Which folder should I read?',verified:true,audience:'owner'}),
      item('answer',7,{run:3,author:'owner',text:'Use the project folder.'}),
      questionItem('text_delta',8,{run:3,text:'Which file '}),
      questionItem('text_delta',9,{run:3,text:'should I update?'}),
    ];
    chatFeed = {task:{...task,keep_open:true,updated_at:at(9)},items:questionItems};
    await page.goto('https://messenger.test/#fixture');
    const questionCopies = thread.getByText(questionText,{exact:true});
    await questionCopies.last().waitFor();
    assert.equal(await questionCopies.count(),2,'the public text and the earlier run are both visible');
    questionItems.push(
      questionItem('text',10,{run:3,title:'final_answer',text:questionText}),
      questionItem('text',11,{run:3,title:'commentary',text:progress}),
      questionItem('question',12,{run:3,text:questionText,verified:false,state:'running',audience:'owner'}),
    );
    chatFeed.task = {...chatFeed.task,updated_at:at(12)};
    await page.evaluate(()=>window.messengerRefresh());
    await thread.locator('.am-disposition').getByText(questionText,{exact:true}).waitFor();
    const failedPublication = thread.getByText('Не опубликовано: запуск не прошёл проверку',{exact:true});
    assert.equal(await failedPublication.count(),0,'a recorded question may still be verified on normal exit');
    questionItems[questionItems.length-1]={...questionItems.at(-1),verified:true,state:'finished'};
    chatFeed.task = {...chatFeed.task,state:'waiting_owner',updated_at:at(12),
      owner_question:{id:'fixture-question',text:questionText}};
    const verifyQuestion = async () => {
      await thread.getByText('Ожидает ответа',{exact:true}).waitFor();
      // The state badge and the refreshed conversation arrive in separate responses.
      await questionCopies.nth(2).waitFor({state:'hidden'});
      assert.equal(await questionCopies.count(),2,'only the public copy from the same run is merged');
      for (const text of [otherQuestion,'Which folder should I read?',progress]) {
        assert.equal(await thread.getByText(text,{exact:true}).count(),1);
      }
      await page.locator('#answer-text').waitFor();
    };
    await page.evaluate(()=>window.messengerRefresh());
    await verifyQuestion();
    await page.reload();
    await verifyQuestion();
    const waitingCaption = thread.getByText('Ожидает ответа',{exact:true});
    const questionCaption = thread.getByText('Вопрос вам',{exact:true});
    const color = locator => locator.evaluate(node=>getComputedStyle(node).color);
    for (const colorScheme of ['light','dark']) {
      await page.emulateMedia({colorScheme});
      const waitingColor = await color(page.getByText('Ждёт вашего ответа',{exact:true}).first());
      assert.equal(await color(waitingCaption),waitingColor);
      assert.notEqual(await color(questionCaption.first()),waitingColor);
    }
    await page.emulateMedia({colorScheme:'light'});
    await page.locator('#answer-text').fill('Update config.json.');
    const answerRequest = page.waitForRequest(request=>new URL(request.url()).pathname==='/api/task-answer');
    await page.locator('#answer-send').click();
    const answer = (await answerRequest).postDataJSON();
    assert.equal(answer.question,'fixture-question');
    assert.equal(answer.text,'Update config.json.');
    questionItems.push(item('answer',13,{run:4,author:'owner',text:answer.text}));
    chatFeed.task = {...chatFeed.task,state:'running',updated_at:at(13),owner_question:undefined};
    await page.evaluate(()=>window.messengerRefresh());
    await thread.getByText(answer.text,{exact:true}).waitFor();
    assert.equal(await waitingCaption.count(),0);
    assert.equal(await questionCaption.count(),2);
    assert.equal(await color(questionCaption.last()),await color(questionCaption.first()));
    questionItems.push(questionItem('question',14,{run:4,text:'Failed publication fixture',verified:false,state:'failed',audience:'owner'}));
    chatFeed.task = {...chatFeed.task,state:'failed',updated_at:at(14)};
    await page.evaluate(()=>window.messengerRefresh());
    await failedPublication.waitFor();
    console.log('Owner question passed pending verification, confirmed publication and actual failure');

    // A normal reply to the owner can arrive over the network after a
    // clipped, unlabelled preview. Reuse that bubble and keep the composer.
    const clarification = 'Что именно проверить? ' + 'Подробности запроса. '.repeat(60).trim();
    const clipped = Array.from(clarification).slice(0,999).join('') + '…';
    const remoteChat = {...task,state:'done',keep_open:true,can_continue:true,remote:{name:'Ноутбук'},finished_at:at(17),updated_at:at(17)};
    const remoteItems = [
      {...items[0]},
      {...item('text',16,{author:'worker',text:clipped}),run:0},
      {...item('report',17,{author:'worker',text:clarification,verified:true}),run:0},
    ];
    chatFeed = {task:remoteChat,items:remoteItems};
    await page.reload();
    await thread.getByText(clarification,{exact:true}).waitFor();
    assert.equal(await thread.getByText(clipped,{exact:true}).count(),0);
    assert.equal(await thread.getByText(clarification,{exact:true}).count(),1);
    assert.equal(await thread.locator('.am-status-outcome').count(),0);
    await page.locator('#answer-text').waitFor();

    const noReport = 'the worker ended without sending its report or a question through Messenger';
    remoteItems.splice(1,remoteItems.length,item('outcome',18,{state:'failed',text:noReport}));
    Object.assign(remoteChat,{state:'failed',updated_at:at(18),finished_at:at(18)});
    await page.evaluate(()=>window.messengerRefresh());
    await thread.getByText('Агент завершил ход, но Kotel не смог подтвердить ответ.',{exact:true}).waitFor();
    assert.equal(await thread.getByText(/Координатор может попросить/).count(),0);
    remoteItems[0].author='coordinator';
    remoteChat.updated_at=at(19);
    await page.evaluate(()=>window.messengerRefresh());
    await thread.getByText(/Координатор может попросить/).waitFor();
    chatFeed = {task,items};
    await page.reload();
    console.log('Direct replies and coordinator failures passed');
    const history = thread.locator('.am-work-history');
    const openSettings = async () => {
      await page.locator('#settings-open').click();
      await page.locator('#settings-menu-open').click();
    };
    await thread.getByText('Check the commands.',{exact:true}).waitFor();
    assert.equal(await thread.locator('.am-outgoing .am-meta').count(),0);
    await openSettings();
    await page.locator('#settings-dialog').waitFor();
    assert.equal(await page.locator('#settings-dialog').getByText('Ход работы в чате',{exact:true}).count(),0);
    await page.locator('#settings-close').click();
    items.push(plan('in_progress',2),
      openCommand('list','ls docs','list:docs'),finish('list','',6),
      openCommand('search','rg --files'),finish('search','',6),
      openCommand('read','head -20 README.md','read:README.md'),finish('read','',6),
      item('text',7,{title:'commentary',text:'Found the instructions.'}),
      openCommand('first','sleep 4'),openCommand('second','go test ./internal/localui','Проверка локального окна'),
      item('thinking_start',7,{title:'wait-thought'}),
      item('thinking_end',9,{title:'wait-thought'}));
    await thread.getByText('Выполняются 2 команды',{exact:true}).waitFor();
    assert.equal(await thread.locator('.am-message:not(.am-outgoing) .am-meta').count(),0);
    assert.equal(await thread.locator('.am-message:not(.am-outgoing) .am-message-body').evaluateAll(
      bodies=>bodies.every(body=>body.firstElementChild.matches('.am-message-content'))),true);
    assert.equal(await thread.locator('[role=status].am-activity-sweep').count(),1);
    const sweep=thread.locator('[role=status].am-activity-sweep');
    assert.deepEqual(await sweep.evaluate(label=>{
      const animation=label.getAnimations()[0];
      animation.pause();
      animation.currentTime=0;
      const start=getComputedStyle(label).backgroundPosition;
      animation.currentTime=animation.effect.getTiming().duration/2;
      const style=getComputedStyle(label);
      const result=[start,style.backgroundPosition,style.backgroundClip,style.color];
      animation.play();
      return result;
    }),['100% 0px','50% 0px','text','rgba(0, 0, 0, 0)']);
    assert.equal(await thread.getByText('Проверить два шага',{exact:true}).count(),0);
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await sweep.evaluate(label=>getComputedStyle(label).animationName),'none');
    await page.emulateMedia({reducedMotion:'no-preference'});
    items.push(item('tool',9,{title:'kotel.wait'}),item('tool',9,{title:'kotel.wait'}));
    const waitHeading=thread.locator('.am-tool-group > summary').filter({hasText:/^Ожидание события$/});
    await waitHeading.waitFor();
    const waitGroup=waitHeading.locator('..');
    assert.equal(await waitGroup.evaluate(group=>group.open),false);

    const summary=history.locator(':scope > summary');
    const groups=thread.locator('.am-tool-group');
    const commandGroup=groups.nth(1);
    await waitHeading.click();
    await commandGroup.getByText('Выполнить команду sleep',{exact:true}).first().waitFor();
    const commandLabel=commandGroup.getByText('Выполнить команду sleep',{exact:true}).first().locator('..');
    const stroke=label=>label.locator('.am-activity-glyph').evaluate(icon=>getComputedStyle(icon).stroke);
    const groupLabel=commandGroup.locator(':scope > summary');
    const restingCommandStroke=await stroke(commandLabel);
    const restingGroupStroke=await stroke(groupLabel);
    await commandLabel.hover();
    assert.equal(await stroke(commandLabel),restingCommandStroke);
    await groupLabel.hover();
    assert.equal(await stroke(groupLabel),restingGroupStroke);
    const terminal='M6.6 5h10.8a3.1 3.1 0 0 1 3.1 3.1v7.8a3.1 3.1 0 0 1 -3.1 3.1h-10.8a3.1 3.1 0 0 1 -3.1 -3.1v-7.8a3.1 3.1 0 0 1 3.1 -3.1Z M3.8 9h16.4 M7.8 12.5l2 1.9-2 1.9m5.4 0h3.1';
    const icons=group=>group.locator('summary .am-activity-glyph path:first-child').evaluateAll(paths=>paths.map(path=>path.getAttribute('d')));
    const testIcon='M9 3.8h6m-4.6 0v6.1l-4.8 7.4c-.8 1.3.1 2.9 1.7 2.9h9.4c1.6 0 2.5-1.6 1.7-2.9l-4.8-7.4V3.8';
    const readIcon='M12 6c-1.5-1.4-4.3-2-7.3-1.3-.7.2-1.2.8-1.2 1.5v10.4c0 .9.8 1.6 1.7 1.4 2.9-.5 5.1.2 6.8 1.6 1.7-1.4 3.9-2.1 6.8-1.6.9.2 1.7-.5 1.7-1.4V6.2c0-.7-.5-1.3-1.2-1.5-3-.7-5.8-.1-7.3 1.3Zm0 0v13 M6.7 8.5h2.2';
    const [waitIcon,...commandIcons]=await icons(commandGroup);
    assert.deepEqual(commandIcons,[terminal,testIcon]);
    const folderIcon=await thread.evaluate(node=>Array.from(node.ownerDocument.getElementById('closed-folder-icon').content.querySelectorAll('path'),p=>p.getAttribute('d')).join(' '));
    assert.deepEqual(await icons(groups.first()),[readIcon,folderIcon,
      'M4.4 10.2a5.9 5.9 0 1 0 11.8 0a5.9 5.9 0 1 0 -11.8 0Z M14.8 14.5l4.6 4.4',
      readIcon]);
    await commandGroup.getByText('Думал 2 с',{exact:true}).waitFor();
    assert.equal(await commandGroup.locator('.am-tool-group-steps').getByText('Ожидание события',{exact:true}).count(),2);
    await commandGroup.locator(':scope > summary').click();
    assert.equal(await thread.getByText('Думал 2 с',{exact:true}).isVisible(),false);
    items.push(finish('first','',10),finish('second','failed',11),plan('completed',12),
      item('text',12,{title:'commentary',text:'Checking the remaining tools.'}),
      ...[
        ['Write','notes.md'],['Bash','python3 check.py'],['Поиск в интернете','build notes'],
        ['WebFetch','https://example.org/'],['Agent','Review the results'],['TodoWrite','[]'],
        ['notes.read_note',''],['CustomTool',''],['kotel.list_agents',''],['mcp__messenger__start_task',''],
      ].map(([title,text])=>item('tool',12,{title,text})),
      item('tool',12,{title:'context_compaction'}),
      item('text',13,{title:'final_answer',text:'Both commands finished.'}));
    await thread.getByText('Both commands finished.',{exact:true}).waitFor();
    assert.equal(await history.count(),1);
    assert.match(await summary.innerText(),/^Ход работы \d+ с$/);
    assert.equal(await history.evaluate(details=>details.open),false);
    await summary.click();
    await history.getByText('Контекст сжат',{exact:true}).waitFor();
    const failedGroupSummary=commandGroup.locator(':scope > summary');
    assert.equal(await failedGroupSummary.textContent(),'1 команда, запуск тестов, ожидание события, 1 ошибка');
    await commandGroup.locator(':scope > summary').click();
    await history.getByText('Ошибка команды',{exact:true}).waitFor();
    const otherTools=groups.nth(2);
    const iconLayout=icon=>{
      const {x,y,width,height}=icon.getBoundingClientRect();
      const caption=icon.nextElementSibling;
      const {left,top}=caption.getBoundingClientRect();
      const lineHeight=parseFloat(getComputedStyle(caption).lineHeight);
      return [width,height,left-x-width,Math.abs(y+height/2-top-lineHeight/2)<=1,getComputedStyle(icon).strokeWidth];
    };
    const compactIcon=[16,16,8,true,'1.75px'];
    const groupIcon=otherTools.locator(':scope > summary .am-activity-glyph');
    assert.deepEqual(await groupIcon.evaluate(iconLayout),compactIcon);
    await otherTools.locator(':scope > summary').click();
    await otherTools.getByText('Открыть страницу https://example.org/',{exact:true}).waitFor();
    const toolIcons=otherTools.locator('.am-tool .am-activity-glyph');
    assert.equal(await toolIcons.count(),10);
    for(const icon of await toolIcons.all())assert.deepEqual(await icon.evaluate(iconLayout),compactIcon);
    assert.deepEqual(await otherTools.locator('.am-tool-group-steps').evaluate(steps=>({
      guide:getComputedStyle(steps).borderInlineStartWidth,
      rowGuides:[...steps.children].filter(row=>getComputedStyle(row).borderInlineStartWidth!=='0px').length,
      captionGap:getComputedStyle(steps.firstElementChild.firstElementChild).columnGap,
    })),{guide:'1px',rowGuides:0,captionGap:'8px'});
    assert.equal(await otherTools.getByText('Список агентов',{exact:true}).locator('..').getAttribute('data-tooltip'),'kotel.list_agents');
    await otherTools.getByText('Запустить задачу',{exact:true}).waitFor();
    const scriptIcon=otherTools.getByText('Запустить скрипт Python',{exact:true}).locator('..').locator('.am-activity-glyph path:first-child');
    assert.equal(await scriptIcon.getAttribute('d'),terminal);
    const allActionIcons=await history.locator('.am-tool .am-activity-glyph path:first-child').evaluateAll(paths=>paths.map(path=>path.getAttribute('d')));
    const unknownToolIcon=otherTools.getByText('CustomTool',{exact:true}).locator('..').locator('.am-activity-glyph path:first-child');
    assert.equal(await unknownToolIcon.getAttribute('d'),terminal);
    assert.equal(new Set(allActionIcons).size,12);
    const integrationIcon=otherTools.getByText('Read note',{exact:true}).locator('..').locator('.am-activity-glyph path:first-child');
    assert.equal(await integrationIcon.getAttribute('d'),waitIcon);
    assert.equal(await integrationIcon.getAttribute('d'),'M15.2 6h-3.5v12H15.2m-3.5-6h-3.1 M19.35 3.5h-2.7a1.15 1.15 0 0 0 -1.15 1.15v2.7a1.15 1.15 0 0 0 1.15 1.15h2.7a1.15 1.15 0 0 0 1.15 -1.15v-2.7a1.15 1.15 0 0 0 -1.15 -1.15Z M19.35 15.5h-2.7a1.15 1.15 0 0 0 -1.15 1.15v2.7a1.15 1.15 0 0 0 1.15 1.15h2.7a1.15 1.15 0 0 0 1.15 -1.15v-2.7a1.15 1.15 0 0 0 -1.15 -1.15Z M7.35 9.5h-2.7a1.15 1.15 0 0 0 -1.15 1.15v2.7a1.15 1.15 0 0 0 1.15 1.15h2.7a1.15 1.15 0 0 0 1.15 -1.15v-2.7a1.15 1.15 0 0 0 -1.15 -1.15Z');
    await summary.click();
    items.push(item('report',14,{text:'Both commands finished.',verified:true}));
    items.push(item('text',15,{text:'Both commands finished.',description:'after_report'}));
    Object.assign(task,{state:'done',updated_at:at(14),finished_at:at(14)});
    await page.evaluate(()=>window.messengerRefresh());
    await thread.locator('.am-disposition').waitFor();
    assert.equal(await thread.getByText('Both commands finished.',{exact:true}).count(),1);
    assert.equal(await history.evaluate(details=>details.open),false);
    assert.equal(await failedGroupSummary.textContent(),'1 команда, запуск тестов, ожидание события, 1 ошибка');
    await page.reload();
    await thread.getByText('Both commands finished.',{exact:true}).waitFor();
    assert.match(await summary.innerText(),/^Ход работы \d+ с$/);
    assert.equal(await history.evaluate(details=>details.open),false);
    assert.equal(await history.getByText('Проверить два шага',{exact:true}).count(),0);
    assert.equal(preferenceWrites.some(entry=>entry.key==='kotel-chat-work-display'),false);
    const model = 'gpt-6.2-sol[effort=high]';
    items.push(item('note',16,{author:'coordinator',sender_agent:'codex',sender_model:model,state:'delivered',text:'Coordinator note.'}));
    items.push(item('note',16,{author:'coordinator',sender_agent:'codex',state:'delivered',text:'Earlier coordinator message.'}));
    task.updated_at=at(16);
    await page.evaluate(()=>window.messengerRefresh());
    const coordinator=thread.locator('.am-outgoing').filter({hasText:'Coordinator note.'}).locator('.am-meta-author');
    await coordinator.getByText('координатор с Fixture Mac',{exact:false}).waitFor();
    assert.equal(await coordinator.textContent(),'Codex Sol 6.2 High, координатор с Fixture Mac');
    assert.equal(await coordinator.getByText('Sol 6.2 High',{exact:true}).getAttribute('title'),model);
    const earlier = thread.locator('.am-outgoing').filter({hasText:'Earlier coordinator message.'}).locator('.am-meta-author');
    assert.equal(await earlier.textContent(),'Codex, координатор с Fixture Mac');
    task.remote={from:true,id:'fixture-origin',name:'ПК-2'};
    task.updated_at=at(17);
    await page.evaluate(()=>window.messengerRefresh());
    await coordinator.getByText('координатор с ПК-2',{exact:false}).waitFor();
    assert.equal(await coordinator.textContent(),'Codex Sol 6.2 High, координатор с ПК-2');
    const fileQuery='/fixture/repository/'+ 'feature/worker-events/'.repeat(8)+'Handler.cs';
    const command='node scripts/check.js --project '+fileQuery;
    chatFeed={task:{...task,remote:undefined,state:'running',finished_at:undefined,updated_at:at(20)},items:[
      items[0],
      item('tool',2,{title:'Grep',text:fileQuery}),
      item('text',3,{text:'Проверяю найденный файл.'}),
      openCommand('long-command',command),
    ]};
    await page.reload();
    const searchRow=thread.locator('summary.am-action-label').filter({hasText:fileQuery}).first();
    const runningRow=thread.locator('summary.am-tool-group-label').filter({hasText:'Выполняется'});
    const tooltip=page.locator('.am-button-tooltip:popover-open');
    for(const width of [1100,600]){
      await page.setViewportSize({width,height:760});
      for(const [row,full] of [[searchRow,'Поиск по запросу '+fileQuery],[runningRow,'Выполняется '+command]]){
        await row.waitFor();
        const label=row.locator('.am-activity-caption');
        assert.equal(await label.textContent(),full);
        assert.deepEqual(await row.evaluate(node=>{
          const label=node.querySelector('.am-activity-caption');
          const chevron=node.matches('.am-action-label')?node:node.querySelector('.am-tool-group-title');
          const style=getComputedStyle(label);
          const {height,right}=node.getBoundingClientRect();
          return [style.whiteSpace,style.textOverflow,label.scrollWidth>label.clientWidth,
            height<=Math.ceil(parseFloat(style.lineHeight)),getComputedStyle(chevron,'::after').flexShrink,
            right<=node.closest('#thread').getBoundingClientRect().right];
        }),['nowrap','ellipsis',true,true,'0',true]);
        await label.hover();
        await tooltip.getByText(full,{exact:true}).waitFor();
      }
    }
    await runningRow.locator('.am-tool-timer').waitFor();
    await searchRow.press('Enter');
    assert.equal(await searchRow.locator('..').locator('pre').textContent(),fileQuery);
    await searchRow.press('Enter');
    await runningRow.press('Enter');
    const expandedCommand=runningRow.locator('..').locator('.am-tool > summary');
    await expandedCommand.press('Enter');
    assert.equal(await expandedCommand.locator('..').locator('pre').textContent(),command);
    // An earlier command can outlive several commands after a progress message.
    chatFeed.items.push(item('text',8,{title:'commentary',text:'Continuing the audit.'}),
      item('command_start',10,{title:'quick',text:'go version'}));
    chatFeed.task.updated_at=at(10);
    await page.evaluate(()=>window.messengerRefresh());
    const earlierRun=thread.getByText('Предыдущая команда ещё выполняется',{exact:true});
    await earlierRun.waitFor();
    const timer=thread.locator('.am-tool-timer');
    await thread.getByText('Выполняется go version',{exact:true}).waitFor();
    assert.equal(await timer.count(),1);
    assert.equal(await timer.getAttribute('data-command-start'),String(Date.parse(at(10))));
    chatFeed.items.push(finish('quick','',11));
    chatFeed.task.updated_at=at(11);
    await page.evaluate(()=>window.messengerRefresh());
    await thread.getByText('Выполнено go version',{exact:true}).waitFor();
    await earlierRun.waitFor();
    assert.equal(await timer.getAttribute('data-command-start'),String(Date.parse(at(5))));
    chatFeed.items.push(finish('long-command','',12));
    chatFeed.task.updated_at=at(12);
    await page.evaluate(()=>window.messengerRefresh());
    await timer.waitFor({state:'detached'});
    assert.equal(await earlierRun.count(),0);
    assert.deepEqual(browserErrors,[]);
    console.log('Compact chat work, disclosures, single reply, and ignored legacy preferences passed');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

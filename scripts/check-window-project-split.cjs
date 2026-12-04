// Exercise the real project controls against fictional window and statistics data.
// Requires Playwright. Optional: PLAYWRIGHT_MODULE, BROWSER_ENGINE, SCREENSHOT_DIR.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const output = process.env.SCREENSHOT_DIR;
const assets = path.resolve(__dirname, '../internal/localui/assets');
const projects = [{name:'game',title:'Игра',folder:'/Проекты/Игра'},{name:'tools',title:'Инструменты',folder:'/Проекты/Инструменты'},{name:'site',title:'Сайт',folder:'/Проекты/Сайт'}];
const iso = minutes => new Date(Date.now() - minutes * 60000).toISOString();
function archiveDate(days,minutes=0){
  const date=new Date();
  date.setDate(date.getDate()-days);
  date.setHours(3,minutes,0,0);
  return date.toISOString();
}
const makeTask = (id, project, agent, title, minutes, extra = {}) => ({
  id,project,agent,title,state:'running',created_at:iso(minutes),started_at:iso(minutes),
  folder:projects.find(p => p.name===project).folder,worker_observed:true,
  ran_model:agent==='codex'?'gpt-6.2-sol[effort=medium]':'claude-opus-4-8',...extra
});
const pc1 = {id:'pc1',name:'ПК-1'}, pc2 = {id:'pc2',name:'ПК-2'}, linux = {id:'linux',name:'Ноут-Linux'};
const tasks = {
  game:[makeTask('game-1','game','codex','Экран настроек',9), makeTask('game-2','game','codex','Проверка навигации',15,{state:'waiting_owner',remote:pc1}), makeTask('game-4','game','codex','Параллельная задача',8), makeTask('game-3','game','codex','Звуки меню',37,{state:'done',finished_at:iso(25),remote:pc2,usage:{input_tokens:4100000,output_tokens:200000,cached_tokens:1200000}})],
  site:[makeTask('site-1','site','codex','Подготовка сайта',7)],
  tools:[makeTask('tools-1','tools','claude','Экспорт отчёта',21,{state:'waiting_owner'}),makeTask('tools-2','tools','codex','Проверка файлов',3,{remote:linux})]
};
const toolDone=makeTask('tools-done','tools','codex','Готовый отчёт',90,{state:'done',finished_at:iso(15)});
const toolOlder=makeTask('tools-old','tools','codex','Старый отчёт',180,{state:'done',created_at:archiveDate(2,-30),started_at:archiveDate(2,-30),finished_at:archiveDate(2)});
const toolShared={peer:'pc1',name:pc1.name,age:0,tasks:[{...toolDone,id:'tools-shared',title:'Отчёт другого компьютера',created_at:archiveDate(1,-30),started_at:archiveDate(1,-30),finished_at:archiveDate(1),model:'gpt-6.2-sol[effort=medium]',tokens:342000,report:'Общий результат'}]};

const counts = {game:1234,tools:2345,site:99999};
const pc1Counts = {game:321,tools:654,site:0};
const orderedCodex=['gpt-6-luna[effort=high]','gpt-6.1-terra[effort=medium]','gpt-6.2-sol[effort=medium]',
  'gpt-6.2-sol[effort=high]','gpt-6.2-astra[effort=medium]','gpt-6.2-astra[effort=high]'];
const agents = [{agent:'codex',models:[orderedCodex[2],orderedCodex[5],orderedCodex[0],orderedCodex[4],orderedCodex[3],orderedCodex[1]]},{agent:'claude',models:['claude-opus-4-8']}];
const coordinator = p=>({connected:true,active:p==='tools',client:'codex'});
// A stored worker message keeps its timestamp when the window polls again.
const sampleReplyAt=iso(5);
function reply(url,p,available){
  if(url.pathname==='/api/window')return {project:p,projects:available,computer_name:'Мак',agents,tasks:tasks[p],shared:[],tasks_enabled:true,history_paged:true,coordinator:coordinator(p)};
  if(url.pathname==='/api/project-activity')return {project:p,tasks:tasks[p],shared:[],coordinator:coordinator(p)};
  if(url.pathname==='/api/task'){
    const task=Object.values(tasks).flat().find(t=>t.id===url.searchParams.get('id'));
    return {task,items:[
      {kind:'task',author:'coordinator',sender_agent:'codex',at:task.created_at,text:task.title},
      {kind:'text',author:task.agent,at:sampleReplyAt,text:'Сообщение из '+task.project},
    ]};
  }
  if(url.pathname==='/api/server')return {host:{addresses:[],devices:[]},member:{},peers:[
    {...pc1,ready:{projects:['game','tools']},agents:[...agents,{agent:'cursor',models:['composer-2.5[effort=medium]']}]},
    {...pc2,ready:{projects:['game']}},
    {...linux,ready:{projects:['tools','site']},agents:[{agent:'codex',paused:true},{agent:'claude'}]},
    {id:'vps',name:'VPS-PC2',host:true,ready:{projects:[]},agents:[]}
  ].map(peer=>({age:0,version:'1.0.5',agents,...peer}))};
  if(url.pathname==='/api/discovery')return {agents:[{provider:'cursor',state:'not_found'}]};
  if(url.pathname==='/api/client-info')return {client:'running',outdated:false,window_version:'1.0.9'};
  if(url.pathname==='/api/self-update')return {installed_version:'1.0.9',state:'idle'};
  if(url.pathname==='/api/usage-stats'){
    const names=url.searchParams.getAll('projects'), scope=names.length?names:[p];
    const computer=url.searchParams.get('computer'), visibleCounts=computer==='pc1'?pc1Counts:counts;
    const usage=(tasks,tokens)=>({tasks,tokens,input_tokens:tokens,output_tokens:0,cached_tokens:0});
    const total=usage(scope.length,scope.reduce((sum,name)=>sum+visibleCounts[name],0));
    return {
      ...(names.length?{projects:names}:{project:p}), total,
      agents:scope.map(name=>({key:tasks[name][0].agent,...usage(1,visibleCounts[name])})),
      computers:[{key:'local',name:'Мак',this:true,...total}], models:[],
      days:[{day:iso(1440).slice(0,10),...usage(0,0)},{day:iso(1).slice(0,10),...total}],
      recent:scope.map(name=>({...tasks[name][0],...usage(1,visibleCounts[name]),at:iso(1)}))
    };
  }
  if(url.pathname==='/api/usage-export')return {ok:true,result:{path:'/fixtures/statistics.json',tasks:2}};
  return {};
}
module.exports = { projects, reply };
if (require.main === module) (async()=>{
  const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const engine=process.env.BROWSER_ENGINE||'chromium';
  const browser=await playwright[engine].launch();
  const errors=[],seen=[];
  async function open(available,viewport,colorScheme,beforeReply=()=>{},preview=false,desktop='mac',firstText='Сообщение из game'){
    const context=await browser.newContext({viewport,deviceScaleFactor:1,colorScheme,locale:'ru-RU'});
    await context.addInitScript(({scheme,desktop})=>{
      window.amDesktop=['mac-titlebar','mac-audio'].includes(desktop)?'mac':desktop;window.messengerInitialTheme=scheme;
      if(desktop==='windows'){window.amFrameless=true;window.amWindow=()=>{};}
      window.nativeAppMessages=[];
      window.webkit={messageHandlers:{app:{postMessage:message=>window.nativeAppMessages.push(message)}}};
      if(window.amDesktop==='mac')window.webkit.messageHandlers.composerDictation={postMessage:()=>{}};
      if(desktop==='mac-audio')window.webkit.messageHandlers.conversationAudio={postMessage:()=>{}};
      if(desktop==='mac-titlebar'){
        window.amMacTitlebar=true;
        window.webkit.messageHandlers.titlebar={postMessage:geometry=>{window.titlebarGeometry=geometry;}};
      }
    },{scheme:colorScheme,desktop});
    const page=await context.newPage();
    page.setDefaultTimeout(6500);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.hostname!=='messenger-preview.test')return route.abort();
      if(url.pathname.startsWith('/api/')){
        seen.push({path:url.pathname,params:url.searchParams,body:req.postData()});
        const p=url.searchParams.get('project')||available[0].name;
        const override=await beforeReply(url,p,req);
        return route.fulfill(override||{json:reply(url,p,available)});
      }
      const files={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','application/javascript'],'/i18n.js':['i18n.js','application/javascript'],'/file-viewer.js':['file-viewer.js','application/javascript'],'/file-viewer.css':['file-viewer.css','text/css'],'/app.css':['app.css','text/css'],'/icon.svg':['icon.svg','image/svg+xml'],
        '/activity-mark.png':['activity-mark.png','image/png'],
        '/fonts/Inter.woff2':['fonts/Inter.woff2','font/woff2'],'/fonts/SourceSans3.woff2':['fonts/SourceSans3.woff2','font/woff2']};
      const file=files[url.pathname];
      if(!file)return route.fulfill({status:404,body:''});
      if(file[1]==='font/woff2'||file[1]==='image/png')return route.fulfill({contentType:file[1],body:await fs.readFile(path.join(assets,file[0]))});
      let body=await fs.readFile(path.join(assets,file[0]),'utf8');
      if(preview&&url.pathname==='/')body=body.replace('id="am-concept"','id="am-concept" class="am-task-sidebar-preview"');
      return route.fulfill({contentType:file[1],body});
    });
    await page.goto('https://messenger-preview.test/#preview-only');
    await page.locator('#thread').getByText(firstText,{exact:true}).waitFor();
    return page;
  }
  const select=async(page,id,label,keyboard=false)=>{
    const trigger=page.locator('button[aria-controls="'+id+'-menu"]');
    if(keyboard){await trigger.focus();await trigger.press('ArrowDown');}
    else await trigger.click();
    await page.locator('#'+id+'-menu').getByRole('option',{name:label,exact:true}).click();
  };
  const split=page=>page.locator('#split-projects');
  const card=(page,id)=>page.locator('#machines .am-machine-card[data-machine-order="'+id+'"]');
  const cells=(page,id)=>card(page,id).locator('.am-machine-project');
  const fills=target=>target.evaluate(tile=>[tile,tile.querySelector('.am-machine-name')]
    .map(part=>getComputedStyle(part).backgroundColor));
  const chat=(page,name)=>page.locator('#thread').getByText('Сообщение из '+name);
  const total=async(page,n)=>page.waitForFunction(value=>document.querySelector('#stats-total-title').textContent.split(' токен')[0].replace(/[^0-9]/g,'')===value,n);
  try{
    const nextLimitReset=iso(-189.5),weeklyLimitReset=iso(-(6*1440+150));
    let grokSignedIn=true;
    const limitChecks=[];
    const limitsPage=await open(projects,{width:1200,height:800},'dark',(url,p,req)=>{
      const fixture=reply(url,p,projects);
      if(url.pathname==='/api/check-cli'){
        const {provider}=req.postDataJSON();
        limitChecks.push(provider);
        const state=provider==='claude'?'not_authenticated':provider==='cursor'&&!grokSignedIn?'unknown':'authenticated';
        return {json:{ok:true,check:{authentication:{state}}}};
      }
      if(url.pathname==='/api/window')return {json:{...fixture,agents:[
        {...agents[0],cli:'/fixtures/codex',limit:{state:'ok',reported:'{"planType":"pro"}',windows:[
          {window:'5h',used_percent:5.6,resets_at:nextLimitReset},
          {window:'7d',used_percent:9.7,resets_at:weeklyLimitReset},
          {window:'7d',used_percent:72,resets_at:iso(60)}
        ]}},
        {...agents[1],cli:'/fixtures/claude',limit:{state:'ok',window:'7d',resets_at:iso(60)}},
        {agent:'cursor',cli:'/fixtures/grok-build'},
        {agent:'antigravity',cli:'/fixtures/agy',paused:true}
      ]}};
      if(url.pathname==='/api/server')return {json:{...fixture,peers:[
        {...fixture.peers[0],age:100,agents:[{agent:'cursor',authenticated:true,limit:{state:'ok',window:'7d',used_percent:0}},{agent:'claude',limit:{state:'ok',window:'7d',resets_at:iso(60)}}]},
        {id:'empty',name:'Без замеров',age:0,agents:[]},
        ...Array.from({length:6},(_,index)=>({id:'limits-'+index,name:'Компьютер '+index,age:0,agents:[
          {agent:'cursor',authenticated:true,limit:{state:'ok',window:'7d'}}
        ]}))
      ]}};
    },true);
    const limits=limitsPage.getByRole('dialog',{name:'Лимиты агентов'});
    const limitsButton=limitsPage.getByRole('button',{name:'Лимиты агентов'});
    await limitsButton.click();
    const plan=limits.getByText('Pro',{exact:true});
    await plan.waitFor();
    assert.equal(await plan.locator('..').textContent(),'Codex, Pro');
    await limits.getByText('Устаревшие данные',{exact:true}).waitFor();
    assert.deepEqual((await limits.locator('.am-agent-limits-percent').allTextContents()).map(x=>x.replace(/\s/g,'')),['5,6%','9,7%','0%']);
    assert.deepEqual(await limits.locator('.am-agent-limits-fill').evaluateAll(nodes=>nodes.map(n=>n.dataset.level)),['good','good','stale']);
    await limits.getByText('Сброс через 3ч 9м',{exact:true}).waitFor();
    await limits.getByText('Сброс через 6д 2ч',{exact:true}).waitFor();
    assert.match(await limits.locator('.am-agent-limits-meta').nth(0).textContent(),/Сброс через 3ч 9м, исп\. 5,6\s?%$/);
    assert.match(await limits.locator('.am-agent-limits-meta').nth(1).textContent(),/Сброс через 6д 2ч, исп\. 9,7\s?%$/);
    assert.match(await limits.locator('.am-agent-limits-meta').last().textContent(),/Нет данных о лимите$/);
    await limits.getByText('Ожидаем новый замер',{exact:true}).waitFor();
    const localLimits=limits.locator('.am-agent-limits-group').filter({has:limitsPage.getByRole('heading',{name:'Мак',exact:true})});
    await localLimits.getByText('Grok Build',{exact:true}).waitFor();
    assert.ok(limitChecks.includes('claude'));
    assert.equal(await limits.getByText('Claude Code',{exact:true}).count(),0);
    assert.equal(await limits.getByText('Google Antigravity',{exact:true}).count(),0);
    const unknownLimits=limits.getByText('Нет данных о лимите',{exact:true}).locator('../..');
    assert.equal(await unknownLimits.count(),7);
    assert.equal(await unknownLimits.locator('.am-agent-limits-track').count(),0);
    assert.equal(await localLimits.locator('.am-agent-limits-track').count(),3);
    assert.equal(await limitsButton.locator('svg > circle.am-usage-ring-track').count(),1);
    assert.ok((await limits.boundingBox()).y<(await limitsButton.boundingBox()).y);
    const limitsHeader=limits.locator('.am-agent-limits-header');
    const limitsContent=limits.locator('#agent-limits-body');
    assert.equal(await limitsHeader.getByText('Использовано',{exact:true}).count(),0);
    assert.equal(await limitsContent.evaluate(node=>getComputedStyle(node).paddingBlockEnd),'8px');
    const limitSpacing=await limitsContent.evaluate(node=>[...node.children].map(group=>{
      const groupStyle=getComputedStyle(group);
      const providers=[...group.querySelectorAll('.am-agent-limits-provider')].map(provider=>{
        const style=getComputedStyle(provider);
        return [style.paddingBlockStart,style.paddingBlockEnd,style.borderBlockStartStyle];
      });
      return {insets:[groupStyle.paddingInlineStart,groupStyle.paddingInlineEnd],outline:groupStyle.borderTopWidth,headingDivider:getComputedStyle(group.firstElementChild).borderBlockEndStyle,providers};
    }));
    assert.ok(limitSpacing.some(group=>group.providers.length>1));
    for(const group of limitSpacing){
      assert.deepEqual(group.insets,['12px','12px']);
      assert.equal(group.outline,'0px');
      assert.equal(group.headingDivider,'none');
      for(const [agent,provider] of group.providers.entries()){
        assert.deepEqual(provider,['8px','10px',agent?'solid':'none']);
      }
    }
    const insets=node=>{const style=getComputedStyle(node);return [style.paddingBlock,style.paddingInline];};
    const limitsInsets=await limitsHeader.evaluate(insets);
    const headerBefore=await limitsHeader.boundingBox();
    assert.ok((await limitsContent.boundingBox()).y>=headerBefore.y+headerBefore.height-1);
    assert.ok(await limitsContent.evaluate(node=>node.scrollHeight>node.clientHeight));
    await limitsContent.evaluate(node=>{node.scrollTop=node.scrollHeight;});
    assert.ok(await limitsContent.evaluate(node=>node.scrollTop>0));
    assert.equal(await limits.evaluate(node=>node.scrollTop),0);
    assert.equal((await limitsHeader.boundingBox()).y,headerBefore.y);
    const limitsFilter=limits.locator('button[aria-controls="limits-computer-menu"]');
    const limitChoices=limits.getByRole('listbox',{name:'Фильтр по компьютеру'});
    await limitsFilter.press('ArrowDown');
    await limitChoices.waitFor();
    await limitsPage.keyboard.press('Escape');
    await limitChoices.waitFor({state:'hidden'});
    assert.equal(await limitsFilter.evaluate(button=>button===document.activeElement),true);
    assert.equal(await limits.isVisible(),true);
    await select(limitsPage,'limits-computer','ПК-1');
    assert.equal(await limits.locator('.am-agent-limits-group').count(),1);
    assert.equal(await limitsContent.evaluate(node=>node.scrollTop),0);
    assert.deepEqual(await limitsContent.evaluate(node=>{
      const body=node.getBoundingClientRect(),card=node.firstElementChild.getBoundingClientRect();
      return {overflowing:node.scrollHeight>node.clientHeight, gutter:getComputedStyle(node).scrollbarGutter, left:card.left-body.left, right:body.right-card.right};
    }),{overflowing:false,gutter:'auto',left:8,right:8},'a single limits card has equal insets and no reserved scrollbar gutter');
    await limits.getByText('Устаревшие данные',{exact:true}).waitFor();
    assert.match(await limitsFilter.getAttribute('aria-label'),/ПК-1/);
    await select(limitsPage,'limits-computer','Без замеров');
    await limits.getByText('Нет включённых агентов с подтверждённым входом.').waitFor();
    await select(limitsPage,'limits-computer','Все компьютеры');
    assert.equal(await limits.locator('.am-agent-limits-group').count(),8);
    assert.ok(await limitsContent.evaluate(node=>node.scrollHeight>node.clientHeight));
    await limitsPage.keyboard.press('Escape');
    await limits.waitFor({state:'hidden'});
    assert.equal(await limitsButton.evaluate(button=>button===document.activeElement),true);
    grokSignedIn=false;
    await limitsButton.click();
    await limits.waitFor();
    await localLimits.getByText('Grok Build',{exact:true}).waitFor({state:'hidden'});
    const outside=await limitsPage.locator('#thread').boundingBox();
    await limitsPage.mouse.click(outside.x+outside.width-20,outside.y+20);
    await limits.waitFor({state:'hidden'});
    await limitsPage.context().close();
    for(const theme of ['light','dark']){
      const page=await open(projects,{width:1200,height:800},theme,undefined,true);
      const machine=card(page,'local').locator('.am-machine-name').first();
      const background=node=>getComputedStyle(node).backgroundColor;
      await machine.hover();
      const rowColor=await machine.evaluate(background);
      assert.match(rowColor,/^rgb\(/);
      await page.locator('#list-toggle').click();
      const archived=page.locator('#task-list .am-archive-task').first();
      await archived.hover();
      await page.waitForFunction(color=>{
        const row=document.querySelector('#task-list .am-archive-task:hover');
        return row && getComputedStyle(row).backgroundColor===color;
      },rowColor);
      const archiveGap=await archived.evaluate(node=>getComputedStyle(node.parentElement).rowGap);
      await page.locator('#stats-open').click();
      const row=page.locator('#stats-top .am-stats-task').first();
      assert.equal(await row.evaluate(node=>getComputedStyle(node.closest('table')).borderSpacing.split(' ').at(-1)),archiveGap);
      await row.locator('td').first().hover();
      for(const cell of await row.locator('td').all()){
        assert.equal(await cell.evaluate(background),rowColor,theme+' statistics');
      }
      await page.mouse.move(0,0);
      await page.keyboard.press('Tab');
      await row.locator('button').focus();
      assert.equal(await row.locator('td').first().evaluate(background),rowColor,theme+' keyboard focus');
      await page.context().close();
    }
    let personal=makeTask('personal','game','claude','Личный чат',0,{keep_open:true,pending_launch:true});
    let replyItems=[{kind:'text',at:iso(0),text:'Сообщение из game'}], shortTasks=[];
    const personalPage=await open([projects[0]],{width:1200,height:800},'dark',url=>{
      if(url.pathname==='/api/window'||url.pathname==='/api/project-activity'){
        return {json:{...reply(url,'game',[projects[0]]),tasks:[personal,...shortTasks]}};
      }
      if(url.pathname==='/api/task'&&url.searchParams.get('id')===personal.id){
        const items=[
          {kind:'task',author:'owner',at:personal.created_at,text:personal.title},
          {kind:'answer',author:'coordinator',at:personal.created_at,text:'Сообщение без имени'},
          {kind:'note',author:'coordinator',sender_agent:'codex',at:personal.created_at,text:'Сообщение агента',state:'delivered'},
          ...replyItems
        ];
        return {json:{task:personal,items}};
      }
      if(url.pathname==='/api/task-archive'){
        personal={...personal,archived:!personal.archived,keep_open:!!personal.archived,archive_version:(personal.archive_version||0)+1};
        return {json:{ok:true}};
      }
    },true);
    const personalThread=personalPage.locator('#thread');
    const status=personalThread.locator('.am-turn-progress');
    await status.getByText('Ждёт запуска',{exact:true}).waitFor();
    assert.equal(await status.evaluate(node=>node.parentElement.className),'am-message-content');
    assert.equal(await status.locator('xpath=ancestor::article').locator('.am-meta').count(),0);
    assert.equal(await personalPage.locator('.am-chat-footer .am-turn-progress').count(),0);
    const outgoing=personalThread.locator('.am-outgoing');
    assert.equal(await outgoing.filter({hasText:'Личный чат'}).locator('.am-meta').count(),0);
    assert.equal(await outgoing.filter({hasText:'Сообщение без имени'}).locator('.am-meta').count(),0);
    assert.equal(await outgoing.filter({hasText:'Сообщение агента'}).locator('.am-meta-author').textContent(),'Codex, координатор с Мак');
    personal={...personal,pending_launch:false};
    replyItems=[];
    await status.getByText('Ожидаем ответ',{exact:true}).waitFor();
    replyItems.push({kind:'thinking_start',title:'fixture',at:iso(0)});
    await status.getByText('Размышляю',{exact:true}).waitFor();
    replyItems.push({kind:'thinking_end',title:'fixture',at:iso(0)});
    await status.getByText('Ожидаем ответ',{exact:true}).waitFor();
    replyItems.push(
      {kind:'tool',title:'Команда',text:'go version',at:iso(0)},
      {kind:'command_end',title:'version',at:iso(0)},
      {kind:'tool',title:'Команда',text:'go env',at:iso(0)},
      {kind:'command_end',title:'env',at:iso(0)},
    );
    const completedGroup=personalThread.locator('.am-tool-group');
    await completedGroup.locator(':scope > summary').getByText('Выполнить команду go',{exact:true}).waitFor();
    await status.waitFor({state:'hidden'});
    replyItems.push({kind:'command_start',title:'fixture',text:'go test ./...',at:iso(0.1)});
    const liveCommand=personalThread.locator('.am-tool-group').filter({has:personalPage.locator('.am-tool-timer')});
    await liveCommand.getByRole('status').getByText('Выполняется go test ./...',{exact:true}).waitFor();
    await status.waitFor({state:'hidden'});
    assert.match(await liveCommand.locator('.am-tool-timer').textContent(),/\d/);
    assert.equal(await personalThread.locator('.am-activity-sweep[role="status"], .am-turn-progress').count(),1);
    await liveCommand.locator(':scope > summary').click();
    await liveCommand.locator('.am-tool summary').last().click();
    await liveCommand.getByText('go test ./...',{exact:true}).waitFor();
    replyItems.push(
      {kind:'tool',title:'Команда',text:'go test ./...',at:iso(0)},
      {kind:'command_end',title:'fixture',at:iso(0)},
    );
    await completedGroup.locator(':scope > summary').getByText('Запустить тесты',{exact:true}).waitFor();
    await status.waitFor({state:'hidden'});
    replyItems=[{kind:'text_delta',run:1,at:iso(0),text:'Первый'}];
    await personalThread.getByText('Первый',{exact:true}).waitFor();
    await status.waitFor({state:'hidden'});
    replyItems.push({kind:'text_delta',run:1,at:iso(0),text:' фрагмент'});
    await personalThread.getByText('Первый фрагмент',{exact:true}).waitFor();
    replyItems.push({kind:'text',run:1,at:iso(0),text:'Первый фрагмент готов'});
    const completeText=personalThread.getByText('Первый фрагмент готов',{exact:true});
    await completeText.waitFor();
    assert.equal(await personalThread.getByText('Первый фрагмент',{exact:true}).count(),0);
    personal={...personal,quiet:{final_at:iso(0)}};
    replyItems.push({kind:'report',run:1,at:iso(0),state:'running',text:'Итоговый ответ'});
    const reportText=personalThread.getByText('Итоговый ответ',{exact:true});
    await reportText.waitFor();
    await status.getByText('Завершает работу',{exact:true}).waitFor();
    const linger=personalThread.getByText('Ответ получен, исполнитель ещё завершает работу',{exact:true});
    assert.equal(await linger.isVisible(),false);
    assert.equal(await personalThread.getByText('Отчёт сохранён без подтверждения запуска').count(),0);
    personal={...personal,quiet:{final_at:iso(2)}};
    await linger.waitFor();
    const shortEnd=new Date(Date.parse(personal.started_at)+12_000).toISOString();
    personal={...personal,state:'done',quiet:null,can_continue:true,finished_at:shortEnd};
    shortTasks=['codex','cursor'].map(agent=>makeTask('short-'+agent,'game',agent,'Короткая задача '+agent,0,{
      state:'done',keep_open:true,started_at:personal.started_at,finished_at:shortEnd
    }));
    replyItems.at(-1).verified=true;
    replyItems.at(-1).state='finished';
    replyItems.at(-1).at=shortEnd;
    const historyStart=Date.parse(personal.started_at);
    const atSecond=seconds=>new Date(historyStart+seconds*1000).toISOString();
    replyItems.splice(-1,0,
      {kind:'thinking_start',title:'brief-thought-before',run:1,at:atSecond(0.1)},
      {kind:'thinking_end',title:'brief-thought-before',run:1,at:atSecond(0.9)},
      {kind:'thinking_start',title:'history-thought',run:1,at:atSecond(1)},
      {kind:'thinking_end',title:'history-thought',run:1,at:atSecond(4),text:'Сверены входные данные.'},
      {kind:'thinking_start',title:'brief-thought-middle',run:1,at:atSecond(4.1)},
      {kind:'thinking_end',title:'brief-thought-middle',run:1,at:atSecond(4.2)},
      {kind:'text',text:'Запущу тесты интерфейса.',run:1,at:atSecond(5)},
      {kind:'command_start',title:'history-command',text:'go test ./internal/localui',run:1,at:atSecond(6)},
      {kind:'tool',title:'Команда',text:'go test ./internal/localui',run:1,at:atSecond(9)},
      {kind:'command_end',title:'history-command',run:1,at:atSecond(9)},
      {kind:'thinking_start',title:'brief-thought-after',run:1,at:atSecond(9.1)},
      {kind:'thinking_end',title:'brief-thought-after',run:1,at:atSecond(10.099)},
      {kind:'text',text:'Итоговый ответ',run:1,at:atSecond(11)},
    );
    await linger.waitFor({state:'hidden'});
    await status.waitFor({state:'hidden'});
    await reportText.waitFor();
    assert.equal(await personalThread.getByText('Задача завершена',{exact:true}).count(),0);
    const history=personalThread.locator('details.am-work-history');
    const summary=history.locator(':scope > summary');
    await summary.getByText('Ход работы 12 с',{exact:true}).waitFor();
    assert.equal(await history.getAttribute('open'),null);
    assert.equal(await personalThread.getByText('Итоговый ответ',{exact:true}).count(),1);
    assert.equal(await history.getByText('Запущу тесты интерфейса.').isVisible(),false);
    assert(await history.evaluate(node=>node.nextElementSibling.matches('.am-disposition')));
    if(output)await personalThread.screenshot({path:path.join(output,'history-collapsed.png')});
    await summary.focus();
    await personalPage.keyboard.press('Enter');
    const thoughtSummary=history.getByText('Сверены входные данные.',{exact:true});
    await thoughtSummary.waitFor();
    assert.equal(await thoughtSummary.evaluate(node=>getComputedStyle(node).marginBlockStart),'8px');
    assert.deepEqual(await history.locator('.am-work-history-steps > *').allTextContents(),[
      'Первый фрагмент готов','Думал 3 с Сверены входные данные.','Запущу тесты интерфейса.','Выполнено go test ./internal/localuiЗапустить тестыgo test ./internal/localui',
    ]);
    await history.locator('.am-tool-group > summary').click();
    await history.getByText('Запустить тесты',{exact:true}).click();
    await history.getByText('go test ./internal/localui',{exact:true}).waitFor();
    if(output)await personalThread.screenshot({path:path.join(output,'history-expanded.png')});
    await personalPage.locator('#list-toggle').click();
    const personalRow=personalPage.locator('#machines .am-sidebar-task').filter({hasText:'Личный чат'});
    const personalArchive=personalPage.locator('#task-list .am-archive-task').filter({hasText:'Личный чат'});
    await personalRow.getByText('Работал 1 мин',{exact:true}).waitFor();
    for(const agent of ['codex','cursor']){
      const row=personalPage.locator('#machines .am-sidebar-task').filter({hasText:'Короткая задача '+agent});
      await row.getByText('Работал 1 мин',{exact:true}).waitFor();
    }
    assert.equal(await personalArchive.count(),0);
    await personalRow.click({button:'right'});
    const personalMenu=personalPage.locator('#device-menu');
    await personalMenu.getByRole('menuitem',{name:'Отправить в архив',exact:true}).click();
    await personalArchive.locator('.am-task-usage').getByText('1 мин',{exact:true}).waitFor();
    assert.equal(await personalRow.count(),0);
    assert.equal(seen.filter(request=>request.path==='/api/task-archive').at(-1).body,
      JSON.stringify({task:personal.id,action:'archive',version:0}));
    await personalArchive.click({button:'right'});
    await personalMenu.getByRole('menuitem',{name:'Восстановить из архива',exact:true}).click();
    await personalRow.waitFor();
    assert.equal(await personalArchive.count(),0);
    await reportText.waitFor();
    await history.getByText('go test ./internal/localui',{exact:true}).waitFor();
    replyItems.push(
      {kind:'answer',author:'owner',run:2,at:atSecond(20),text:'Проверь ещё раз.'},
      {kind:'text_delta',run:2,at:atSecond(21),text:'Повторяю'},
      {kind:'text',title:'commentary',run:2,at:atSecond(22),text:'Повторяю проверку.'},
      {kind:'report',run:2,at:atSecond(24),verified:true,state:'finished',text:'Повторная проверка готова.'},
    );
    personal={...personal,updated_at:atSecond(24),finished_at:atSecond(24)};
    await personalPage.evaluate(()=>window.messengerRefresh());
    const secondSummary=history.locator(':scope > summary').getByText('Ход работы 4 с',{exact:true});
    await secondSummary.waitFor();
    await personalThread.getByText('Повторная проверка готова.',{exact:true}).waitFor();
    assert.equal(await history.count(),2);
    assert.equal(await history.nth(1).getByText('Повторяю проверку.',{exact:true}).isVisible(),false);
    await secondSummary.click();
    await history.nth(1).getByText('Повторяю проверку.',{exact:true}).waitFor();
    await history.first().getByText('go test ./internal/localui',{exact:true}).waitFor();
    await personalPage.context().close();

    let codexTask=makeTask('codex-command-order','game','codex','Порядок команд',1,{keep_open:true});
    const codexCommand='go test ./internal/localui';
    const codexItems=[{kind:'task',author:'owner',at:codexTask.created_at,text:codexTask.title}];
    const codexEvent=(kind,fields={})=>codexItems.push({
      kind,author:'worker',run:1,at:new Date(Date.parse(codexTask.started_at)+codexItems.length*1000).toISOString(),...fields
    });
    codexEvent('command_start',{title:'run-1/item-first',text:codexCommand});
    const codexPage=await open([projects[0]],{width:1200,height:800},'dark',url=>{
      if(url.pathname==='/api/window'||url.pathname==='/api/project-activity'){
        return {json:{...reply(url,'game',[projects[0]]),tasks:[codexTask]}};
      }
      if(url.pathname==='/api/task')return {json:{task:codexTask,items:codexItems}};
    },true,'mac',codexTask.title);
    const codexThread=codexPage.locator('#thread');
    const codexGroups=codexThread.locator('.am-tool-group');
    const firstGroup=codexGroups.first();
    await firstGroup.locator(':scope > summary').click();
    await firstGroup.locator('.am-tool summary').click();
    codexEvent('text_delta',{text:'Проверяю следующие'});
    await codexThread.getByText('Проверяю следующие',{exact:true}).waitFor();
    codexEvent('text',{text:'Проверяю следующие файлы.'});
    codexEvent('tool',{title:'read',text:'go.mod'});
    codexEvent('command_start',{title:'run-1/item-second',text:codexCommand});
    const progressText=codexThread.getByText('Проверяю следующие файлы.',{exact:true});
    await progressText.waitFor();
    const mixedGroup=codexGroups.nth(1);
    await mixedGroup.locator(':scope > summary').click();
    codexEvent('tool',{title:'Команда',text:codexCommand,description:'Проверить следующий набор'});
    codexEvent('command_end',{title:'run-1/item-second'});
    await mixedGroup.locator(':scope > summary').getByText('Проверить следующий набор',{exact:true}).waitFor();
    assert.equal(await mixedGroup.locator('.am-tool-name').getByText('Проверить следующий набор',{exact:true}).isVisible(),true);
    assert.equal(await firstGroup.locator('.am-tool-timer').count(),1);
    // Let a full refresh render the tool row before sending its lifecycle end.
    const taskResponse=()=>codexPage.waitForResponse(response=>new URL(response.url()).pathname==='/api/task');
    const partial=taskResponse();
    codexEvent('tool',{title:'Команда',text:codexCommand,description:'Проверить первый набор'});
    await (await partial).finished();
    await taskResponse();
    assert.equal(await codexThread.getByText('Проверить первый набор',{exact:true}).count(),0);
    assert.equal(await codexThread.locator('.am-tool-group .am-tool').count(),3);
    codexEvent('command_end',{title:'run-1/item-first'});
    await firstGroup.getByText('Выполнено go test ./internal/localui',{exact:true}).waitFor();
    assert.equal(await codexGroups.count(),2);
    assert.equal(await codexThread.locator('.am-tool-group .am-tool').count(),3);
    assert.equal(await firstGroup.getByText('Проверить первый набор',{exact:true}).isVisible(),true);
    assert.equal(await firstGroup.locator('.am-tool[open] pre').innerText(),codexCommand);
    assert.equal(await progressText.isVisible(),true);
    const orderedSteps=(node,length)=>[...node.children].slice(0,length).map(child=>child.matches('.am-tool-group')
      ? [...child.querySelectorAll('.am-tool-name')].map(row=>row.textContent)
      : child.textContent);
    const expectedSteps=[['Проверить первый набор'],'Проверяю следующие файлы.',['Прочитать файл go.mod','Проверить следующий набор']];
    assert.deepEqual(await firstGroup.locator('..').evaluate(orderedSteps,3),expectedSteps);
    codexEvent('text_delta',{text:'Проверка'});
    await codexThread.getByText('Проверка',{exact:true}).waitFor();
    codexEvent('text_delta',{text:' завершена.'});
    const finalText=codexThread.getByText('Проверка завершена.',{exact:true});
    await finalText.waitFor();
    const streamedNode=await finalText.locator('..').elementHandle();
    codexEvent('text',{title:'commentary',text:'Проверка завершена.'});
    await codexThread.locator('[data-streaming]').waitFor({state:'detached'});
    assert.equal(await codexThread.locator('.am-turn-progress').count(),0);
    codexEvent('report',{text:'Проверка завершена.',state:'running'});
    await codexThread.locator('.am-disposition').getByText('Проверка завершена.',{exact:true}).waitFor();
    assert.equal(await finalText.count(),1);
    assert(await streamedNode.evaluate(node=>node.isConnected&&node.matches('.am-disposition')));
    codexItems.pop();
    await codexThread.locator('.am-disposition').waitFor({state:'detached'});
    codexEvent('report',{text:'Проверка завершена. **Итого**: *оба* набора проверены командой `go test`.',state:'running',
      images:[{id:'fixture-result',name:'result.png'}]});
    const report=codexThread.locator('.am-disposition');
    await report.locator('strong').filter({hasText:'Итого'}).waitFor();
    assert.equal(await report.locator('em').innerText(),'оба');
    assert.equal(await report.locator('code').innerText(),'go test');
    assert.equal(await finalText.count(),0,'a revised pending report replaces the stream');
    assert(await streamedNode.evaluate(node=>node.isConnected&&node.matches('.am-disposition')));
    await report.locator('..').locator('img[alt="result.png"]').waitFor({state:'attached'});
    codexItems.at(-2).title='final_answer';
    codexItems.at(-1).text='**Итог проверки изменён.**';
    await report.locator('strong').filter({hasText:'Итог проверки изменён.'}).waitFor();
    assert(await streamedNode.evaluate(node=>node.isConnected&&node.matches('.am-disposition')));
    const pendingReport=codexItems.at(-1);
    pendingReport.state='finished';
    pendingReport.verified=true;
    codexTask={...codexTask,state:'done',finished_at:pendingReport.at};
    const codexHistory=codexThread.locator('.am-work-history');
    await codexHistory.waitFor();
    assert.equal(await finalText.count(),0);
    assert(await streamedNode.evaluate(node=>node.isConnected));
    assert.equal(await codexHistory.getAttribute('open'),null);
    await codexHistory.locator(':scope > summary').click();
    assert.deepEqual(await codexHistory.locator('.am-work-history-steps').evaluate(orderedSteps),expectedSteps);
    assert.equal(await firstGroup.locator('.am-tool[open] pre').innerText(),codexCommand);
    assert.equal(await mixedGroup.getAttribute('open'),'');
    assert.equal(await progressText.isVisible(),true);
    assert.equal(await report.isVisible(),true);
    await codexPage.addInitScript(()=>{
      window.fixtureReplayedFragments=0;
      const animate=Element.prototype.animate;
      Element.prototype.animate=function(...args){
        if(this.classList.contains('am-live-text'))window.fixtureReplayedFragments++;
        return animate.apply(this,args);
      };
    });
    await codexPage.reload();
    await report.waitFor();
    assert.equal(await codexPage.evaluate(()=>window.fixtureReplayedFragments),0);
    assert.equal(await codexThread.locator('.am-disposition').count(),1);
    await codexPage.context().close();

    const cursor = makeTask('cursor-activity','game','cursor','Проверь состояние проекта',0,{
      keep_open:true,ran_model:'composer-2.5[effort=medium]',
    });
    const cursorItems = [{kind:'task',author:'owner',at:cursor.created_at,text:cursor.title}];
    let replyToNote;
    const cursorPage = await open([projects[0]],{width:1060,height:790},'dark',url=>{
      if(url.pathname==='/api/window'||url.pathname==='/api/project-activity'){
        return {json:{...reply(url,'game',[projects[0]]),tasks:[cursor]}};
      }
      if(url.pathname==='/api/task')return {json:{task:cursor,items:cursorItems}};
      if(url.pathname==='/api/task-note')return new Promise(resolve=>{replyToNote=resolve;});
    },true,'mac',cursor.title);
    await cursorPage.emulateMedia({reducedMotion:'no-preference'});
    await cursorPage.evaluate(()=>{
      const animate=Element.prototype.animate;
      window.fixtureCommandEnters=[];
      window.fixtureMessageEnters=[];
      window.fixtureStreamEnters=[];
      new MutationObserver(records=>{
        for(const record of records){
          for(const node of record.addedNodes){
            if(!node.matches?.('.am-live-text'))continue;
            const pending=node.querySelector('.am-live-text-pending');
            if(pending)window.fixtureStreamEnters.push({
              text:node.textContent,
              prefix:node.firstChild.textContent,
              pendingOpacity:getComputedStyle(pending).opacity,
            });
          }
        }
      }).observe(document.querySelector('#thread'),{childList:true,subtree:true});
      Element.prototype.animate=function(frames,options){
        if(frames[0]?.clipPath)window.fixtureCommandEnters.push(this.textContent);
        if(this.matches('[data-feed-key^="outgoing-"]'))window.fixtureMessageEnters.push(this.querySelector('.am-rich').textContent);
        return animate.call(this,frames,options);
      };
    });
    const cursorThread = cursorPage.locator('#thread');
    const cursorPhase = cursorThread.locator('.am-turn-progress');
    const commands = cursorThread.locator('.am-tool-group');
    const commandHeading = commands.locator(':scope > summary');
    const cursorEvent = (kind, fields={}) => cursorItems.push({kind,at:iso(0),run:1,...fields});
    const capture = async name => {
      if(output)await cursorPage.locator('.am-chat').screenshot({path:path.join(output,name+'.png'),animations:'disabled'});
    };
    await cursorPhase.getByText('Ожидаем ответ',{exact:true}).waitFor();
    const indicator=cursorPhase.locator('.am-activity-sweep');
    await indicator.waitFor();
    assert.equal(await indicator.evaluate(node=>getComputedStyle(node).animationName),'am-activity-sweep');
    await capture('cursor-01-waiting');
    cursorEvent('text',{text:'Сверю текущую ревизию и состояние рабочей копии.'});
    cursorEvent('command_start',{title:'revision'});
    await commands.getByRole('status').waitFor();
    await cursorPhase.waitFor({state:'hidden'});
    const headingY = await commands.evaluate(box=>box.getBoundingClientRect().y);
    cursorEvent('thinking_start',{title:'thinking'});
    cursorEvent('tool',{title:'Команда',text:'git log -1 --oneline',description:'Сверить последнюю ревизию'});
    await commandHeading.click();
    await commands.getByText('Сверить последнюю ревизию',{exact:true}).waitFor();
    await commands.getByRole('status').waitFor();
    await cursorPhase.waitFor({state:'hidden'});
    assert.equal(await cursorThread.locator('.am-activity-sweep[role="status"], .am-turn-progress').count(),1,'one status for the active turn');
    await cursorPage.evaluate(()=>{
      window.fixtureGroup=document.querySelector('.am-tool-group');
    });
    assert.equal(await commandHeading.evaluate(box=>box.getBoundingClientRect().y),headingY);
    await capture('cursor-02-command-running');

    cursorEvent('command_end',{title:'revision'});
    await commandHeading.getByText('Выполнено git log -1 --oneline',{exact:true}).waitFor();
    assert.equal(await commands.getByText('Сверить последнюю ревизию',{exact:true}).count(),1);
    await cursorPhase.getByText('Размышляю',{exact:true}).waitFor();
    const mark=cursorPhase.locator('.am-activity-mark');
    await cursorPage.evaluate(async()=>{
      const image=new Image();
      image.src='/activity-mark.png';
      await image.decode();
    });
    assert.deepEqual(await mark.evaluate(node=>{
      const style=getComputedStyle(node);
      return [node===node.parentElement.firstElementChild,style.width,style.animationName,node.getAttribute('aria-hidden')];
    }),[true,'16px','am-spin','true']);
    assert.equal(await commandHeading.evaluate(box=>box.getBoundingClientRect().y),headingY);
    assert.equal(await commands.getAttribute('open'),'');
    await capture('cursor-03-thinking');
    await cursorPage.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await indicator.evaluate(node=>getComputedStyle(node).animationName),'none');
    assert.equal(await mark.evaluate(node=>getComputedStyle(node).animationName),'none');

    await cursorPage.emulateMedia({reducedMotion:'no-preference'});
    cursorEvent('thinking_end',{title:'thinking'});
    cursorEvent('command_start',{title:'status'});
    const longCommand='git status --short --branch --untracked-files=all';
    cursorEvent('tool',{title:'Команда',text:longCommand,description:'Проверить рабочую копию'});
    await commands.getByText('Проверить рабочую копию',{exact:true}).waitFor();
    await commands.getByRole('status').waitFor();
    await cursorPhase.waitFor({state:'hidden'});
    assert.equal(await commandHeading.evaluate(box=>box.getBoundingClientRect().y),headingY);
    assert.equal(await commands.getAttribute('open'),'');
    await commandHeading.getByText('Выполняется git status --short --branch --untracked-files=all',{exact:true}).waitFor();
    await commands.getByText('Проверить рабочую копию',{exact:true}).click();
    await commands.getByText(longCommand,{exact:true}).waitFor();
    await cursorPage.waitForFunction(()=>window.fixtureCommandEnters.length===2);
    assert.deepEqual(await cursorPage.evaluate(()=>window.fixtureCommandEnters),['Проверить рабочую копию',longCommand]);
    await capture('cursor-04-next-command');

    cursorEvent('text_delta',{text:'Ревизия подтверждена.'});
    await cursorThread.getByText('Ревизия подтверждена.',{exact:true}).waitFor();
    await cursorPage.evaluate(()=>{
      window.fixtureParagraph=[...document.querySelectorAll('.am-rich p')].find(p=>p.textContent==='Ревизия подтверждена.');
    });
    assert.equal(await commands.locator('.am-tool-timer').count(),1,'an active command keeps its timer when text arrives');
    cursorEvent('command_end',{title:'status'});
    cursorEvent('text_delta',{text:' Рабочая копия чистая.'});
    await cursorThread.getByText('Ревизия подтверждена. Рабочая копия чистая.',{exact:true}).waitFor();
    await cursorThread.locator('.am-live-text').waitFor({state:'detached'});
    const streamEnters=await cursorPage.evaluate(()=>window.fixtureStreamEnters);
    assert.deepEqual(streamEnters.map(frame=>frame.text),['Ревизия подтверждена.',' Рабочая копия чистая.']);
    for(const frame of streamEnters){
      assert.ok(frame.prefix.length>0&&frame.prefix.length<frame.text.length);
      assert.ok(frame.text.startsWith(frame.prefix));
      assert.equal(frame.pendingOpacity,'0');
    }
    await cursorPhase.waitFor({state:'hidden'});
    await commandHeading.getByText('Выполнено 2 команды',{exact:true}).waitFor();
    assert.equal(await commandHeading.evaluate(box=>box.getBoundingClientRect().y),headingY);
    assert(await cursorPage.evaluate(()=>{
      return document.querySelector('.am-tool-group')===window.fixtureGroup&&
        window.fixtureGroup.open&&window.fixtureParagraph.isConnected&&
        window.fixtureParagraph.textContent==='Ревизия подтверждена. Рабочая копия чистая.';
    }),'command disclosure and the streamed text keep their elements');
    assert.deepEqual(await cursorPage.evaluate(()=>window.fixtureCommandEnters),['Проверить рабочую копию',longCommand]);
    await capture('cursor-05-writing');

    const finishedReply='Ревизия подтверждена. Рабочая копия чистая. Проверка завершена.';
    await cursorPage.emulateMedia({reducedMotion:'reduce'});
    cursorEvent('text_delta',{text:' Проверка завершена.'});
    await cursorThread.getByText(finishedReply,{exact:true}).waitFor();
    assert.equal(await cursorPage.evaluate(()=>window.fixtureStreamEnters.length),2);
    await cursorPage.emulateMedia({reducedMotion:'no-preference'});
    cursorEvent('text',{text:finishedReply});
    cursor.state='done';
    await cursorPhase.waitFor({state:'hidden'});
    await cursorThread.getByText(finishedReply,{exact:true}).waitFor();
    assert(await cursorPage.evaluate(()=>window.fixtureParagraph.isConnected&&window.fixtureParagraph.textContent.endsWith('Проверка завершена.')));
    assert.equal(await commands.getAttribute('open'),'');
    assert.equal(await commandHeading.evaluate(box=>box.getBoundingClientRect().y),headingY);
    await capture('cursor-06-finished');

    cursor.state='running';
    cursorEvent('text',{text:'Строка для проверки прокрутки. '.repeat(300)});
    await cursorThread.getByText('Строка для проверки прокрутки.',{exact:false}).waitFor();
    await cursorPhase.waitFor({state:'hidden'});
    const composer=cursorPage.locator('#answer-text');
    const send=cursorPage.locator('#answer-send');
    const sending=cursorPage.locator('#answer-sending');
    const replyText='Продолжай проверку.';
    await composer.fill(replyText);
    await cursorThread.evaluate(node=>{node.scrollTop=100;});
    const position=()=>cursorPage.evaluate(()=>{
      const thread=document.querySelector('#thread');
      const field=document.querySelector('#compose .am-compose-field').getBoundingClientRect();
      return [thread.scrollTop,field.y,field.height];
    });
    const before=await position();
    assert.equal(before[0],100);
    await cursorPage.evaluate(()=>{
      window.fixtureFeedMutations=0;
      new MutationObserver(records=>{window.fixtureFeedMutations+=records.length;})
        .observe(document.querySelector('#thread'),{childList:true,subtree:true});
    });
    const post=cursorPage.waitForRequest(req=>new URL(req.url()).pathname==='/api/task-note');
    await composer.press('Enter');
    assert.equal((await post).postDataJSON().text,replyText);
    await sending.getByText('Отправляем сообщение…',{exact:true}).waitFor();
    assert(await send.isDisabled());
    assert.deepEqual(await position(),before,'pending delivery leaves the composer and reading position in place');
    assert.equal(await cursorPage.evaluate(()=>window.fixtureFeedMutations),0,'submitting does not redraw the transcript');
    await capture('cursor-07-send-pending');
    replyToNote({status:400,json:{error:'Проверка отказа'}});
    await sending.getByText('Отправляем сообщение…',{exact:true}).waitFor({state:'hidden'});
    assert.equal(await composer.inputValue(),replyText,'a refused send keeps the draft');
    assert(await send.isEnabled());
    const retry=cursorPage.waitForRequest(req=>new URL(req.url()).pathname==='/api/task-note');
    await composer.press('Enter');
    await retry;
    await sending.getByText('Отправляем сообщение…',{exact:true}).waitFor();
    cursorEvent('note',{text:replyText,author:'owner',state:'sent'});
    replyToNote({json:{ok:true}});
    await cursorThread.getByText(replyText,{exact:true}).waitFor({state:'attached'});
    await cursorPage.waitForFunction(()=>document.querySelector('#answer-text').value==='');
    assert.equal((await position())[0],before[0],'a new message does not pull a reader to the bottom');
    assert.deepEqual(await cursorPage.evaluate(()=>window.fixtureMessageEnters),[replyText],'only the newly confirmed message fades in');
    const sentMessage=cursorThread.locator('[data-feed-key^="outgoing-"]').filter({hasText:replyText});
    await sentMessage.evaluate(node=>{window.fixtureOutgoing=node.querySelector('.am-outgoing');});
    const deliveryFailure=sentMessage.getByText('Не передано исполнителю',{exact:true});
    cursorItems.at(-1).state='undelivered';
    await deliveryFailure.waitFor({state:'attached'});
    assert(await sentMessage.evaluate(node=>node.contains(window.fixtureOutgoing)&&
      !node.querySelector('time')&&node.querySelector('.am-message-actions button')),
      'a pending delivery status keeps the existing bubble and offers Copy without a timestamp');
    cursorItems.at(-1).state='delivered';
    await deliveryFailure.waitFor({state:'detached'});
    assert(await sentMessage.evaluate(node=>node.contains(window.fixtureOutgoing)&&
      node.querySelector('.am-message-actions time')&&node.querySelector('.am-message-actions button')),
      'delivery updates preserve the bubble, timestamp and copy action');
    assert.deepEqual(await cursorPage.evaluate(()=>window.fixtureMessageEnters),[replyText]);
    await cursorPage.context().close();

    const lookup=makeTask('exploration-counts','game','codex','Проверить навигацию',1,{keep_open:true});
    const lookupItems=[{kind:'task',author:'owner',at:lookup.created_at,text:lookup.title}];
    const lookupPage=await open([projects[0]],{width:1060,height:790},'dark',url=>{
      if(url.pathname==='/api/window'||url.pathname==='/api/project-activity'){
        return {json:{...reply(url,'game',[projects[0]]),tasks:[lookup]}};
      }
      if(url.pathname==='/api/task')return {json:{task:lookup,items:lookupItems}};
    },true,'mac',lookup.title);
    const lookupEvent=(kind,fields)=>lookupItems.push({kind,run:1,at:iso(0),...fields});
    const lookupThread=lookupPage.locator('#thread');
    const activeLookup=lookupThread.locator('.am-tool-group').first();
    const lookupHeading=activeLookup.locator(':scope > summary');
    lookupEvent('tool',{title:'Read',text:'navigation_test.go'});
    lookupEvent('command_start',{title:'lookup-command',text:'rg TestNavigation'});
    lookupEvent('tool',{title:'Команда',text:'rg TestNavigation'});
    await lookupHeading.getByText('Выполняется rg TestNavigation',{exact:true}).waitFor();
    lookupEvent('command_end',{title:'lookup-command'});
    await lookupHeading.getByText('Найти упоминания TestNavigation',{exact:true}).waitFor();
    await lookupHeading.click();
    await activeLookup.locator('.am-tool-name').getByText('Найти упоминания TestNavigation',{exact:true}).waitFor();
    for(const file of ['project.go','task.go'])lookupEvent('tool',{title:'Read',text:file});
    for(const query of ['Selection','UpdateTasks','SwitchProject','OpenTask','ProjectChanged']){
      lookupEvent('tool',{title:'Grep',text:query});
    }
    await lookupHeading.getByText('Поиск по запросу ProjectChanged',{exact:true}).waitFor();
    assert.equal(await activeLookup.getAttribute('open'),'');
    assert.equal(await activeLookup.locator(':scope > .am-tool-group-steps > .am-tool').count(),9);
    lookupEvent('text',{text:'Найдено место для исправления.'});
    lookupEvent('tool',{title:'Read',text:'project.go'});
    lookupEvent('tool',{title:'Edit',text:'project.go'});
    await lookupThread.locator('.am-tool-group > summary').getByText('Изменить файл project.go',{exact:true}).waitFor();
    lookupEvent('report',{text:'Проверка завершена.',verified:true,state:'finished'});
    lookup.state='done';
    await lookupThread.getByText('Проверка завершена.',{exact:true}).waitFor();
    const lookupHistory=lookupThread.locator('.am-work-history');
    assert.equal(await lookupHistory.getAttribute('open'),null);
    await lookupHistory.locator(':scope > summary').click();
    await lookupHistory.getByText('3 файла, 6 поисков',{exact:true}).waitFor();
    await lookupHistory.getByText('Найти упоминания TestNavigation',{exact:true}).waitFor();
    await lookupPage.context().close();

    const hold=()=>{let release;const response=new Promise(resolve=>{release=resolve;});return {response,release};};
    const sameFeed=hold(),otherWindow=hold(),otherFeed=hold();
    let ownerQuestion,remoteLost=false;
    const preview=await open(projects,{width:1100,height:706},'dark',(url,p)=>{
      if(url.pathname==='/api/machine-order')return {json:{ok:true}};
      if(url.pathname==='/api/task-answer')return {json:{ok:true}};
      if(p==='tools'&&url.pathname==='/api/window'&&ownerQuestion){
        const window=reply(url,p,projects);
        return {json:{...window,tasks:window.tasks.map(task=>{
          if(task.id==='tools-1')return {...task,owner_question:ownerQuestion};
          if(task.id==='tools-2')return {...task,remote:{...task.remote,lost:remoteLost}};
          return task;
        })}};
      }
      if(url.pathname==='/api/window'&&p==='tools')return otherWindow.response;
      if(url.pathname!=='/api/task')return;
      if(url.searchParams.get('id')==='game-4'){
        const initial=reply(url,p,projects);
        initial.items.push({kind:'tool',title:'Bash',description:'Проверить изменения в макете',text:'git diff --stat',at:initial.items.at(-1).at});
        initial.items.push({kind:'report',author:'worker',verified:true,text:'Проверка завершена',at:initial.items.at(-1).at});
        return {json:{...initial,task:{...initial.task,quiet:{live_tokens:342000},context_window:{used_tokens:212000,capacity_tokens:238000}}}};
      }
      if(url.searchParams.get('id')==='game-1')return sameFeed.response;
      if(url.searchParams.get('id')==='tools-1')return otherFeed.response;
    },true,'mac','Проверка завершена');
    const thread=preview.locator('#thread'),chatDate=preview.locator('#conversation-date');
    const sameDate=tasks.game.find(t=>t.id==='game-1').created_at;
    const otherDate=tasks.tools.find(t=>t.id==='tools-1').created_at;
    await preview.locator('#task-head').getByRole('tab',{name:'Параллельная задача',exact:true}).waitFor();
    await preview.locator('#task-head').getByRole('button',{name:'Закрыть вкладку Параллельная задача',exact:true}).waitFor();
    assert.equal(await chatDate.evaluate(node=>getComputedStyle(node).alignSelf),'center');
    assert.equal(await thread.locator('.am-outgoing .am-message-content').first().evaluate(node=>getComputedStyle(node).padding),'12px');
    const reportStatus=thread.locator('.am-chat-status').filter({hasText:'Отчёт отправлен координатору'});
    await reportStatus.waitFor();
    assert.equal(await reportStatus.locator('time').count(),0);
    assert.match(await reportStatus.getAttribute('title'),/\d{2}:\d{2}/);
    await thread.locator('.am-work-history > summary').click();
    const standalone=thread.locator('.am-work-history-steps > .am-tool');
    assert.deepEqual(await standalone.evaluate(node=>{
      const style=getComputedStyle(node),label=node.querySelector('.am-action-label');
      const icon=label.querySelector('svg').getBoundingClientRect(),text=label.querySelector('.am-tool-name');
      const firstLineCenter=text.getBoundingClientRect().top+parseFloat(getComputedStyle(text).lineHeight)/2;
      return [style.marginBlockStart,style.marginBlockEnd,icon.top+icon.height/2-firstLineCenter];
    }),['16px','16px',0]);
    const closingGap=await reportStatus.evaluate(n=>n.getBoundingClientRect().top-n.previousElementSibling.getBoundingClientRect().bottom);
    assert.equal(closingGap,await standalone.evaluate(n=>parseFloat(getComputedStyle(n).marginBlockStart)));
    await standalone.locator('summary').click();
    assert.equal(await standalone.locator('pre').textContent(),'git diff --stat');
    assert.equal(await standalone.locator('pre .am-syntax-name').textContent(),'git');
    assert.equal(await standalone.locator('pre .am-syntax-literal').textContent(),'--stat');
    await standalone.locator('summary').click();
    const tokenCount=preview.locator('#answer-tokens');
    const answerField=preview.locator('#compose .am-compose-field');
    const composerBottom=()=>answerField.evaluate(field=>field.getBoundingClientRect().bottom);
    await tokenCount.waitFor();
    assert((await tokenCount.boundingBox()).y>(await answerField.boundingBox()).y);
    const contextProgress=tokenCount.locator('circle#answer-context-progress');
    await contextProgress.waitFor();
    const [drawn,track]=(await contextProgress.getAttribute('stroke-dasharray')).split(' ').map(Number);
    assert.equal(track,100);
    assert(Math.abs(drawn-212/238*100)<0.01);
    const measureRing=icon=>icon.evaluate(svg=>{
      const {width,height}=svg.getBoundingClientRect();
      const track=svg.querySelector('.am-usage-ring-track');
      const style=getComputedStyle(track);
      return [width,height,track.getAttribute('r'),style.strokeWidth,style.strokeLinecap];
    });
    const sidebarRing=preview.locator('#limits-open svg');
    assert.deepEqual(await measureRing(sidebarRing),await measureRing(tokenCount.locator('svg')));
    assert.equal(await sidebarRing.locator('circle').count(),1);
    assert.equal(await sidebarRing.locator('circle').evaluate(circle=>{
      const style=getComputedStyle(circle);
      return style.stroke===style.color&&style.opacity==='1';
    }),true);
    await tokenCount.click();
    const tokenMenu=preview.locator('#answer-token-menu');
    await tokenMenu.waitFor();
    assert.deepEqual(await tokenMenu.evaluate(insets),limitsInsets);
    assert.deepEqual(await tokenMenu.locator('p:visible').allTextContents(),[
      'Контекстное окно 89\u00a0% заполнено',
      '212 тыс. / 238 тыс. токенов'
    ]);
    await preview.keyboard.press('Escape');
    await tokenMenu.waitFor({state:'hidden'});
    assert.equal(await tokenCount.evaluate(node=>node===document.activeElement),true);
    assert.match(await preview.locator('#answer-context .am-select-value').textContent(),/Sol 6\.2 Medium/);
    const initialComposerBottom=await composerBottom();
    const localHeader=card(preview,'local').locator('.am-sidebar-disclosure[draggable=true]');
    const peerHeader=card(preview,'pc1').locator('.am-sidebar-disclosure[draggable=true]');
    const order=()=>preview.locator('#machines > .am-machine-card').evaluateAll(cards=>cards.map(card=>card.dataset.machineOrder));
    const padding=target=>target.evaluate(node=>[getComputedStyle(node).paddingBlockStart,getComputedStyle(node).paddingBlockEnd]);
    const sidebarTask=title=>preview.locator('#machines .am-sidebar-task').filter({hasText:title});
    const expectOpening=async(title,previousMessage)=>{
      await preview.getByRole('tab',{name:title,exact:true}).waitFor();
      await preview.locator('.am-chat-body > .am-pane-loading .am-activity-mark').waitFor();
      assert.equal(await chatDate.count(),0);
      assert.equal(await previousMessage.isVisible(),false);
      assert.equal(await thread.getAttribute('aria-busy'),'true');
      assert.equal(await preview.locator('#compose').isVisible(),false);
    };
    try{
      await preview.evaluate(()=>{
        document.addEventListener('dragover',()=>{
          const target=document.querySelector('[data-drop-edge]');
          if(target){
            const line=getComputedStyle(target,'::after');
            window.machineDropLine={edge:target.dataset.dropEdge,height:line.height,color:line.backgroundColor};
          }
        });
        const setDragImage=DataTransfer.prototype.setDragImage;
        DataTransfer.prototype.setDragImage=function(node,x,y){
          const canvas=document.createElement('canvas').getContext('2d');
          canvas.fillStyle=getComputedStyle(node).backgroundColor;
          canvas.fillRect(0,0,1,1);
          window.machineDragImage={
            head:node.matches('.am-machine-name.am-machine-drag-image'),
            name:node.querySelector('.am-machine-label')?.textContent,
            icon:!!node.querySelector('.am-machine-presence svg'),
            version:node.querySelector('.am-machine-version')?.textContent,
            alpha:canvas.getImageData(0,0,1,1).data[3],
          };
          return setDragImage.call(this,node,x,y);
        };
      });
      const requestOrder=preview.waitForRequest(req=>req.method()==='POST'&&new URL(req.url()).pathname==='/api/machine-order');
      await peerHeader.dragTo(localHeader,{sourcePosition:{x:40,y:12},targetPosition:{x:40,y:4}});
      assert.deepEqual(await preview.evaluate(()=>window.machineDragImage),{head:true,name:'ПК-1',icon:true,version:undefined,alpha:102});
      assert.deepEqual(await preview.evaluate(()=>window.machineDropLine),{edge:'before',height:'2px',color:'rgb(142, 173, 210)'});
      assert.equal(await preview.locator('.am-machine-drag-image').count(),0);
      assert.deepEqual((await requestOrder).postDataJSON().order.slice(0,2),['pc1','local']);
      assert.deepEqual((await order()).slice(0,2),['pc1','local']);
      await peerHeader.press('Alt+ArrowDown');
      assert.deepEqual((await order()).slice(0,2),['local','pc1']);
      assert.equal(await peerHeader.evaluate(node=>node===document.activeElement),true);
      assert.deepEqual(await padding(card(preview,'pc1').locator('.am-machine-name')),['4px','4px']);
      assert.deepEqual(await padding(sidebarTask('Проверка навигации')),['4px','4px']);
      await sidebarTask('Экран настроек').click();
      await expectOpening('Экран настроек',thread.getByText('Проверка завершена',{exact:true}));
      sameFeed.release();
      await preview.locator('#answer-tokens[data-task="game-1"]').waitFor();
      await contextProgress.waitFor({state:'hidden'});
      await tokenCount.click();
      assert.equal(await tokenMenu.locator('#answer-context-summary').textContent(),'Контекстное окно нет данных');
      await preview.keyboard.press('Escape');
      assert.equal(await composerBottom(),initialComposerBottom);
      await preview.locator('#conversation-date[datetime="'+sameDate+'"]').waitFor();
      await sidebarTask('Экспорт отчёта').click();
      await expectOpening('Экспорт отчёта',chat(preview,'game'));
      const requestedFeed=preview.waitForRequest(req=>new URL(req.url()).searchParams.get('id')==='tools-1');
      otherWindow.release();
      await requestedFeed;
      await expectOpening('Экспорт отчёта',chat(preview,'game'));
      otherFeed.release();
      await chat(preview,'tools').waitFor();
      assert.equal(await chatDate.getAttribute('datetime'),otherDate);
      assert.equal(await thread.getAttribute('aria-busy'),'false');
      assert.equal(await preview.locator('#compose').evaluate(node=>node.inert),false);
      const answer=preview.locator('#answer-text'),send=preview.locator('#answer-send');
      assert.deepEqual(await preview.locator('#thread .am-meta .am-provider-icon svg').evaluateAll(icons=>icons.map(icon=>{
        const {width,height}=icon.getBoundingClientRect();
        return [width,height];
      })),[[16,16]]);
      for(const width of [1100,1800]){
        await preview.setViewportSize({width,height:770});
        await preview.waitForFunction(()=>{
          const feed=document.getElementById('thread');
          const footer=document.querySelector('.am-chat-footer');
          const pane=feed.getBoundingClientRect(),field=footer.getBoundingClientRect();
          const style=getComputedStyle(feed);
          return Math.abs(field.left-pane.left-parseFloat(style.paddingLeft))<1
            && Math.abs(field.right-pane.right+parseFloat(style.paddingRight)+feed.offsetWidth-feed.clientWidth)<1
            && Math.abs(field.width-Math.min(760,pane.width-48))<1
            && Math.abs(field.left-pane.left-(pane.right-field.right))<1;
        });
      }
      await answer.fill('Оставь оба формата');
      assert.equal(await send.isDisabled(),true);
      ownerQuestion={id:'question-1',text:'Какой формат оставить?'};
      await preview.waitForFunction(()=>!document.getElementById('answer-send').disabled);
      assert.equal(await answer.inputValue(),'Оставь оба формата');
      const submitted=preview.waitForRequest(req=>new URL(req.url()).pathname==='/api/task-answer');
      await send.click();
      const {task,question,text}=(await submitted).postDataJSON();
      assert.deepEqual([task,question,text],['tools-1','question-1','Оставь оба формата']);
      await preview.waitForFunction(()=>document.getElementById('answer-text').value==='');
      await sidebarTask('Проверка файлов').click();
      await preview.locator('#compose[data-task="tools-2"]').waitFor();
      await answer.fill('Черновик для удалённого компьютера');
      assert.equal(await send.isEnabled(),true);
      const lostBar=preview.locator('#lost-bar');
      const replyComposer=preview.locator('#compose');
      const composerInset=()=>replyComposer.evaluate(node=>getComputedStyle(node).paddingBlockStart);
      assert.equal(await composerInset(),'0px');
      remoteLost=true;
      await lostBar.waitFor();
      assert.equal(await composerInset(),'12px');
      const banner=await lostBar.boundingBox();
      const field=await replyComposer.locator('.am-compose-field').boundingBox();
      assert(field.y-banner.y-banner.height>=12,'The connection warning must clear the input field');
      assert.equal(await send.isDisabled(),true);
      await answer.fill('Изменённый черновик без связи');
      remoteLost=false;
      await lostBar.waitFor({state:'hidden'});
      assert.equal(await composerInset(),'0px');
      assert.equal(await send.isEnabled(),true);
      assert.equal(await answer.inputValue(),'Изменённый черновик без связи');
    }finally{sameFeed.release();otherWindow.release();otherFeed.release();await preview.close();}

    const directTask=makeTask('owner-task','tools','codex','Новая задача в окне',0,{remote:pc1});
    const directReplyAt=iso(24*60+5);
    const directReply='Настройки сохранены\n\nПроверен **размер окна**.';
    const verticalCenter=locator=>locator.evaluate(node=>{
      const {top,height}=node.getBoundingClientRect();
      return top+height/2;
    });
    const expectCentered=async(text,control)=>{
      assert(Math.abs(await verticalCenter(text)-await verticalCenter(control))<1);
    };
    const queued=makeTask('queued-task','tools','codex','Следующая проверка',1,{started_at:null,pending_launch:true,worker_observed:false,remote:pc1});
    const justStarted=new Date().toISOString();
    const pendingUpdate=await open(projects,{width:1150,height:770},'dark',(url,p)=>{
      if(url.pathname==='/api/window')return {json:{...reply(url,p,projects),pending_update:'queued',pending_update_id:'upd-local'}};
    },true);
    try{
      const footerCancel=pendingUpdate.locator('.am-side-footer').getByRole('button',{name:'Отменить обновление'});
      await footerCancel.waitFor();
      assert.equal(await footerCancel.getAttribute('data-request'),'upd-local');
      const cancelAppearance=button=>button.evaluate(async node=>{
        await Promise.all(node.getAnimations().map(animation=>animation.finished));
        const style=getComputedStyle(node);
        return [style.width,style.height,style.borderRadius,style.backgroundColor];
      });
      const settingsButton=pendingUpdate.locator('#settings-open');
      await settingsButton.hover();
      const settingsAppearance=await cancelAppearance(settingsButton);
      await footerCancel.hover();
      assert.deepEqual(await cancelAppearance(footerCancel),settingsAppearance);
      await settingsButton.click();
      await pendingUpdate.locator('#settings-menu-open').click();
      await pendingUpdate.locator('#settings-dialog [data-tab=server]').click();
      assert.equal(await pendingUpdate.locator('#network-roster').count(),0);
    }finally{await pendingUpdate.close();}
    let toolArchiveState='',toolArchiveVersion=0,pendingPick,pendingStart,pendingFirstFeed,toolsAntigravity=false;
    const archiveChanges=[];
    let draftHostsNetwork=false;
    const editableProjects=projects.map(project=>({...project}));
    const draftPage=await open(projects,{width:1150,height:770},'dark',async(url,p)=>{
      if(p==='game'&&url.pathname==='/api/window'){
        const window=reply(url,p,editableProjects);
        return {json:{...window,folder:projects[0].folder,history_paged:true,history_next:!url.searchParams.get('agent')?'game-page':'',tasks:window.tasks.map(t=>({...t,full_access:!t.remote,started_at:t.id==='game-1'?justStarted:t.started_at}))}};
      }
      if(p==='tools'&&['/api/window','/api/project-activity'].includes(url.pathname)){
        const showCodex=!url.searchParams.get('agent')||url.searchParams.get('agent')==='codex';
        const report={...toolDone,archived:toolArchiveState==='archived',archive_version:toolArchiveVersion};
        return {json:{...reply(url,p,editableProjects),project_title:editableProjects[1].title,folder:projects[1].folder,worker_rules:'Указания для Инструментов',antigravity_link:{state:toolsAntigravity?'connected':'missing'},tasks:[...tasks.tools,queued,...(showCodex&&toolArchiveState!=='removed'?[report]:[])],shared:[toolShared],history_paged:true,history_next:showCodex?toolDone.id:''}};
      }
      if(url.pathname==='/api/project-title'){
        const input=JSON.parse(seen.at(-1).body);
        assert.equal(input.name,'tools');
        editableProjects[1].title=input.title;
        return {json:{ok:true}};
      }
      if(url.pathname==='/api/coordinator-connect'||url.pathname==='/api/coordinator-remove'){
        const input=JSON.parse(seen.at(-1).body);
        assert.deepEqual(input,{project:'tools',agent:'antigravity'});
        toolsAntigravity=url.pathname==='/api/coordinator-connect';
        return {json:{ok:true,result:{state:toolsAntigravity?'connected':'missing'}}};
      }
      if(url.pathname==='/api/task-archive'){
        const change=JSON.parse(seen.at(-1).body);
        archiveChanges.push(change);
        assert.equal(change.task,toolDone.id);
        assert.equal(change.version,toolArchiveVersion++);
        toolArchiveState={archive:'archived',restore:'',remove:'removed'}[change.action];
        return {json:{ok:true}};
      }
      if(p==='game'&&url.pathname==='/api/task-history')return {json:{tasks:[]}};
      if(p==='tools'&&url.pathname==='/api/task-history')return {json:{tasks:[toolOlder]}};
      if(url.pathname==='/api/server'){
        const result=reply(url,p,projects);
        const cursor=result.peers.find(peer=>peer.id==='pc1').agents.find(agent=>agent.agent==='cursor');
        cursor.models.push(...Array.from({length:12},(_,index)=>'test-model-'+index));
        if(draftHostsNetwork){
          Object.assign(result.host,{running:true,scope:'lan'});
          Object.assign(result.peers.find(peer=>peer.id==='vps'),{host:false,version:'1.0.8-preview.110'});
          delete result.peers.find(peer=>peer.id==='pc2').version;
          result.peers.find(peer=>peer.id==='linux').age=100;
        }
        return {json:result};
      }
      if(url.pathname==='/api/self-update')return {json:{installed_version:'1.0.9',version:'1.0.10',state:'available'}};
      if(url.pathname==='/api/task-start'){
        const {text}=JSON.parse(seen.at(-1).body);
        if(text==='Вложения\nbrief.dat')return {status:503,json:{ok:false,detail:'Тест: отправка временно недоступна'}};
        await pendingStart;
        return {json:{ok:true,result:directTask.id}};
      }
      if(url.pathname==='/api/task-note')return {json:{ok:true}};
      if(url.pathname==='/api/task-file-status')return {json:{ok:true,missing:['b.md','d.md']}};
      if(url.pathname==='/api/pick'){
        await pendingPick;
        return {json:{ok:true,path:'/fictional/project/notes.txt',attachments:[{path:'notes.txt',data:'AAH/'}]}};
      }
      if(url.pathname==='/api/task'&&url.searchParams.get('id')===directTask.id){
        await pendingFirstFeed;
        const at=directReplyAt;
        return {json:{task:directTask,items:[{kind:'task',author:'owner',text:directTask.title,at},
          {kind:'text',run:1,text:'Проверяю настройки',at},{kind:'text',run:1,text:directReply,at},
          ...['a.md','b.md','c.md','d.md'].map(text=>({kind:'tool',run:1,title:'applied_file_change',text,description:'+2 −1',at})),
          {kind:'report',run:1,verified:true,text:directReply,at},
          {kind:'answer',run:2,author:'owner',text:'А сейчас?',at},{kind:'text',run:2,text:'Ищу последнюю запись',at}]}};
      }
    },true,'mac-audio');
    try{
      const plus=draftPage.locator('#task-new');
      await plus.waitFor();
      assert.equal(await plus.evaluate(node=>getComputedStyle(node).opacity),'1');
      const local=draftPage.locator('.am-machine-card[aria-current=true]');
      await draftPage.locator('#task-stop').waitFor();
      const composerStyle=field=>field.evaluate(node=>{
        const style=getComputedStyle(node),input=getComputedStyle(node.querySelector('textarea'));
        const buttons=node.querySelectorAll(':scope > button');
        const icons=[buttons[0],buttons[buttons.length-1]].map(button=>{
          const style=getComputedStyle(button);
          return [style.width,style.height,style.borderRadius,button.querySelector('svg').innerHTML];
        });
        return {padding:style.padding,radius:style.borderRadius,gap:style.gap,inputPadding:input.padding,icons};
      });
      const replyField=draftPage.locator('#compose .am-compose-field');
      const replyStyle=await composerStyle(replyField);
      const labelStyle=label=>label.evaluate(node=>{
        const style=getComputedStyle(node);
        return [style.fontFamily,style.fontSize,style.fontWeight,style.lineHeight];
      });
      assert.equal(await draftPage.locator('#am-concept').getAttribute('data-chat-font'),'inter');
      const replyModelStyle=await labelStyle(draftPage.locator('#answer-context .am-select-value'));
      const replyAccess=draftPage.locator('#answer-access');
      await replyAccess.waitFor();
      assert.equal(await replyAccess.getAttribute('aria-label'),'Полный доступ');
      assert.equal(await local.locator('.am-sidebar-task').filter({hasText:'Экран настроек'}).locator('[data-elapsed-from]').textContent(),', 1 мин');
      for(const theme of ['light','dark']){
        const colors=await replyAccess.evaluate((node,theme)=>{
          const root=document.documentElement,original=root.dataset.theme;
          root.dataset.theme=theme;
          try{
            const ctx=document.createElement('canvas').getContext('2d');
            const rgb=value=>{ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3);};
            const style=getComputedStyle(node),text=rgb(style.color);
            return {text,stroke:rgb(getComputedStyle(node.querySelector('svg')).stroke),bg:rgb(getComputedStyle(node.closest('.am-window')).backgroundColor)};
          }finally{root.dataset.theme=original;}
        },theme);
        assert.deepEqual(colors.stroke,colors.text);
        assert(colors.text[0]>colors.text[1]+35&&colors.text[0]>colors.text[2]+35,'red for full access');
        const luminance=rgb=>rgb.map(channel=>channel/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
          .reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
        const [dark,light]=[luminance(colors.text),luminance(colors.bg)].sort((a,b)=>a-b);
        assert((light+.05)/(dark+.05)>=4.5,'readable access label in '+theme);
      }
      const accessBelow=access=>access.evaluate(node=>{
        const field=node.closest('.am-compose').querySelector('.am-compose-field').getBoundingClientRect();
        const mode=node.getBoundingClientRect();
        const model=node.previousElementSibling.getBoundingClientRect();
        return mode.height>0&&mode.top>=field.bottom&&mode.left>=model.right&&mode.right<=field.right;
      });
      assert.equal(await accessBelow(replyAccess),true);
      assert.equal(await draftPage.locator('#answer-project').textContent(),'Игра');
      assert.equal(await draftPage.locator('#answer-computer').textContent(),'Мак');
      const replyStop=draftPage.locator('#task-stop'),replySend=draftPage.locator('#answer-send');
      const replyInput=draftPage.locator('#answer-text');
      assert.equal(await replySend.isVisible(),false);
      const stopBounds=await replyStop.boundingBox();
      assert.equal(await replyStop.evaluate(button=>getComputedStyle(button).borderRadius),'12px');
      assert.deepEqual(await replyStop.locator('svg').evaluate(icon=>{
        const rect=icon.querySelector('rect');
        return [icon.getBoundingClientRect().width,Math.round(rect.getBoundingClientRect().width),getComputedStyle(rect).stroke];
      }),[20,9,'none']);
      await replyInput.fill('Проверка кнопки отправки');
      assert.equal(await replyStop.isVisible(),false);
      assert.deepEqual(await replySend.boundingBox(),stopBounds);
      assert.deepEqual(await replySend.evaluate(button=>{
        const style=getComputedStyle(button);
        const icon=button.querySelector('svg');
        return [style.borderRadius,style.backgroundColor,getComputedStyle(icon).width,icon.querySelector('path').getAttribute('d')];
      }),['12px','rgba(0, 0, 0, 0)','18px','M12 21.25V3M5 11l7-8 7 8']);
      await replyInput.fill('');
      assert.equal(await replySend.isVisible(),false);
      assert.deepEqual(await replyStop.boundingBox(),stopBounds);
      const disclosure=local.locator('.am-sidebar-disclosure');
      assert.equal(await disclosure.locator('svg').count(),0);
      assert.deepEqual(await disclosure.boundingBox(),await local.locator('.am-machine-name').boundingBox());
      const selected=local.locator('.am-sidebar-task[aria-pressed=true]');
      const groupGap=()=>local.evaluate(node=>node.nextElementSibling.getBoundingClientRect().top-node.getBoundingClientRect().bottom);
      const selectedFill=await selected.evaluate(node=>getComputedStyle(node).backgroundColor);
      assert.equal(await selected.evaluate(node=>getComputedStyle(node).transitionDuration),'0s');
      assert.equal(await groupGap(),4);
      await disclosure.click();
      assert.equal(await disclosure.getAttribute('aria-expanded'),'false');
      assert.equal(await local.locator('.am-sidebar-task-count').textContent(),'4');
      assert.equal(await local.locator('.am-sidebar-task-count').evaluate(n=>getComputedStyle(n).fontWeight),'400');
      assert.match(await disclosure.getAttribute('aria-label'),/4 задачи/);
      assert.equal(await groupGap(),4);
      await disclosure.click();
      assert.equal(await disclosure.getAttribute('aria-expanded'),'true');
      assert.equal(await local.locator('.am-sidebar-task-count').count(),0);
      assert.equal(await selected.evaluate(node=>getComputedStyle(node).backgroundColor),selectedFill);
      assert.equal(await groupGap(),4);
      await draftPage.mouse.move(1000,30);
      const nav=draftPage.locator('.am-tabs');
      assert.equal(await draftPage.locator('.am-sidebar > #task-new').count(),1);
      assert.equal(await draftPage.getByRole('button',{name:'Новая задача',exact:true}).count(),1);
      const picker=await draftPage.locator('#project-column-first .am-select-trigger').boundingBox(),plusBox=await plus.boundingBox();
      const projectLabel=await draftPage.locator('#project-heading').boundingBox();
      assert.equal((await plus.locator('svg').boundingBox()).x,projectLabel.x);
      const newTaskInset=await plus.evaluate(n=>getComputedStyle(n).paddingInlineStart);
      const rowInset=await local.locator('.am-machine-name').evaluate(n=>getComputedStyle(n).paddingInlineStart);
      assert.equal(newTaskInset,rowInset);
      assert.equal((await plus.locator('svg').boundingBox()).x-plusBox.x,parseFloat(rowInset));
      await plus.hover();
      assert.deepEqual(await plus.boundingBox(),plusBox);
      const newTaskHover=await plus.evaluate(async n=>{
        await Promise.all(n.getAnimations().map(a=>a.finished));
        return getComputedStyle(n).backgroundColor;
      });
      assert(plusBox.y+plusBox.height<picker.y);
      assert.equal(await plus.innerText(),'Новая задача');
      const plusGlyph=plus.locator('svg');
      assert.deepEqual(await plusGlyph.evaluate(icon=>{
        const style=getComputedStyle(icon.querySelector('path'));
        return [getComputedStyle(icon).width,style.stroke,style.strokeWidth];
      }),['16px',await plus.evaluate(button=>getComputedStyle(button).color),'1.75px']);
      assert.equal(await nav.evaluate(node=>getComputedStyle(node).display),'contents');
      assert.equal(await nav.locator('[data-tab]:visible').count(),0);
      const footer=draftPage.locator('.am-side-footer');
      await draftPage.locator('.am-sidebar').evaluate(sidebar=>{
        const {left,right}=sidebar.getBoundingClientRect();
        for(const selector of ['.am-computers','.am-side-bottom']){
          const divider=sidebar.querySelector(selector);
          const rect=divider.getBoundingClientRect(),style=getComputedStyle(divider);
          if(rect.left!==left||rect.right!==right-parseFloat(getComputedStyle(sidebar).borderRightWidth)||style.borderTopWidth!==(selector==='.am-computers'?'0px':'1px')){
            throw Error('Sidebar divider does not span the panel: '+selector);
          }
        }
      });
      await footer.getByText('v1.0.9',{exact:true}).waitFor();
      const localUpdate=footer.getByRole('button',{name:'Обновить версию'});
      await localUpdate.waitFor();
      const downloadBox=await localUpdate.boundingBox(),versionBox=await footer.locator('.am-version').boundingBox();
      assert.equal(versionBox.x-downloadBox.x-downloadBox.width,4);
      assert.deepEqual(await footer.evaluate(node=>{
        const sidebar=node.closest('.am-sidebar'),bounds=sidebar.getBoundingClientRect();
        const icon=node.querySelector('#settings-open svg').getBoundingClientRect();
        const version=node.querySelector('.am-version'),box=version.getBoundingClientRect();
        return [icon.left-bounds.left,bounds.right-parseFloat(getComputedStyle(sidebar).borderRightWidth)-
          box.right+parseFloat(getComputedStyle(version).paddingInlineEnd)];
      }),[18,18]);
      const buttonShape=button=>button.evaluate(node=>{
        const style=getComputedStyle(node);
        return [style.width,style.height,style.borderRadius];
      });
      const settings=footer.locator('#settings-open'),limits=footer.locator('#limits-open');
      const footerIcons=[settings,limits,localUpdate];
      const hoverFills=[];
      for(const [index,button] of footerIcons.entries()){
        assert.deepEqual(await buttonShape(button),['28px','28px','8px']);
        const art=await button.locator('svg').first().boundingBox();
        assert.deepEqual([art.width,art.height],index===2?[18,18]:[16,16]);
        await button.hover();
        hoverFills.push(await button.evaluate(async node=>{
          await Promise.all(node.getAnimations().map(animation=>animation.finished));
          return getComputedStyle(node).backgroundColor;
        }));
      }
      assert.deepEqual(hoverFills,[hoverFills[0],hoverFills[0],hoverFills[0]]);
      await local.getByText('Мак',{exact:true}).waitFor();
      assert.equal(await local.locator('.am-machine-label .am-inline-role').count(),0);
      await card(draftPage,'vps').getByText('VPS-PC2, сервер',{exact:true}).waitFor();
      const roleWeights=await draftPage.locator('.am-machine-label .am-inline-role').evaluateAll(roles=>roles.map(role=>[getComputedStyle(role).fontWeight,getComputedStyle(role.parentElement).fontWeight]));
      assert(roleWeights.length>=1 && roleWeights.every(([role,name])=>role==='400'&&name==='400'),JSON.stringify(roleWeights));
      const remote=card(draftPage,'pc1').locator('.am-machine-name');
      assert.equal(await remote.locator('.am-version,.am-update-icon').count(),0);
      await remote.hover();
      const machineHover=await remote.evaluate(n=>getComputedStyle(n).backgroundColor);
      assert.equal(machineHover,newTaskHover);
      const inactiveTask=local.locator('.am-sidebar-task:not([aria-pressed=true])').first();
      await inactiveTask.hover();
      assert.equal(await inactiveTask.evaluate(n=>getComputedStyle(n).backgroundColor),machineHover);
      await remote.locator('.am-sidebar-disclosure').click();
      await draftPage.locator('#settings-open').hover();
      assert.equal(await remote.evaluate(node=>node.getBoundingClientRect().height),29);
      assert.equal(await draftPage.locator('#thread .am-message:not(.am-outgoing) .am-meta').count(),0);
      for(const panel of [card(draftPage,'vps').locator('.am-machine-label'),...await draftPage.locator('#thread .am-meta-author').all()]){
        const [base,role]=await panel.evaluate(node=>{
          const typography=element=>{
            const style=getComputedStyle(element);
            return [style.fontFamily,style.fontSize,style.fontWeight,style.color];
          };
          return [typography(node),typography(node.querySelector('.am-inline-role'))];
        });
        assert.deepEqual(base.slice(0,2),role.slice(0,2));
        assert.equal(role[2],'400');
        assert.notEqual(base[3],role[3]);
      }
      const message=draftPage.locator('#thread .am-message-group').first();
      const timestamp=message.locator('time.am-message-time');
      const workerMessage=draftPage.locator('#thread .am-message-group').last();
      const workerActions=workerMessage.locator('.am-message-actions');
      const workerTimestamp=workerActions.locator('time');
      assert.equal(await workerTimestamp.textContent(),'5 минут назад');
      await draftPage.mouse.move(0,0);
      assert.equal(await workerActions.evaluate(node=>getComputedStyle(node).opacity),'0');
      for(const [time,outgoing] of [[timestamp,true],[workerTimestamp,false]]){
        await time.locator('xpath=../..').hover();
        const sample=await draftPage.waitForFunction(outgoing=>{
          const messages=document.querySelectorAll('#thread .am-message-group');
          const messageGroup=messages[outgoing?0:messages.length-1];
          const node=messageGroup?.querySelector('.am-message-actions time');
          if(!node)return false;
          const actions=node.parentElement, body=actions.previousElementSibling;
          if(getComputedStyle(actions).opacity!=='1')return false;
          const footer=actions.getBoundingClientRect(), message=body.getBoundingClientRect();
          return {
            fontSize:getComputedStyle(node).fontSize,
            gap:footer.top+parseFloat(getComputedStyle(actions).paddingBlockStart)-message.bottom,left:footer.left===message.left,right:footer.right===message.right,
            first:actions.firstElementChild===node,
          };
        },outgoing);
        const layout=await sample.jsonValue();
        assert.equal(layout.fontSize,'12px');
        assert.equal(layout.gap,8);
        assert.equal(outgoing?layout.right:layout.left,true);
        assert.equal(layout.first,true);
        assert.match(await time.getAttribute('title'),/\d{2}:\d{2}$/);
      }
      assert.deepEqual(await workerActions.evaluate(actions=>{
        const [time,copy,voice]=actions.querySelectorAll('time,button > svg');
        const bounds=node=>node.getBoundingClientRect();
        return [bounds(copy).left-bounds(time).right,bounds(voice).left-bounds(copy).right];
      }),[12,8]);
      if(process.env.SCREENSHOT_DIR)await workerMessage.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'message-hover.png')});
      assert.equal(await workerMessage.evaluate(node=>node.getBoundingClientRect().top-node.previousElementSibling.getBoundingClientRect().bottom),48);
      const settingsDialog=draftPage.getByRole('dialog',{name:'Настройки программы'});
      const settingsOpen=draftPage.locator('#settings-open');
      const settingsNav=settingsDialog.getByRole('navigation',{name:'Разделы'});
      const settingsMenu=draftPage.locator('#settings-menu');
      const settingsNeutral=()=>draftPage.waitForFunction(()=>{
        const gear=document.getElementById('settings-open');
        return gear.getAttribute('aria-expanded')==='false'&&
          !gear.matches(':hover,:focus-visible')&&getComputedStyle(gear).backgroundColor==='rgba(0, 0, 0, 0)';
      });
      await settingsOpen.click();
      await settingsMenu.waitFor();
      await draftPage.mouse.click(2,2);
      await settingsMenu.waitFor({state:'hidden'});
      await settingsNeutral();
      await settingsOpen.click();
      await draftPage.locator('#settings-menu-open').click();
      await settingsDialog.waitFor();
      await draftPage.mouse.click(2,2);
      await settingsDialog.waitFor({state:'hidden'});
      await settingsNeutral();
      await settingsOpen.click();
      await draftPage.locator('#settings-menu-open').click();
      assert.equal(await settingsNav.locator('[aria-pressed=true]').getAttribute('data-tab'),'project');
      await settingsDialog.getByRole('heading',{name:'Проекты',exact:true}).waitFor();
      await settingsNav.locator('[data-tab=settings]').click();
      const general=settingsDialog.locator('#settings-page');
      await general.waitFor();
      assert.deepEqual(await settingsNav.locator(':scope > *').evaluateAll(items=>items.map(item=>item.dataset.tab||item.localName)),['project','agents','server','hr','settings','voice','speech','notifications']);
      assert.deepEqual(await settingsNav.locator('hr').evaluate(line=>{
        const bounds=line.getBoundingClientRect();
        const button=line.previousElementSibling.getBoundingClientRect();
        return [bounds.left-button.left,button.right-bounds.right,bounds.height];
      }),[8,8,1]);
      assert.deepEqual(await general.evaluate(screen=>{
        const card=screen.querySelector('.am-card');
        return [getComputedStyle(screen).paddingTop,getComputedStyle(screen).paddingLeft,
          getComputedStyle(card).paddingTop,getComputedStyle(card).paddingLeft];
      }),['16px','16px','16px','16px']);
      for(const row of await general.locator('.am-theme-setting:has(.am-select-trigger)').all()){
        await expectCentered(row.locator(':scope > :first-child'),row.locator('.am-select-trigger'));
      }
      const controlStyle=node=>node.evaluate(item=>{
        const css=getComputedStyle(item);
        return [css.height,css.borderRadius,css.backgroundColor];
      });
      assert.equal(await general.locator('#window-setup-open').count(),0,
        'General omits the disabled setup wizard');
      assert.equal(await draftPage.locator('#window-setup-dialog').count(),0,
        'The disabled setup wizard is absent from the window');
      const settingsControl=await controlStyle(general.locator('.am-select-trigger').first());
      const settingsControlWidth=(await general.locator('.am-select-trigger').first().boundingBox()).width;
      const topLeft=async locator=>{
        const {x,y}=await locator.boundingBox();
        return [x,y];
      };
      const generalTitle=await topLeft(general.getByRole('heading',{name:'Общие',exact:true}));
      const generalField=await topLeft(general.locator('.am-select-trigger').first());
      const fontSample=general.locator('label[for=chat-font-select]');
      for(const [label,key,family] of [['Inter','inter','Inter'],['Source Sans 3','source-sans','Source Sans 3']]){
        await select(draftPage,'chat-font-select',label);
        await fontSample.evaluate(async (sample,face)=>{
          const fonts=await document.fonts.load(`14px "${face}"`,sample.textContent);
          if(!fonts.some(font=>font.status==='loaded'))throw Error('The Cyrillic specimen did not load '+face);
        },family);
        assert.equal(await draftPage.evaluate(()=>localStorage.getItem('messenger-chat-font')),key);
        assert.equal(await fontSample.evaluate(node=>getComputedStyle(node).fontSize),'14px');
        assert.match(await fontSample.evaluate(node=>getComputedStyle(node).fontFamily),new RegExp(family));
      }
      const fontMetrics=()=>fontSample.evaluate(node=>{
        const css=getComputedStyle(node);
        return {size:css.fontSize,line:parseFloat(css.lineHeight),color:css.color};
      });
      await select(draftPage,'chat-font-select','Системный контрастный');
      const readable=await fontMetrics();
      const fontLabel=general.locator('#chat-font-select + .am-select-trigger .am-select-value');
      assert.equal(await fontLabel.textContent(),'Контрастный');
      const fontBounds=await fontLabel.evaluate(node=>{
        const text=document.createRange();
        text.selectNodeContents(node);
        return {text:text.getBoundingClientRect().width, available:node.getBoundingClientRect().width};
      });
      assert(fontBounds.text<=fontBounds.available,'font selection fits its field: '+JSON.stringify(fontBounds));
      await general.locator('#chat-font-select + .am-select-trigger').click();
      const readableOption=draftPage.getByRole('option',{name:'Системный контрастный',exact:true});
      assert.equal(await readableOption.locator('span').first().evaluate(node=>{
        const range=document.createRange();
        range.selectNodeContents(node);
        const rects=Array.from(range.getClientRects()).filter(rect=>rect.width && rect.height);
        const check=node.nextElementSibling.getBoundingClientRect();
        const row=node.parentElement.getBoundingClientRect();
        // Font fallback can split a single line into several runs.
        return rects.length>0 && Math.max(...rects.map(rect=>rect.top))<Math.min(...rects.map(rect=>rect.bottom))
          && rects.every(rect=>rect.left>=row.left-0.5 && rect.right<=check.left+0.5) && check.right<=row.right+0.5;
      }),true);
      await draftPage.keyboard.press('Escape');

      await select(draftPage,'chat-font-select','Системный');
      const standard=await fontMetrics();
      assert.equal(standard.size,readable.size);
      assert.equal(readable.line,standard.line);
      assert.notEqual(readable.color,standard.color);
      await select(draftPage,'chat-font-select','Inter');
      assert.equal(await settingsNav.evaluate(node=>node.getBoundingClientRect().width/parseFloat(getComputedStyle(node).fontSize)),15);
      if(process.env.SCREENSHOT_DIR)await settingsDialog.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'settings-inter.png')});
      assert.equal(await general.getByRole('region',{name:'Обновление',exact:true}).getByRole('heading').count(),0);
      const headerHeight=selector=>draftPage.locator(selector).evaluate(node=>node.getBoundingClientRect().height);
      const dialogHeaderHeight=await headerHeight('#settings-dialog .am-dialog-header');
      assert.equal(dialogHeaderHeight,44);
      assert.equal(await settingsDialog.evaluate(node=>node.matches(':modal')),true);
      assert.equal(await settingsDialog.locator('.am-sidebar,#project-select').count(),0);
      assert.equal(await draftPage.locator('[data-screen=tasks]').isVisible(),true);
      assert((await settingsDialog.boundingBox()).width>600);
      for(const section of ['server','project','agents']){
        await settingsNav.locator('[data-tab='+section+']').click();
        const screen=settingsDialog.locator('[data-screen='+section+']');
        await screen.waitFor();
        assert.deepEqual(await screen.evaluate(node=>{
          const style=getComputedStyle(node);
          return [style.paddingBlockStart,style.paddingInlineStart];
        }),['16px','16px'],section);
        const height=selector=>screen.locator(selector).evaluate(node=>node.getBoundingClientRect().height);
        const firstHeading={server:'#computer-title',project:'#project-page-title',agents:'#agents-settings-title'}[section];
        assert.deepEqual(await topLeft(screen.locator(firstHeading)),generalTitle,section);
        assert(await screen.locator(firstHeading).evaluate(node=>!node.closest('.am-card')),section);
        if(section==='server'){
          const scope=await screen.locator('[data-team-tabs=scope]').boundingBox();
          assert.deepEqual(await topLeft(screen.locator('#computer-name')),[generalField[0],generalField[1]+scope.height+16],section);
          const card=await screen.locator('#team-local > .am-card').first().boundingBox();
          assert.equal(card.y-scope.y-scope.height,16,'space below network tabs');
          assert.equal(await screen.locator('#network-roster').count(),0);
          const roster=screen.locator('#team-local-roster');
          const columns=screen.getByRole('table',{name:'Компьютеры моей сети'}).getByRole('columnheader');
          assert.deepEqual(await columns.allTextContents(),['Название','Версия','Статус']);
          const rosterCard=screen.getByRole('region',{name:'Компьютеры моей сети'});
          assert.deepEqual(await rosterCard.evaluate(card=>{
            const heading=card.querySelector('h3').getBoundingClientRect();
            const row=card.querySelector('thead tr');
            const first=row.cells[0], last=row.cells[row.cells.length-1];
            return [first.getBoundingClientRect().left-heading.left,
              heading.right-last.getBoundingClientRect().right,
              getComputedStyle(first).paddingInlineStart,getComputedStyle(last).paddingInlineEnd];
          }),[0,0,'0px','0px']);
          const computer=name=>roster.getByRole('row').filter({hasText:name});
          const names=roster.locator('.am-network-roster-name > :last-child');
          const version=row=>row.getByRole('cell').nth(1);
          assert.deepEqual(await names.allTextContents(),['Мак','ПК-1','ПК-2','Ноут-Linux','VPS-PC2, сервер']);
          const menu=draftPage.locator('#device-menu:popover-open');
          const peer=computer('ПК-1');
          const arrow=peer.getByRole('button',{name:'Обновить версию'});
          await arrow.click();
          await draftPage.locator('#confirm-dialog').getByText('Обновить ПК-1 до v1.0.10?').waitFor();
          await draftPage.locator('#confirm-cancel').click();
          const status=peer.getByText('В сети',{exact:true});
          const cellBackgrounds=()=>peer.getByRole('cell').evaluateAll(cells=>cells.map(cell=>getComputedStyle(cell).backgroundColor));
          await draftPage.mouse.move(0,0);
          const idleBackgrounds=await cellBackgrounds();
          await status.hover();
          assert.deepEqual(await cellBackgrounds(),idleBackgrounds);
          const arrowBackground=()=>arrow.evaluate(button=>getComputedStyle(button).backgroundColor);
          // Closing the dialog can return keyboard focus to the update button.
          await arrow.evaluate(button=>button.blur());
          const idleArrow=await arrowBackground();
          await arrow.hover();
          assert.notEqual(await arrowBackground(),idleArrow);
          assert.deepEqual(await cellBackgrounds(),idleBackgrounds);
          await status.click({button:'right'});
          assert.equal(await menu.count(),0);
          assert.equal(await peer.getAttribute('tabindex'),null);
          assert.equal(await version(computer('Мак')).textContent(),'v1.0.9');
          assert.equal(await version(peer).textContent(),'v1.0.5');
          await arrow.press('Enter');
          await draftPage.locator('#confirm-dialog').getByText('Обновить ПК-1 до v1.0.10?').waitFor();
          await draftPage.locator('#confirm-cancel').click();
          draftHostsNetwork=true;
          await names.filter({hasText:'Мак, сервер'}).waitFor({timeout:10000});
          assert.deepEqual(await names.allTextContents(),['Мак, сервер','ПК-1','ПК-2','Ноут-Linux','VPS-PC2']);
          assert.equal(await version(computer('VPS-PC2')).textContent(),'v1.0.8-preview.110');
          assert.equal(await version(computer('ПК-2')).textContent(),'Не определена');
          assert.equal(await version(computer('Ноут-Linux')).textContent(),'v1.0.5');
          assert.equal(await computer('Ноут-Linux').getByRole('button',{name:'Обновить версию'}).count(),0);
          await computer('Ноут-Linux').click({button:'right'});
          assert.equal(await menu.count(),0);
          const onlineStatus=roster.getByText('В сети',{exact:true}).first();
          const offlineStatus=roster.getByText('Не в сети',{exact:true});
          const usesColor=(node,token)=>{
            const sample=document.createElement('span');
            sample.style.color='var('+token+')';
            node.parentElement.append(sample);
            const matches=getComputedStyle(node).color===getComputedStyle(sample).color;
            sample.remove();
            return matches;
          };
          assert(await onlineStatus.evaluate(usesColor,'--am-good'));
          assert(await offlineStatus.evaluate(usesColor,'--am-muted'));
          draftHostsNetwork=false;
          await names.filter({hasText:'VPS-PC2, сервер'}).waitFor({timeout:10000});
          await screen.getByRole('tab',{name:'Свой сервер'}).click();
          assert.equal(await screen.locator('#member-panel').isVisible(),false);
          for(const selector of ['#computer-name','#host-scope + .am-select-trigger','#host-port','#host-enable']){
            assert.equal(await height(selector),28,selector);
          }
          const name=screen.getByRole('textbox',{name:'Имя в сети',exact:true});
          const row=screen.locator('label[for=computer-name]');
          const field=await name.boundingBox();
          assert.equal(field.width,settingsControlWidth);
          const rowBox=await row.boundingBox();
          assert.equal(field.x+field.width,rowBox.x+rowBox.width);
          await expectCentered(row.locator('span'),name);
        }
        if(section==='project'){
          assert.equal(await settingsNav.locator('[data-tab=project]').textContent(),'Проекты');
          const selector=screen.getByRole('button',{name:'Выбрать проект',exact:true});
          const name=screen.getByRole('textbox',{name:'Текущий проект',exact:true});
          const heading=screen.getByRole('heading',{name:'Проекты',exact:true});
          const [pickerBox,headingBox,nameBox]=await Promise.all([selector.boundingBox(),heading.boundingBox(),name.boundingBox()]);
          assert(nameBox.y>=headingBox.y+headingBox.height);
          assert.equal(nameBox.y,pickerBox.y);
          assert.equal(nameBox.x+nameBox.width,pickerBox.x);
          assert.equal(nameBox.width+pickerBox.width,settingsControlWidth);
          assert.equal(await name.inputValue(),'Игра');
          for(const selector of ['#project-settings-select + button','#project-page-name','#project-page-folder','#project-page-pick']){
            assert.equal(await height(selector),28,selector);
          }
          await expectCentered(screen.locator('[for=project-page-name]'),screen.locator('#project-page-name'));
          const rows=screen.locator('#coord-box .am-coord-row:has(button)');
          assert.equal(await rows.count(),3);
          for(const row of await rows.all()){
            await expectCentered(row.locator('.am-access-text'),row.locator('button'));
          }
          const plugins=screen.getByRole('region',{name:'MCP-плагины',exact:true});
          assert.equal(await plugins.getByRole('heading',{name:'MCP-плагины',exact:true}).count(),1);
          assert.equal(await plugins.locator('summary').count(),0);
          const sidebarFilter=await draftPage.locator('#project-select').inputValue();
          await select(draftPage,'project-settings-select','Инструменты');
          await draftPage.waitForFunction(folder=>document.getElementById('project-page-folder').value===folder,projects[1].folder);
          assert.equal(await screen.locator('#project-page-rules').inputValue(),'Указания для Инструментов');
          const antigravity=plugins.locator('[data-provider=antigravity]');
          await antigravity.getByRole('button',{name:'Установить',exact:true}).click();
          await antigravity.getByRole('button',{name:'Удалить',exact:true}).click();
          const confirm=draftPage.locator('#confirm-dialog');
          assert.match(await confirm.textContent(),/Google Antigravity · Инструменты/);
          await confirm.locator('#confirm-go').click();
          await antigravity.getByRole('button',{name:'Установить',exact:true}).waitFor();
          assert(await settingsDialog.isVisible());
          assert.equal(await draftPage.locator('#project-select').inputValue(),sidebarFilter);
          assert.equal(await draftPage.locator('#answer-project').textContent(),'Игра');
          const projectMenu=draftPage.locator('#project-settings-select-menu');
          await name.fill('Редактор');
          await name.press('Enter');
          await draftPage.waitForFunction(()=>document.querySelector('#project-settings-select').selectedOptions[0]?.textContent==='Редактор');
          assert.equal(await screen.locator('#project-page-key').textContent(),'На всех компьютерах используйте имя проекта «tools», чтобы передавать задачи по сети.');
          await selector.click();
          await projectMenu.getByRole('option',{name:'Редактор',exact:true,selected:true}).waitFor();
          await draftPage.keyboard.press('Escape');
          await name.fill('Инструменты');
          await name.press('Tab');
          await draftPage.waitForFunction(()=>document.querySelector('#project-settings-select').selectedOptions[0]?.textContent==='Инструменты');
          await select(draftPage,'project-settings-select','Игра');
          assert.equal(await screen.locator('#project-page-folder').inputValue(),projects[0].folder);
        }
      }
      await draftPage.keyboard.press('Escape');
      await settingsDialog.waitFor({state:'hidden'});
      await draftPage.waitForFunction(()=>document.activeElement?.id==='settings-open');
      await settingsOpen.click();
      await draftPage.locator('#fb-open').click();
      await draftPage.locator('#fb-dialog').waitFor();
      assert.equal(await headerHeight('#fb-dialog .am-dialog-header'),dialogHeaderHeight);
      await draftPage.locator('#fb-close').click();
      const statisticsOpen=draftPage.getByRole('button',{name:'Статистика',exact:true});
      const standaloneStats=draftPage.getByRole('dialog',{name:'Статистика',exact:true});
      await statisticsOpen.click();
      await standaloneStats.waitFor();
      assert.equal(await headerHeight('#stats-dialog .am-dialog-header'),dialogHeaderHeight);
      assert(await standaloneStats.evaluate(node=>node.matches(':modal')));
      assert(await standaloneStats.evaluate(node=>{
        const {width,height}=node.getBoundingClientRect();
        return width<=Math.min(900,innerWidth*.84)+1&&height<=Math.min(640,innerHeight*.8)+1;
      }));
      assert.deepEqual(await standaloneStats.locator('[data-screen=stats]').evaluate(node=>{
        const style=getComputedStyle(node);
        return [style.paddingBlockStart,style.paddingInlineStart];
      }),['16px','16px']);
      await total(draftPage,'103578');
      assert.equal(await standaloneStats.getByRole('button',{name:'Эффективность',exact:true}).count(),0);
      const toolbar=standaloneStats.locator('.am-stats-head');
      const toolbarPosition=await toolbar.boundingBox();
      const projectPicker=draftPage.locator('[aria-controls="project-select-menu"]');
      assert.equal(await projectPicker.count(),1);
      assert.equal((await controlStyle(projectPicker))[2],'rgba(0, 0, 0, 0)');
      for(const group of ['.am-stats-periods','.am-stats-filters']){
        const items=standaloneStats.locator(group+' button:visible');
        const first=await items.nth(0).boundingBox(),second=await items.nth(1).boundingBox();
        assert.equal(second.x-first.x-first.width,8);
      }
      for(const selector of ['#stats-project','#stats-computer','#stats-agent','#stats-model']){
        const control=standaloneStats.locator('[aria-controls="'+selector.slice(1)+'-menu"]');
        assert.deepEqual(await controlStyle(control),settingsControl);
      }
      const otherPeriod=standaloneStats.locator('[data-period][aria-pressed=false]').first();
      const period=await otherPeriod.getAttribute('data-period');
      await Promise.all([
        draftPage.waitForResponse(response=>response.url().includes('/api/usage-stats?')&&new URL(response.url()).searchParams.get('period')===period),
        otherPeriod.click()
      ]);
      assert.deepEqual(await toolbar.boundingBox(),toolbarPosition);
      await select(draftPage,'stats-project','Инструменты');
      await select(draftPage,'stats-computer','ПК-1');
      await total(draftPage,'654');
      await draftPage.keyboard.press('Escape');
      await standaloneStats.waitFor({state:'hidden'});
      await draftPage.waitForFunction(()=>document.activeElement?.id==='stats-open');
      await select(draftPage,'project-select','Игра');
      await statisticsOpen.click();
      assert.equal(await draftPage.locator('#stats-project').inputValue(),'tools');
      assert.equal(await draftPage.locator('#stats-computer').inputValue(),'pc1');
      await standaloneStats.locator('#stats-close').click();
      await settingsOpen.click();
      await draftPage.locator('#settings-menu-open').click();
      assert.equal(await settingsNav.locator('[aria-pressed=true]').getAttribute('data-tab'),'project');
      await settingsNav.locator('[data-tab=agents]').click();
      assert.equal(await settingsDialog.getByRole('button',{name:'Компьютер',exact:true}).count(),0);
      const roster=settingsDialog.getByRole('region',{name:'Доступные агенты'});
      assert.deepEqual(await roster.locator('.am-agent-card').evaluateAll(cards=>
        cards.map(card=>card.dataset.provider)),['claude','codex','cursor','antigravity']);
      assert.deepEqual(await roster.locator(':scope > *').evaluateAll(nodes=>
        nodes.map(node=>getComputedStyle(node).borderTopWidth)),['0px','0px','1px','1px','1px']);
      assert.deepEqual(await roster.locator('.am-settings-card-title').evaluate(title=>[
        title.parentElement.classList.contains('am-settings-roster'),getComputedStyle(title).borderBottomWidth,
        Math.round(title.getBoundingClientRect().height),
      ]),[true,'1px',44]);
      if(output)await roster.screenshot({path:path.join(output,'settings-agents.png')});
      await roster.locator('.am-agent-card[data-provider=cursor]')
        .getByRole('button',{name:'Установить',exact:true}).waitFor();
      const agentIcon=roster.locator('.am-provider-heading .am-provider-icon svg').first();
      assert.deepEqual(await agentIcon.evaluate(icon=>{
        const {width,height}=icon.getBoundingClientRect();
        return [width,height];
      }),[16,16]);
      const agentSettings=draftPage.locator('#agent-setup');
      await settingsDialog.locator('.am-agent-card[data-provider=codex]').getByRole('button',{name:'Настройки',exact:true}).click();
      await agentSettings.waitFor();
      assert.equal(await headerHeight('#agent-setup .am-dialog-header'),dialogHeaderHeight);
      assert(await agentSettings.locator('.am-agent-settings-rows > .am-setting-row').evaluateAll(rows=>
        rows.every(row=>{
          const [label,controls]=row.children;
          const center=element=>{const box=element.getBoundingClientRect();return box.top+box.height/2;};
          return getComputedStyle(row).borderTopWidth==='1px'&&Math.abs(center(label)-center(controls))<1;
        })
      ));
      await agentSettings.getByRole('button',{name:'Изменить модели'}).click();
      const modelPicker=draftPage.locator('#agent-model-picker');
      await modelPicker.waitFor();
      assert.equal(await headerHeight('#agent-model-picker .am-dialog-header'),dialogHeaderHeight);
      const search=modelPicker.getByRole('searchbox',{name:'Поиск моделей',exact:true});
      assert(await search.evaluate(node=>{
        const style=getComputedStyle(node);
        return style.borderRadius==='8px'&&style.height==='28px'&&parseFloat(style.paddingInlineStart)>18;
      }));
      assert.equal(await modelPicker.locator('.am-model-options').evaluate(node=>getComputedStyle(node).paddingInlineEnd),'8px');
      const modelRows=modelPicker.locator('.am-model-option');
      assert.deepEqual(await modelRows.locator('[role=switch][aria-checked=true]').evaluateAll(nodes=>nodes.map(n=>n.dataset.model)),orderedCodex);
      const borders=await modelPicker.locator('.am-model-options').evaluate(list=>
        Array.from(list.querySelectorAll('.am-model-option'),row=>getComputedStyle(row).borderBlockStartWidth)
      );
      assert(borders.length&&borders.every(width=>width==='0px'),JSON.stringify(borders));
      await search.fill('учебная-модель');
      const noModels=modelPicker.getByText('Модели не найдены',{exact:true});
      await noModels.waitFor();
      const searchBottom=await search.evaluate(input=>input.getBoundingClientRect().bottom);
      assert((await noModels.boundingBox()).y-searchBottom<=12);
      assert.equal(await modelPicker.getByRole('button',{name:'Добавить свой вариант',exact:true}).count(),0);
      await search.clear();
      await draftPage.mouse.move(0,0);
      await modelPicker.locator('#agent-model-save').evaluate(async button=>{
        await Promise.all(button.getAnimations().map(animation=>animation.finished));
      });
      assert.deepEqual(await controlStyle(modelPicker.locator('#agent-model-save')),settingsControl);
      await modelPicker.getByRole('button',{name:'Отмена',exact:true}).click();
      await agentSettings.getByRole('button',{name:'Закрыть',exact:true}).click();
      const selectedChat=await draftPage.locator('#thread').textContent();
      await settingsDialog.locator('#settings-close').click();
      await settingsDialog.waitFor({state:'hidden'});
      await draftPage.locator('#thread').waitFor();
      assert.equal(await draftPage.locator('#thread').textContent(),selectedChat);
      assert.equal(await nav.locator('[data-tab]:visible').count(),0);
      await select(draftPage,'project-select','Инструменты');
      await plus.click();
      const form=draftPage.locator('#task-draft');
      assert.equal(await form.isVisible(),true);
      assert.equal(await form.locator('#task-draft-project').inputValue(),'tools');
      await draftPage.locator('#task-head').getByRole('heading',{name:'Новая задача',exact:true}).waitFor();
      assert.equal(await form.locator('.am-compose-field').evaluate(node=>getComputedStyle(node).borderRadius),'16px');
      assert.equal(await draftPage.locator('#compose .am-compose-field').evaluate(node=>getComputedStyle(node).borderRadius),'16px');
      const balanced=field=>field.evaluate(node=>{
        const text=node.querySelector('textarea');
        const textLeft=text.getBoundingClientRect().left;
        const leading=[...node.querySelectorAll('button svg')].map(icon=>icon.getBoundingClientRect()).filter(icon=>icon.width>0&&icon.right<textLeft);
        const start=textLeft+parseFloat(getComputedStyle(text).paddingLeft);
        return Math.abs((leading[0].left-node.getBoundingClientRect().left)-(start-leading.at(-1).right))<=1;
      });
      assert.equal(await balanced(form.locator('.am-compose-field')),true);
      const oneLineHeight=(await form.locator('textarea').boundingBox()).height;
      assert.equal(oneLineHeight,32);
      await form.locator('textarea').fill('Первая строка\nВторая строка\nТретья строка');
      assert((await form.locator('textarea').boundingBox()).height>oneLineHeight);
      assert.equal(await form.locator('.am-compose-field').evaluate(node=>getComputedStyle(node).borderRadius),'16px');
      await form.locator('textarea').fill('');
      assert.equal((await form.locator('textarea').boundingBox()).height,oneLineHeight);
      await card(draftPage,'linux').locator('.am-sidebar-task').getByText('Проверка файлов',{exact:true}).click();
      await form.waitFor({state:'hidden'});
      await chat(draftPage,'tools').waitFor();
      assert.equal(await plus.getAttribute('aria-expanded'),'false');
      assert(await draftPage.locator('#conversation-date').isVisible());
      assert.equal(await draftPage.locator('#task-head time').count(),0);
      await select(draftPage,'project-select','Все проекты');
      await plus.click();
      assert.equal(await draftPage.locator('#conversation-date').isVisible(),false);
      const modelTrigger=form.getByRole('button',{name:'Модель',exact:true});
      assert.equal(await modelTrigger.evaluate(node=>{
        const context=node.closest('.am-draft-options'),field=context.previousElementSibling;
        const [plus,text,mic]=Array.from(field.children).filter(item=>!item.hidden).map(item=>item.getBoundingClientRect());
        return plus.right<=text.left&&text.right<=mic.left&&plus.top===text.top&&text.top===mic.top&&
          context.querySelectorAll('.am-select-trigger').length===3&&
          field.getBoundingClientRect().bottom<context.getBoundingClientRect().top;
      }),true);
      assert.equal(await draftPage.locator('#task-draft-send').isDisabled(),true);
      assert.deepEqual(await composerStyle(form.locator('.am-compose-field')),replyStyle);
      const draftLabels=await form.locator('.am-draft-options .am-select-value').all();
      assert.equal(draftLabels.length,3);
      for(const label of draftLabels)assert.deepEqual(await labelStyle(label),replyModelStyle);
      await select(draftPage,'task-draft-project','Инструменты');
      const folderPick=draftPage.waitForRequest(req=>new URL(req.url()).pathname==='/api/pick');
      await select(draftPage,'task-draft-project','Открыть папку…');
      assert.deepEqual((await folderPick).postDataJSON(),{kind:'folder',current:''});
      const folderDialog=draftPage.locator('#project-dialog');
      await folderDialog.waitFor();
      await draftPage.waitForFunction(()=>document.getElementById('project-folder').value==='/fictional/project/notes.txt');
      await folderDialog.press('Escape');
      assert.equal(await form.locator('#task-draft-project').inputValue(),'tools');
      const pathMenu=draftPage.getByRole('dialog',{name:'Вложения',exact:true});
      const addPath=form.getByRole('button',{name:'Вложения',exact:true});
      await addPath.hover();
      assert(await addPath.evaluate(async button=>{
        await Promise.all(button.getAnimations().map(animation=>animation.finished));
        const style=getComputedStyle(button),icon=getComputedStyle(button.querySelector('svg'));
        return style.borderRadius==='12px'&&style.width==='32px'&&style.height==='32px'&&
          icon.width==='18px'&&icon.height==='18px'&&style.backgroundColor!=='rgba(0, 0, 0, 0)';
      }));
      await select(draftPage,'task-draft-computer','Мак');
      assert.equal(await form.locator('#task-draft-access').getAttribute('aria-label'),'С ограничениями');
      const shield=form.locator('#task-draft-access');
      const shieldColor=()=>shield.evaluate(node=>getComputedStyle(node.querySelector('svg')).stroke);
      const restrictedColor=await shieldColor();
      assert.equal(await shield.getAttribute('data-access-mode'),'standard');
      await shield.hover();
      assert.equal(await shieldColor(),restrictedColor);
      assert.equal(await shield.evaluate(node=>{
        const foot=node.closest('.am-composer-context');
        const field=foot.previousElementSibling;
        return node.getBoundingClientRect().top>=field.getBoundingClientRect().bottom;
      }),true);
      await shield.press('Space');
      const defaultAccess=draftPage.getByRole('menuitemradio',{name:'Как на компьютере исполнителя'});
      await defaultAccess.waitFor();
      assert.equal(await defaultAccess.getAttribute('aria-checked'),'true');
      await defaultAccess.press('ArrowDown');
      const standardAccess=draftPage.getByRole('menuitemradio',{name:'С ограничениями'});
      assert.match(await standardAccess.locator('.am-menu-option-detail').textContent(),/песочнице|правилам Claude Code/);
      assert.equal(await standardAccess.evaluate(node=>node===document.activeElement),true);
      await standardAccess.press('Escape');
      assert.equal(await shield.evaluate(node=>node===document.activeElement),true);
      assert.equal(await shieldColor(),restrictedColor);
      await select(draftPage,'task-draft-computer','ПК-1');
      await shield.click();
      const fullAccess=draftPage.getByRole('menuitemradio',{name:'Полный доступ'});
      const fullMenuColor=await fullAccess.locator('[data-access-mode=full]').evaluate(node=>getComputedStyle(node).color);
      assert.equal(await standardAccess.locator('[data-access-mode=standard]').evaluate(node=>getComputedStyle(node).color),restrictedColor);
      assert.notEqual(fullMenuColor,restrictedColor);
      await fullAccess.click();
      assert.equal(await shield.getAttribute('aria-label'),'Запрошен полный доступ');
      assert.equal(await shieldColor(),fullMenuColor);
      await select(draftPage,'task-draft-computer','Мак');
      await addPath.click();
      const folderGlyph=selector=>draftPage.locator(selector).evaluate(button=>{
        const icon=button.querySelector('svg');
        const style=getComputedStyle(icon);
        return [icon.querySelector('path').getAttribute('d'),style.width,style.height,style.strokeWidth];
      });
      assert.deepEqual(
        await folderGlyph('#task-draft-folder'),
        await folderGlyph('[aria-controls="task-draft-project-menu"]'),
      );
      const pickRequest=draftPage.waitForRequest(req=>new URL(req.url()).pathname==='/api/pick');
      let finishPick;
      pendingPick=new Promise(resolve=>{finishPick=resolve;});
      await pathMenu.getByRole('button',{name:'Добавить файл…',exact:true}).click();
      assert.deepEqual((await pickRequest).postDataJSON(),{kind:'attach-file',current:''});
      await draftPage.evaluate(()=>window.dispatchEvent(new Event('resize')));
      await pathMenu.waitFor({state:'hidden'});
      finishPick();
      pendingPick=undefined;
      await form.getByRole('button',{name:'Убрать вложение notes.txt'}).waitFor();
      assert.equal(await form.locator('textarea').inputValue(),'');
      assert.equal(await form.locator('#task-draft-send').isEnabled(),true);
      assert.equal(await form.locator('#task-draft-send').isVisible(),true);
      await select(draftPage,'task-draft-computer','ПК-1');
      await form.getByRole('button',{name:'Убрать вложение notes.txt'}).click();
      assert.equal(await form.locator('#task-draft-access').getAttribute('aria-label'),'Доступ задаётся на ПК-1');
      await addPath.click();
      assert.equal(await pathMenu.getByRole('button',{name:'Добавить файл…'}).isVisible(),true);
      assert.equal(await pathMenu.getByRole('textbox').isVisible(),false);
      await pathMenu.getByRole('button',{name:'Указать путь…'}).click();
      const remotePath=pathMenu.getByRole('textbox',{name:'Путь на компьютере исполнителя'});
      await remotePath.fill('docs/notes.md');
      await remotePath.press('Enter');
      await pathMenu.waitFor({state:'hidden'});
      await form.getByRole('button',{name:'Убрать вложение notes.md'}).click();
      await draftPage.locator('.am-chat-body').evaluate(chat=>{
        const data=new DataTransfer();
        data.items.add(new File([new Uint8Array([0,1,255])],'brief.dat',{type:'application/octet-stream'}));
        chat.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:data}));
        if(chat.querySelector('.am-attachment-drop').hidden)throw Error('File drop feedback is missing');
        chat.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));
      });
      await form.getByRole('button',{name:'Убрать вложение brief.dat'}).waitFor();
      await form.locator('textarea').fill('/mo');
      await draftPage.getByRole('option',{name:/\/model/}).waitFor();
      await form.locator('textarea').press('Enter');
      const modelMenu=draftPage.locator('#task-draft-model-menu');
      const draftSearch=modelMenu.getByRole('searchbox',{name:'Поиск моделей'});
      assert.equal(await draftSearch.evaluate(node=>node===document.activeElement),true);
      assert.deepEqual(await form.locator('#task-draft-model option').evaluateAll(nodes=>nodes.map(n=>n.value).filter(key=>key.startsWith('codex:'))),orderedCodex.map(id=>'codex:'+id));
      const scrollBounds=await modelMenu.evaluate(menu=>{
        const field=menu.querySelector('.am-model-search'),list=menu.querySelector('[role=listbox]');
        const from=list.scrollTop;
        list.scrollTop=list.scrollHeight;
        const result=[getComputedStyle(menu).overflowY,list.scrollTop>from,
          list.getBoundingClientRect().top>=field.getBoundingClientRect().bottom,
          list.getBoundingClientRect().bottom<menu.getBoundingClientRect().bottom,menu.scrollTop];
        list.scrollTop=from;
        return result;
      });
      assert.deepEqual(scrollBounds,['hidden',true,true,true,0]);
      const checkedModel=modelMenu.locator('[aria-selected=true]');
      assert.equal(await checkedModel.textContent(),'Sol 6.2 Medium');
      assert.deepEqual(await modelTrigger.locator('.am-select-value > span').allTextContents(),['Codex',' Sol 6.2 Medium']);
      assert.equal(await modelTrigger.locator('.am-select-value').evaluate(node=>{
        const [provider,model]=node.children;
        return getComputedStyle(provider).color!==getComputedStyle(model).color;
      }),true);
      assert.deepEqual(await modelMenu.locator('.am-model-group-title').allTextContents(),['Claude Code','Codex','Grok Build']);
      assert.deepEqual(await modelMenu.getByRole('group').evaluateAll(groups=>groups.map(group=>[
        getComputedStyle(group).paddingBlockStart,
        getComputedStyle(group).paddingBlockEnd,
        getComputedStyle(group.firstElementChild).paddingBlockStart,
        getComputedStyle(group.firstElementChild).paddingBlockEnd
      ])),Array.from({length:3},()=>Array(4).fill('4px')));
      if(process.env.SCREENSHOT_DIR){
        await draftPage.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'model-groups.png')});
      }
      assert.equal(await checkedModel.locator('.am-select-check svg').count(),1);
      assert.equal(await checkedModel.evaluate(node=>getComputedStyle(node).backgroundColor),'rgba(0, 0, 0, 0)');
      const [searchBox,optionBox]=await Promise.all([draftSearch.boundingBox(),checkedModel.boundingBox()]);
      const gutter=await modelMenu.getByRole('listbox').evaluate(list=>list.offsetWidth-list.clientWidth);
      assert.equal(searchBox.x,optionBox.x);
      assert(Math.abs(searchBox.width-optionBox.width-gutter)<1);
      await draftSearch.fill('grok build composer');
      assert.equal(await modelMenu.getByRole('group',{name:'Grok Build'}).count(),1);
      assert.equal(await modelMenu.getByRole('group',{name:'Claude Code'}).count(),0);
      await draftSearch.fill('неизвестная модель');
      assert.equal(await modelMenu.getByRole('option').count(),0);
      assert.equal(await modelMenu.getByRole('status').textContent(),'Модели не найдены');
      await draftSearch.press('Escape');
      assert.equal(await modelTrigger.evaluate(node=>node===document.activeElement),true);
      await modelTrigger.press('ArrowDown');
      await draftSearch.fill('astra 6.2 high');
      const astra=modelMenu.getByRole('option',{name:'Codex Astra 6.2 High',exact:true});
      await draftSearch.press('ArrowDown');
      assert.equal(await astra.evaluate(node=>node===document.activeElement),true);
      await astra.press('Enter');
      await modelMenu.waitFor({state:'hidden'});
      assert.equal(await form.locator('textarea').inputValue(),'');
      const fileOnlyStart=draftPage.waitForRequest(req=>new URL(req.url()).pathname==='/api/task-start');
      await form.locator('#task-draft-send').click();
      const fileOnlyPayload=(await fileOnlyStart).postDataJSON();
      assert.equal(fileOnlyPayload.text,'Вложения\nbrief.dat');
      assert.deepEqual(fileOnlyPayload.attachments,[{path:'brief.dat',data:'AAH/'}]);
      await form.locator('#task-draft-status').getByText('Тест: отправка временно недоступна').waitFor();
      assert.equal(await form.getByRole('button',{name:'Убрать вложение brief.dat'}).isVisible(),true);
      await form.locator('textarea').fill(directTask.title);
      let confirmStart,showFirstFeed;
      pendingStart=new Promise(resolve=>{confirmStart=resolve;});
      pendingFirstFeed=new Promise(resolve=>{showFirstFeed=resolve;});
      const start=draftPage.waitForRequest(req=>new URL(req.url()).pathname==='/api/task-start');
      await form.locator('textarea').press('Enter');
      const {op_id,...payload}=(await start).postDataJSON();
      assert.match(op_id,/^window-/);
      assert.deepEqual(payload,{project:'tools',computer:'pc1',agent:'codex',model:'gpt-6.2-astra[effort=high]',text:directTask.title,attachments:[{path:'brief.dat',data:'AAH/'}]});
      const ownerBubble=draftPage.locator('#thread .am-outgoing').filter({hasText:directTask.title});
      const conversation=draftPage.locator('#thread');
      await ownerBubble.waitFor();
      assert.equal(await ownerBubble.getByText('brief.dat',{exact:true}).count(),1);
      await form.locator('textarea').waitFor();
      const opening=draftPage.locator('#thread + .am-pane-loading');
      await opening.waitFor({state:'hidden'});
      confirmStart();
      const input=draftPage.locator('#answer-text');
      await input.waitFor();
      assert.equal(await input.evaluate(node=>node===document.activeElement),true);
      await opening.waitFor({state:'hidden'});
      assert.equal(await conversation.getAttribute('aria-busy'),'false');
      assert.equal(await ownerBubble.count(),1);
      showFirstFeed();
      await conversation.getByText('Настройки сохранены',{exact:true}).waitFor();
      assert.equal(await ownerBubble.count(),1);
      assert.equal(await conversation.getByText('Настройки сохранены',{exact:true}).count(),1);
      assert.equal(await conversation.getByText('Проверяю настройки',{exact:true}).isVisible(),false);
      await conversation.getByText('Ищу последнюю запись',{exact:true}).waitFor();
      await conversation.getByText('Ход работы',{exact:true}).click();
      await conversation.getByText('Проверяю настройки',{exact:true}).waitFor();
      const changed=conversation.locator('.am-file-changes');
      await changed.getByText('+8',{exact:true}).waitFor();
      await changed.locator('.am-file-path-missing').first().waitFor();
      assert.equal(await changed.getByRole('button',{name:'a.md',exact:true}).count(),1);
      assert.equal(await changed.getByRole('button',{name:'b.md',exact:true}).count(),0);
      assert(await changed.locator('.am-file-path-missing').getByText('b.md',{exact:true}).isVisible());
      assert(await changed.locator('.am-file-path-missing[data-file-path="b.md"] > span').isHidden());
      assert.equal(await changed.getByText('b.md',{exact:true}).isVisible(),true);
      assert.equal(await changed.getByRole('button',{name:'c.md',exact:true}).count(),1);
      assert.equal(await changed.getByText('d.md',{exact:true}).isVisible(),false);
      await changed.locator('summary').click();
      await changed.getByText('d.md',{exact:true}).waitFor();
      assert.equal(await changed.getByRole('button',{name:'d.md',exact:true}).count(),0);
      assert(await conversation.locator('details.am-work-history').evaluate(node=>
        Boolean(node.compareDocumentPosition(node.parentNode.querySelector('.am-disposition')) & Node.DOCUMENT_POSITION_FOLLOWING)));
      await ownerBubble.waitFor();
      assert.equal(await ownerBubble.locator('.am-meta').count(),0);
      const ownerMessage=ownerBubble.locator('..');
      assert.equal(await ownerMessage.locator('.am-message-actions time').count(),1);
      await draftPage.evaluate(()=>{
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.testCopiedMessage=text;}}});
      });
      const reply=conversation.locator('article').filter({has:draftPage.getByText('Настройки сохранены',{exact:true})});
      assert.equal(await reply.locator('.am-message-time').textContent(),'1 день назад');
      const workerCopy=reply.getByRole('button',{name:'Скопировать сообщение'});
      await workerCopy.focus();
      await workerCopy.press('Enter');
      await reply.getByRole('status').getByText('Скопировано',{exact:true}).waitFor();
      assert.equal(await draftPage.evaluate(()=>window.testCopiedMessage),directReply);
      await ownerBubble.hover();
      const copy=ownerMessage.getByRole('button',{name:'Скопировать сообщение'});
      assert.deepEqual(await copy.locator('svg').evaluate(icon=>{
        const style=getComputedStyle(icon);
        return [style.getPropertyValue('fill'),style.getPropertyValue('stroke')===style.color];
      }),['none',true]);
      await copy.click();
      await ownerMessage.getByRole('status').getByText('Скопировано',{exact:true}).waitFor();
      assert.equal(await draftPage.evaluate(()=>window.testCopiedMessage),directTask.title);
      await draftPage.locator('#answer-text').fill('Уточнение исполнителю');
      assert.equal(await replyAccess.getAttribute('aria-label'),'Доступ на ПК-1');
      assert.equal(await replyAccess.getAttribute('title'),'Уровень защиты следующего запуска: Доступ на ПК-1');
      await replyAccess.click();
      const keepAccess=draftPage.getByRole('menuitemradio',{name:'Оставить текущую настройку'});
      assert.equal(await keepAccess.locator('.am-menu-option-detail').textContent(),'Доступ задаётся на ПК-1');
      await draftPage.getByRole('menuitemradio',{name:'Как на компьютере исполнителя'}).click();
      assert.equal(await replyAccess.getAttribute('aria-label'),'Как на компьютере исполнителя');
      assert.equal(await replyAccess.getAttribute('data-access-mode'),null);
      await replyAccess.click();
      await keepAccess.click();
      assert.equal(await accessBelow(replyAccess),true);
      assert.equal(await draftPage.locator('#answer-project').textContent(),'Инструменты');
      assert.equal(await draftPage.locator('#answer-computer').textContent(),'ПК-1');
      assert.equal(await draftPage.locator('#answer-context .am-composer-route button').count(),0);
      const footerCenters=await draftPage.locator('#answer-context').evaluate(async footer=>{
        await document.fonts.ready;
        const canvas=document.createElement('canvas').getContext('2d');
        return [...footer.querySelectorAll('.am-select-value,#answer-access > svg,#answer-tokens > svg')].map(node=>{
          const bounds=node.getBoundingClientRect();
          if(node instanceof SVGElement){
            const graphic=node.getBBox();
            return new DOMPoint(0,graphic.y+graphic.height/2).matrixTransform(node.getScreenCTM()).y;
          }
          const font=getComputedStyle(node);
          canvas.font=font.fontWeight+' '+font.fontSize+' '+font.fontFamily;
          const baseline=document.createElement('span');
          baseline.style.cssText='display:inline-block;width:0;height:0';
          node.prepend(baseline);
          const center=baseline.getBoundingClientRect().top-canvas.measureText('Н').actualBoundingBoxAscent/2;
          baseline.remove();
          return center;
        });
      });
      assert.equal(footerCenters.length,3);
      assert(Math.max(...footerCenters)-Math.min(...footerCenters)<=0.5,JSON.stringify(footerCenters));
      const viewportEnd=await draftPage.locator('#thread').evaluate(thread=>{
        const footer=thread.parentElement.querySelector('.am-chat-footer').getBoundingClientRect();
        return [thread.getBoundingClientRect().bottom,footer.bottom,footer.height];
      });
      assert(viewportEnd[2]>0&&Math.abs(viewportEnd[0]-viewportEnd[1])<1,JSON.stringify(viewportEnd));
      await conversation.evaluate(thread=>{
        thread.scrollTop=thread.scrollHeight;
      });
      const finalActions=conversation.locator('.am-message-actions').last();
      const assertComposerClearance=async()=>{
        const gap=await finalActions.evaluate(actions=>
          document.querySelector('#compose .am-compose-field').getBoundingClientRect().top
          -actions.getBoundingClientRect().bottom);
        assert(gap>=31,gap+'px between chat actions and composer');
      };
      await finalActions.locator('time').hover();
      await assertComposerClearance();
      const answer=draftPage.locator('#answer-text');
      const shortAnswerHeight=(await answer.boundingBox()).height;
      const longAnswer='Уточнение исполнителю\nВторая строка\nТретья строка';
      const shortAnswer='Уточнение исполнителю';
      // Capture the geometry in the input event, before resize observer delivery.
      await answer.evaluate(input=>input.addEventListener('input',()=>{
        const thread=document.querySelector('#thread');
        const footer=document.querySelector('.am-chat-footer');
        window.replyInputLayout=[
          thread.scrollHeight-thread.clientHeight-thread.scrollTop,
          parseFloat(getComputedStyle(thread).getPropertyValue('--am-footer-height')),
          footer.getBoundingClientRect().height
        ];
      },{once:true}));
      await answer.fill(longAnswer);
      assert((await answer.boundingBox()).height>shortAnswerHeight);
      const [inputDistance,inset,footerHeight]=await draftPage.evaluate(()=>window.replyInputLayout);
      assert(inputDistance<=1,`${inputDistance}px from the end during the input event`);
      assert.equal(inset,footerHeight,'the footer inset follows the input before observer delivery');
      const distance=await conversation.evaluate(thread=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        resolve(thread.scrollHeight-thread.clientHeight-thread.scrollTop);
      }))));
      assert(distance<=1,distance+'px from the end of the chat after the composer grew');
      await assertComposerClearance();
      await answer.fill(shortAnswer);
      const distanceAfterRollback=await answer.evaluate(async (input,text)=>{
        const thread=document.querySelector('#thread');
        const end=()=>thread.scrollHeight-thread.clientHeight;
        const oldEnd=end();
        thread.scrollTop=oldEnd;
        input.value=text;
        input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));
        const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
        // Reproduce an old scroll limit delivered after the first two paint frames.
        for(let index=0;index<3;index++)await frame();
        thread.scrollTop=oldEnd;
        await frame();
        await frame();
        return end()-thread.scrollTop;
      },longAnswer);
      assert(distanceAfterRollback<=1,distanceAfterRollback+'px from the end after the old scroll limit was delivered');
      await answer.fill(shortAnswer);
      const earlierTop=await conversation.evaluate(thread=>Math.floor((thread.scrollHeight-thread.clientHeight)/3));
      assert(earlierTop>0,'the short composer leaves enough history to scroll');
      for(const text of [longAnswer,shortAnswer]){
        await conversation.evaluate((thread,top)=>{thread.scrollTop=top;},earlierTop);
        await answer.fill(text);
        const offset=await conversation.evaluate(thread=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
          resolve(thread.scrollTop);
        }))));
        assert.equal(offset,earlierTop,'changing the reply height preserves an earlier reading position');
      }
      if(process.env.SCREENSHOT_DIR){
        const field=await draftPage.locator('#compose .am-compose-field').boundingBox();
        const foot=await draftPage.locator('#answer-context').boundingBox();
        await draftPage.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'composer-access.png'),clip:{
          x:field.x-12,y:field.y-220,width:field.width+24,height:foot.y+foot.height-field.y+232,
        }});
      }
      await draftPage.locator('#answer-add').click();
      await pathMenu.getByRole('button',{name:'Добавить файл…'}).waitFor();
      await pathMenu.getByRole('button',{name:'Указать путь…'}).click();
      await remotePath.fill('docs/reply.md');
      await remotePath.press('Enter');
      await draftPage.getByRole('button',{name:'Убрать вложение reply.md'}).waitFor();
      assert.equal(await draftPage.locator('#answer-text').inputValue(),'Уточнение исполнителю');
      const note=draftPage.waitForRequest(req=>new URL(req.url()).pathname==='/api/task-note');
      await draftPage.locator('#answer-send').click();
      const {task:noteTask,text:noteText}=(await note).postDataJSON();
      assert.deepEqual([noteTask,noteText],[directTask.id,'Уточнение исполнителю\n\ndocs/reply.md']);
      assert.equal(await form.isVisible(),false);
      const drawer=draftPage.locator('#list-toggle');
      assert.equal(await drawer.getAttribute('aria-label'),'Показать архив');
      await drawer.click();
      assert.equal(await drawer.getAttribute('aria-label'),'Скрыть архив');
      const archive=draftPage.getByRole('complementary',{name:'Архив'});
      assert.equal((await archive.boundingBox()).width,(await draftPage.locator('.am-sidebar').boundingBox()).width);
      const archiveGeometry=()=>archive.evaluate(panel=>{
        const rect=selector=>document.querySelector(selector).getBoundingClientRect();
        const main=rect('.am-main'),aside=rect('.am-sidebar'),bounds=panel.getBoundingClientRect();
        const toolbar=rect('.am-task-toolbar'),header=rect('.am-queue-header'),filter=rect('#agent-filter + .am-select-trigger');
        const projects=rect('.am-project'),heading=rect('#task-list-heading');
        return {
          matchesWorkspace:[bounds.top-toolbar.bottom,main.bottom-bounds.bottom,main.right-bounds.right],
          headerEdges:[header.left-bounds.left-panel.clientLeft,bounds.right-header.right],
          fields:[heading.left-bounds.left-panel.clientLeft,bounds.right-filter.right,projects.left-aside.left,aside.right-projects.right-1],
          controls:[filter.height,rect('#project-select + .am-select-trigger').height],
          toolbar:[toolbar.left-main.left,main.right-toolbar.right,projects.top-rect('#task-new').bottom],
          rowAlignment:[header.top-bounds.top,filter.top-header.top],
        };
      });
      assert.deepEqual(await archiveGeometry(),{
        matchesWorkspace:[0,0,0],headerEdges:[0,0],fields:[28,12,16,16],controls:[28,28],toolbar:[0,0,4],rowAlignment:[0,8],
      });
      assert.equal(await archive.locator('#task-list-heading').textContent(),'Архив');
      const trashBounds=await archive.locator('#archive-clear').boundingBox();
      const filterBounds=await archive.locator('#agent-filter + button').boundingBox();
      const drawerBounds=await drawer.boundingBox();
      assert.equal(filterBounds.x+filterBounds.width,drawerBounds.x+drawerBounds.width);
      assert(trashBounds.x+trashBounds.width<filterBounds.x);
      for(const theme of ['light','dark']){
        const styles=await draftPage.evaluate(async theme=>{
          const doc=document.documentElement,old=doc.dataset.theme;
          doc.dataset.theme=theme;
          try{
            const controls=['#project-column-first button','#agent-filter + button'].map(sel=>document.querySelector(sel));
            await Promise.all(controls.flatMap(n=>n.getAnimations().map(a=>a.finished)));
            return controls.map(n=>{
              const style=getComputedStyle(n);
              return [style.backgroundColor,style.color,style.borderColor];
            });
          }finally{doc.dataset.theme=old;}
        },theme);
        assert.deepEqual(styles[0],styles[1]);
      }
      const clearArchive=archive.getByRole('button',{name:'Очистить архив',exact:true});
      for(const id of ['project-select','agent-filter']){
        const trigger=draftPage.locator('[aria-controls="'+id+'-menu"]'),menu=draftPage.locator('#'+id+'-menu');
        await trigger.click();
        await menu.waitFor();
        await trigger.click();
        await menu.waitFor({state:'hidden'});
        assert.equal(await trigger.getAttribute('aria-expanded'),'false');
        await trigger.press('ArrowDown');
        await menu.waitFor();
        await draftPage.keyboard.press('Escape');
        await menu.waitFor({state:'hidden'});
      }
      const clearBox=await clearArchive.boundingBox(),filterBox=await archive.locator('.am-select-trigger').boundingBox();
      const archiveTitle=await archive.locator('.am-task-list-head h3').boundingBox();
      assert.equal(clearBox.x-archiveTitle.x-archiveTitle.width,8);
      assert(filterBox.x-clearBox.x-clearBox.width>8);
      assert.equal(clearBox.y,filterBox.y);
      assert.equal(clearBox.width,28);
      assert.equal(clearBox.height,28);
      assert.equal(await clearArchive.locator('svg').count(),1);
      assert.deepEqual(await archive.locator('.am-queue-header').evaluate(n=>{
        const s=getComputedStyle(n);
        return [s.borderBottomWidth,s.backgroundColor,s.paddingBlockStart,s.paddingBlockEnd,s.paddingInlineStart,s.paddingInlineEnd];
      }),['0px','rgba(0, 0, 0, 0)','8px','4px','16px','12px']);
      const hides=()=>seen.filter(req=>['/api/task-hide','/api/task-hide-history'].includes(req.path)).length;
      const initialHides=hides();
      let chromeStyle;
      for(const [index,selector] of ['#archive-clear','#agent-filter + button','#project-select + button','#sidebar-group + button','#settings-open','#limits-open','#stats-open','#list-toggle'].entries()){
        const control=draftPage.locator(selector);
        await control.hover();
        const style=await control.evaluate(async button=>{
          await Promise.all(button.getAnimations().map(anim=>anim.finished));
          const css=getComputedStyle(button),icon=button.querySelector('svg').getBoundingClientRect();
          return [button.offsetWidth,button.offsetHeight,icon.width,icon.height,css.borderRadius,css.backgroundColor];
        });
        assert.deepEqual(style.slice(0,5),[28,28,16,16,'8px']);
        if(index===0)chromeStyle=style;
        else assert.deepEqual(style,chromeStyle);
        if(process.env.SCREENSHOT_DIR&&index<2)await archive.locator('.am-queue-header').screenshot({path:path.join(process.env.SCREENSHOT_DIR,index?'filter-hover.png':'clear-hover.png')});
      }
      await clearArchive.click();
      await draftPage.getByText('Очистить архив?',{exact:true}).waitFor();
      assert.deepEqual(await draftPage.locator('#confirm-dialog').evaluate(dialog=>{
        const title=dialog.querySelector('h3').getBoundingClientRect();
        const text=dialog.querySelector('#confirm-text').getBoundingClientRect();
        const actions=dialog.querySelector('.am-alert-actions').getBoundingClientRect();
        return [text.top-title.bottom,actions.top-text.bottom];
      }),[12,12]);
      await draftPage.getByRole('button',{name:'Отмена',exact:true}).click();
      assert.equal(hides(),initialHides);
      const headingStyles=()=>draftPage.evaluate(()=>{
        return ['#project-heading','#task-head :is(h3,[role=tab])','#task-list-heading'].map(selector=>{
          const heading=document.querySelector(selector),style=getComputedStyle(heading);
          const bounds=heading.getBoundingClientRect();
          return [style.fontSize,style.fontWeight,style.lineHeight,bounds.top+bounds.height/2];
        });
      });
      const [projectHeading,taskHeading,archiveHeading]=await headingStyles();
      assert.deepEqual(projectHeading.slice(0,3),['14px','400','21px']);
      assert.deepEqual(taskHeading.slice(0,3),['14px','400','21px']);
      assert.equal(taskHeading[3],await verticalCenter(draftPage.locator('#list-toggle')));
      assert.deepEqual(archiveHeading.slice(0,3),taskHeading.slice(0,3));
      assert(archiveHeading[3]>taskHeading[3]);
      await archive.getByText('Инструменты, Готовый отчёт',{exact:true}).waitFor();
      const archiveTitles=archive.locator('#task-list > .am-archive-task .am-task-title');
      const initialArchive=['Инструменты, Готовый отчёт','Игра, Звуки меню','Инструменты, Отчёт другого компьютера'];
      assert.deepEqual(await archiveTitles.allTextContents(),initialArchive);
      assert.equal(await archive.locator('#task-count').textContent(),'3');
      assert.equal(await draftPage.locator('#project-count').textContent(),String(projects.length));
      for(const [title,count] of [['#project-heading','#project-count'],['#task-list-heading','#task-count']]){
        const baselines=await draftPage.evaluate(selectors=>selectors.map(selector=>{
          const probe=document.createElement('span');
          probe.style.display='inline-block';
          document.querySelector(selector).append(probe);
          const baseline=probe.getBoundingClientRect().bottom;
          probe.remove();
          return baseline;
        }),[title,count]);
        assert(Math.abs(baselines[0]-baselines[1])<=1,JSON.stringify(baselines));
      }
      await card(draftPage,'pc1').getByText('Ждёт запуска',{exact:false}).waitFor();
      const moreArchive=archive.getByRole('button',{name:/^Показать ещё/});
      assert.equal(await moreArchive.count(),1);
      assert(await moreArchive.evaluate(button=>button.parentElement===document.getElementById('task-list').lastElementChild));
      await moreArchive.click();
      await archive.getByText('Инструменты, Старый отчёт',{exact:true}).waitFor();
      assert.deepEqual(await archiveTitles.allTextContents(),[...initialArchive,'Инструменты, Старый отчёт']);
      const older=archive.locator('.am-task').filter({hasText:'Старый отчёт'});
      assert.match(await older.locator('time').textContent(),/^\d{1,2} .+ в 03:00$/);
      const report=archive.locator('.am-archive-task').filter({hasText:'Готовый отчёт'});
      const archiveMenu=draftPage.locator('#device-menu');
      const action=name=>archiveMenu.getByRole('menuitem',{name,exact:true});
      const archiveReport=async()=>{
        await report.click({button:'right'});
        assert.equal(await action('Убрать из архива навсегда').count(),0);
        await action('Отправить в архив').click();
        await report.getByText(/В архиве/).waitFor();
      };
      await archiveReport();
      await report.click({button:'right'});
      await action('Восстановить из архива').click();
      await report.getByText(/В архиве/).waitFor({state:'hidden'});
      await archiveReport();
      await report.click({button:'right'});
      await action('Убрать из архива навсегда').click();
      await draftPage.getByText('Убрать задачу из архива?',{exact:true}).waitFor();
      await draftPage.getByRole('button',{name:'Отмена',exact:true}).click();
      assert.deepEqual(archiveChanges.map(change=>change.action),['archive','restore','archive']);
      await report.click({button:'right'});
      await action('Убрать из архива навсегда').click();
      await draftPage.getByRole('button',{name:'Убрать из архива',exact:true}).click();
      await report.waitFor({state:'hidden'});
      assert.deepEqual(archiveChanges.map(change=>change.action),['archive','restore','archive','remove']);
      await select(draftPage,'agent-filter','Claude Code');
      const emptyArchive=archive.getByText('В архиве пока нет задач');
      await emptyArchive.waitFor();
      assert.equal(await emptyArchive.evaluate(node=>node.getBoundingClientRect().left+
        parseFloat(getComputedStyle(node).paddingLeft)-
        document.getElementById('task-list-heading').getBoundingClientRect().left),0);
      assert.equal(await card(draftPage,'pc1').getByText('Ждёт запуска',{exact:false}).count(),1);
      await select(draftPage,'agent-filter','Все агенты');
      await archive.getByText('Игра, Звуки меню',{exact:true}).waitFor();
      const row=archive.locator('.am-task').filter({hasText:'Звуки меню'});
      await row.waitFor();
      assert.equal(await row.evaluate(node=>getComputedStyle(node).padding),'4px 12px');
      assert.equal((await row.locator('.am-task-title').boundingBox()).x,(await archive.locator('#task-list-heading').boundingBox()).x);
      for(const rowSelector of ['.am-archive-task','.am-sidebar-task']){
        await draftPage.waitForFunction(selector=>{
          const row=document.querySelector(selector),panel=row?.closest('aside');
          if(!row||!panel)return false;
          const box=row.getBoundingClientRect(),outer=panel.getBoundingClientRect(),s=getComputedStyle(panel);
          return box.width>0 && box.left-outer.left-parseFloat(s.borderLeftWidth)===(selector==='.am-sidebar-task'?40:16) &&
            outer.right-box.right-parseFloat(s.borderRightWidth)===16;
        },rowSelector);
      }
      const time=row.locator('time');
      assert.match(await time.textContent(),/^(Сегодня|Вчера) в \d{2}:\d{2}$/);
      assert.equal(await time.getAttribute('datetime'),tasks.game.find(t=>t.id==='game-3').finished_at);
      assert.equal(await time.evaluate(node=>node.parentElement.firstElementChild===node),true);
      assert.equal(await row.locator('[title]').count(),0);
      const taskTooltip=draftPage.locator('.am-button-tooltip:popover-open');
      await time.hover();
      await taskTooltip.getByText('Звуки меню',{exact:true}).waitFor();
      assert.equal(await row.getAttribute('aria-description'),'Компьютер: ПК-2');
      assert.equal(await row.locator('.am-archive-task-meta').textContent(),'Codex Sol 6.2 Medium, 12 мин, 4,3 млн т.');
      const shared=archive.locator('.am-task').filter({hasText:'Отчёт другого компьютера'});
      assert.equal(await shared.locator('time').textContent(),'Вчера в 03:00');
      assert.equal(await shared.locator('[title]').count(),0);
      await shared.locator('.am-archive-task-meta').hover();
      await taskTooltip.getByText('Отчёт другого компьютера',{exact:true}).waitFor();
      assert.equal(await shared.getAttribute('aria-description'),'Компьютер: ПК-1');
      assert.match(await shared.locator('.am-archive-task-meta').textContent(),/, 342 тыс\. т\.$/);
      for(const task of [row,local.locator('.am-sidebar-task').first()]){
        const icon=task.locator('.am-task-model-line [data-provider=codex] svg');
        assert.deepEqual(await icon.evaluate(node=>{
          const rect=node.getBoundingClientRect();
          return [rect.width,rect.height];
        }),[12,12]);
      }
      const metrics=target=>target.evaluate(node=>{
        const title=node.querySelector('.am-task-title,.am-sidebar-task-title');
        const meta=title.nextElementSibling;
        return [meta.getBoundingClientRect().top-title.getBoundingClientRect().bottom,
          getComputedStyle(meta).lineHeight,getComputedStyle(node).paddingInlineStart,
          getComputedStyle(node).paddingInlineEnd,node.getBoundingClientRect().width];
      });
      const [gap,line,left,right,width]=await metrics(row);
      assert.deepEqual([gap,line,left,right],[2,'18px','12px','12px']);
      for(const machine of [local,card(draftPage,'pc1')]){
        const disclosure=machine.locator('.am-sidebar-disclosure');
        if(await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();
        const task=machine.locator('.am-sidebar-task').first();
        await task.waitFor();
        await task.evaluate(async node=>{
          await Promise.all(node.closest('.am-sidebar-tasks').getAnimations().map(animation=>animation.finished.catch(()=>{})));
        });
        assert.deepEqual((await metrics(task)).slice(0,4),[2,'18px','12px','12px'],await machine.getAttribute('data-machine-order'));
        const [heading,taskTitle]=await Promise.all([
          machine.locator('.am-machine-label').boundingBox(),
          task.locator('.am-sidebar-task-title').boundingBox(),
        ]);
        assert.equal(taskTitle.x,heading.x);
        const [button,machineRow]=await Promise.all([task.boundingBox(),machine.locator('.am-machine-name').boundingBox()]);
        assert.deepEqual([button.x,button.width],[machineRow.x+24,machineRow.width-24]);
      }
      for(const meta of [local.locator('.am-sidebar-task-meta').first(),row.locator('.am-archive-task-meta')]){
        assert.deepEqual(await meta.evaluate(node=>[getComputedStyle(node).whiteSpace,getComputedStyle(node).textOverflow]),['nowrap','ellipsis']);
        assert.equal(await meta.getAttribute('title'),null);
      }
      await draftPage.locator('#task-panel > .am-splitter').press('Shift+ArrowLeft');
      const [, ,wideLeft,wideRight,wideWidth]=await metrics(row);
      assert.deepEqual([wideLeft,wideRight],['12px','12px']);
      assert(wideWidth>width);
      const resize=draftPage.locator('#task-panel > .am-splitter');
      await resize.press('Home');
      assert.equal((await archive.boundingBox()).width,(await draftPage.locator('.am-sidebar').boundingBox()).width);
      await resize.press('Shift+ArrowRight');
      assert(await row.locator('.am-archive-task-meta').evaluate(node=>node.scrollWidth>node.clientWidth));
      await select(draftPage,'project-select','Игра');
      await row.getByText('Звуки меню',{exact:true}).waitFor();
      assert.deepEqual(await archiveTitles.allTextContents(),['Звуки меню']);
      assert.equal(await draftPage.locator('#project-count').textContent(),String(projects.length));
      assert.equal(await shared.count(),0);
      await select(draftPage,'project-select','Все проекты');
      await shared.click();
      await draftPage.locator('#thread').getByText('Общий результат',{exact:true}).waitFor();
    }finally{await draftPage.close();}

    const mac=await open(projects,{width:1040,height:780},'dark',(url,p)=>{
      if(url.pathname==='/api/task'&&url.searchParams.get('id')==='game-1'){
        const response=reply(url,p,projects);
        response.items.splice(1,0,{kind:'accepted',at:response.task.created_at,text:'ПК-1 $&'});
        response.items.push({...response.items.at(-1),text:'Длинное сообщение '.repeat(1000)});
        return {json:response};
      }
      if(p!=='game'||!['/api/window','/api/project-activity'].includes(url.pathname))return;
      const view=reply(url,p,projects);
      return {json:{...view,tasks:view.tasks.map(t=>t.id==='game-2'?{...t,state:'running',created_at:iso(0),remote:{...pc2,unaccepted:true}}:t)}};
    },true,'mac-titlebar');
    try{
      const toolbar=mac.locator('.am-task-toolbar'),projectsRow=mac.locator('.am-project'),nav=mac.locator('#computer-sidebar-toggle');
      const box=await toolbar.boundingBox(),row=await projectsRow.boundingBox(),control=await nav.boundingBox();
      assert.match(await mac.locator('.am-sidebar-task').filter({hasText:'Проверка навигации'}).textContent(),/Ожидает принятия$/);
      const outgoingMeta=mac.locator('#thread .am-outgoing .am-meta').first();
      assert.equal(await outgoingMeta.evaluate(n=>
        n.nextElementSibling.getBoundingClientRect().top-n.getBoundingClientRect().bottom),16);
      assert.equal(await mac.locator('#thread .am-message:not(.am-outgoing) .am-meta').count(),0);
      assert.equal(box.height,44);
      const actionBox=await mac.locator('#task-new').boundingBox();
      assert.equal(actionBox.y-(box.y+box.height),16);
      assert.equal(row.y-actionBox.y-actionBox.height,4);
      const firstComputer=await mac.locator('#machines .am-machine-name').first().boundingBox();
      assert.equal(firstComputer.y-row.y-row.height,4);
      assert.equal(control.y+control.height/2,box.y+box.height/2);
      assert.equal(await mac.locator('.am-computers').evaluate(n=>getComputedStyle(n).borderBlockStartWidth),'0px');
      await mac.waitForFunction(()=>window.titlebarGeometry?.holes.some(([x,y,w,h])=>{
        const r=document.querySelector('#computer-sidebar-toggle').getBoundingClientRect();
        return x===Math.round(r.x)&&y===Math.round(r.y)&&w===r.width&&h===r.height;
      }));
      await mac.locator('#list-toggle').click();
      const archive=mac.locator('#task-panel');
      await archive.waitFor();
      for(const selector of ['#project-heading','#project-column-first .am-select-trigger']){
        assert.equal(await verticalCenter(mac.locator(selector)),row.y+row.height/2);
      }
      const projectFilter=await mac.locator('#project-column-first .am-select-trigger').boundingBox(),agentFilter=await mac.locator('.am-task-filter .am-select-trigger').boundingBox();
      assert.equal(projectFilter.width,agentFilter.width);
      assert.equal(agentFilter.y,(await archive.boundingBox()).y+8);
      if(output){
        await mac.setViewportSize({width:1440,height:840});
        await mac.screenshot({path:path.join(output,'kotel-sidebar-117.png')});
        await mac.setViewportSize({width:1040,height:780});
      }
      for(const [container,heading,selector] of [
        ['.am-sidebar','#project-heading','#project-select + button'],
        ['.am-queue-header','#task-list-heading','#agent-filter + button']
      ]){
        const pane=mac.locator(container);
        await pane.evaluate(el=>el.style.inlineSize='180px');
        const trigger=await mac.locator(selector).boundingBox();
        const label=await mac.locator(heading).boundingBox();
        assert.equal(trigger.y+trigger.height/2,label.y+label.height/2);
        assert.equal(trigger.width,28);
        await pane.evaluate(el=>el.style.removeProperty('inline-size'));
      }
      assert.equal(await mac.locator('.am-sidebar').evaluate(n=>getComputedStyle(n,'::before').content),'none');
      assert.equal(await toolbar.evaluate(n=>getComputedStyle(n).borderBottomWidth),'1px');
      const date=mac.locator('#conversation-date');
      await mac.locator('#thread').evaluate(n=>n.scrollTop=0);
      const start=await date.boundingBox();
      await mac.locator('.am-sidebar-task').filter({hasText:'Экран настроек'}).click();
      await mac.locator('#task-head').getByRole('tab',{name:'Экран настроек',exact:true}).waitFor();
      await mac.locator('#thread .am-outgoing').first().waitFor();
      assert.equal(await mac.locator('#thread').getByText('Принято на компьютере ПК-1 $&',{exact:true}).count(),0);
      assert.equal(await date.getAttribute('datetime'),tasks.game[0].created_at);
      assert(await date.evaluate(n=>n.parentElement.id==='thread'&&n===n.parentElement.firstElementChild));
      await mac.locator('#thread').evaluate(n=>n.scrollTop=0);
      const message=await mac.locator('#thread .am-message').first().boundingBox();
      const topGap=start.y-box.y-box.height, messageGap=message.y-start.y-start.height;
      assert(messageGap>0&&Math.abs(topGap-messageGap)<1,'the date has equal spacing above and below');
      const scrollPastDate=Math.ceil(start.y+start.height-box.y-box.height)+1;
      const scrolled=await mac.locator('#thread').evaluate((n,offset)=>{
        n.scrollTop=offset;
        return n.scrollTop;
      },scrollPastDate);
      assert.equal(scrolled,scrollPastDate);
      assert.equal((await date.boundingBox()).y,start.y-scrolled);
      assert.equal(await date.evaluate(n=>{
        const {x,y,width,height}=n.getBoundingClientRect();
        return document.elementFromPoint(x+width/2,y+height/2)===n;
      }),false);
      assert.equal((await toolbar.boundingBox()).y,box.y);
      await nav.press('Enter');
      assert.equal(await projectsRow.isVisible(),false);
      assert.equal(await nav.getAttribute('aria-expanded'),'false');
      assert(await archive.isVisible());
      assert((await toolbar.boundingBox()).width>box.width);
      await nav.press('Space');
      assert.deepEqual(await projectsRow.boundingBox(),row);
      await mac.evaluate(()=>localStorage.setItem('messenger-lang','en'));
      await mac.reload();
      await mac.locator('.am-sidebar-task-meta').filter({hasText:'Awaiting acceptance'}).waitFor();
      await mac.locator('.am-sidebar-task').filter({hasText:'Экран настроек'}).click();
      await mac.locator('#thread .am-outgoing').first().waitFor();
      assert.equal(await mac.locator('#thread').getByText('Accepted on ПК-1 $&',{exact:true}).count(),0);
    }finally{await mac.close();}

    let moving=null;
    const taskMotion=await open(projects,{width:1260,height:900},'dark',(url,p)=>{
      if(p!=='game'||!['/api/window','/api/project-activity'].includes(url.pathname))return;
      const view=reply(url,p,projects);
      return {json:{...view,tasks:moving?[moving,...view.tasks]:view.tasks}};
    },true);
    try{
      await taskMotion.locator('#list-toggle').click();
      await taskMotion.locator('#task-list').waitFor();
      await taskMotion.evaluate(()=>{
        const animate=Element.prototype.animate;
        window.taskTransitions=[];
        window.motionGroupOverflow=[];
        Element.prototype.animate=function(frames,options){
          if(this.dataset.motionTask||this.classList.contains('am-task-exits')){
            window.taskTransitions.push([this.closest('.am-computers')?'left':'archive',this.dataset.motionTask||'exit']);
          }
          if(frames[0].transform&&this.classList.contains('am-sidebar-task')){
            const group=this.parentElement;
            requestAnimationFrame(()=>{if(group.isConnected)window.motionGroupOverflow.push(getComputedStyle(group).overflow);});
          }
          return animate.call(this,frames,options);
        };
      });
      const liveTask=makeTask('motion-probe','game','codex','Новая проверка движения',0);
      const side=taskMotion.locator('#machines [data-motion-task]').filter({hasText:liveTask.title});
      const archived=taskMotion.locator('#task-list [data-motion-task]').filter({hasText:liveTask.title});
      moving=liveTask;
      await side.waitFor();
      moving={...moving,state:'done',finished_at:iso(0)};
      await archived.waitFor();
      await side.waitFor({state:'detached'});
      moving=null;
      await archived.waitFor({state:'detached'});
      await taskMotion.locator('.am-task-exits').first().waitFor({state:'detached'});
      const transitions=await taskMotion.evaluate(()=>window.taskTransitions);
      for(const panel of ['left','archive']){
        assert(transitions.some(([list,key])=>list===panel&&key.includes('motion-probe')));
        assert(transitions.some(([list,key])=>list===panel&&key==='exit'));
      }
      const groupOverflow=await taskMotion.evaluate(()=>window.motionGroupOverflow);
      assert(groupOverflow.length>0&&groupOverflow.every(value=>value==='visible'));
      await taskMotion.emulateMedia({reducedMotion:'reduce'});
      await taskMotion.evaluate(()=>window.taskTransitions=[]);
      moving=liveTask;
      await side.waitFor();
      moving=null;
      await side.waitFor({state:'detached'});
      assert.deepEqual(await taskMotion.evaluate(()=>window.taskTransitions),[]);
    }finally{await taskMotion.close();}

    const windows=await open(projects,{width:1040,height:780},'dark',()=>{},true,'windows');
    try{
      const toggle=windows.locator('.am-window-controls > #list-toggle');
      await toggle.waitFor();
      const list=await toggle.boundingBox();
      const minimize=await windows.getByRole('button',{name:'Свернуть',exact:true}).boundingBox();
      assert(list.x+list.width<=minimize.x);
      assert.equal(list.y+list.height/2,minimize.y+minimize.height/2);
      await toggle.click();
      await windows.locator('#task-panel').waitFor();
    }finally{await windows.close();}

    const browserPreview=await open(projects,{width:1150,height:770},'dark',(url,p)=>{
      if(url.pathname==='/api/self-update')return {json:{installed_version:'1.0.8',version:'1.0.9',state:'available'}};
      if(url.pathname!=='/api/server')return;
      const server=reply(url,p,projects);
      return {json:{...server,peers:[
        ...server.peers.map(peer=>peer.id==='pc2'?{...peer,age:90}:peer),
        {id:'relay',name:'VPS',age:0,agents:[],ready:{accept:true,projects:['game']}},
      ]}};
    },true,null);
    try{
      const toggle=browserPreview.locator('#list-toggle');
      const newProject=browserPreview.locator('#project-new');
      const grouping=browserPreview.locator('[aria-controls="sidebar-group-menu"]');
      await newProject.waitFor();
      const projectButton=await newProject.boundingBox(),groupButton=await grouping.boundingBox();
      assert(projectButton.x>=groupButton.x+groupButton.width);
      assert.deepEqual([projectButton.width,projectButton.height],[groupButton.width,groupButton.height]);
      await newProject.click();
      await browserPreview.locator('#project-dialog').getByRole('heading',{name:'Новый проект'}).waitFor();
      await browserPreview.locator('#project-dialog-close').click();
      assert.equal(await browserPreview.locator('.am-titlebar').isVisible(),false);
      const localMark=card(browserPreview,'local').getByRole('img',{name:'Этот компьютер — На связи'});
      const remoteMark=card(browserPreview,'pc1').getByRole('img',{name:'На связи',exact:true});
      const offlineMark=card(browserPreview,'pc2').getByRole('img',{name:'Нет связи',exact:true});
      const group=mode=>select(browserPreview,'sidebar-group',mode);
      const machines=browserPreview.locator('#machines');
      const checkGroupPlus=async header=>{
        const plus=header.locator(':scope > .am-group-new');
        await browserPreview.mouse.move(0,0);
        assert.equal(await plus.evaluate(node=>getComputedStyle(node).opacity),'0');
        await header.hover();
        assert.equal(await plus.evaluate(node=>getComputedStyle(node).opacity),'1');
        const rowFill=await header.evaluate(node=>getComputedStyle(node).backgroundColor);
        const idleColor=await plus.evaluate(node=>getComputedStyle(node).color);
        await plus.hover();
        assert.equal(await plus.evaluate(node=>getComputedStyle(node).backgroundColor),'rgba(0, 0, 0, 0)');
        assert.notEqual(await plus.evaluate(node=>getComputedStyle(node).color),idleColor);
        assert.equal(await header.evaluate(node=>getComputedStyle(node).backgroundColor),rowFill);
        const aligned=await header.evaluate(row=>{
          const edge=row.getBoundingClientRect();
          const plus=row.querySelector('.am-group-new').getBoundingClientRect();
          const padding=parseFloat(getComputedStyle(row).paddingInlineEnd);
          return Math.abs(edge.right-plus.right-padding)<0.5&&
            Math.abs(edge.top+edge.height/2-plus.top-plus.height/2)<0.5;
        });
        assert.equal(aligned,true);
        await plus.click();
      };
      await group('По проекту');
      const gameFolder=machines.locator('.am-sidebar-folder').filter({has:browserPreview.getByRole('button',{name:'Игра',exact:true})});
      const gameButton=gameFolder.locator('.am-folder-heading');
      await checkGroupPlus(gameFolder.locator('.am-folder-row'));
      assert.equal(await browserPreview.locator('#task-draft-project').inputValue(),'game');
      assert.equal(await gameFolder.locator('.am-sidebar-task-title').filter({hasText:'Мак, Экран настроек'}).count(),1);
      await gameButton.click();
      assert.equal(await gameFolder.locator('.am-sidebar-task:visible').count(),0);
      assert.equal(await gameButton.locator('.am-sidebar-task-count').textContent(),'3');
      assert.equal(await gameButton.locator('.am-sidebar-task-count').isVisible(),true);
      await gameButton.click();
      assert.equal(await gameButton.locator('.am-sidebar-task-count').isVisible(),false);
      await gameButton.click({button:'right'});
      const projectMenu=browserPreview.locator('#device-menu');
      const projectSettings=projectMenu.getByRole('menuitem',{name:'Настройки проекта'});
      assert.equal(await projectMenu.locator('.am-context-device').count(),0);
      assert.equal(await projectMenu.getByRole('menuitem').count(),2);
      await projectSettings.click();
      await browserPreview.locator('#settings-dialog #project-page-title').waitFor();
      const rulesCard=browserPreview.locator('.am-card[aria-labelledby=project-rules-title]');
      if(output)await rulesCard.screenshot({path:path.join(output,'settings-project-rules.png')});
      await browserPreview.locator('#settings-close').click();
      await gameButton.click({button:'right'});
      await projectMenu.getByRole('menuitem',{name:'Удалить локальный проект'}).click();
      await browserPreview.locator('#confirm-dialog').getByText('Удалить проект «Игра»?').waitFor();
      await browserPreview.locator('#confirm-cancel').click();
      await browserPreview.locator('[aria-controls="sidebar-group-menu"]').click();
      const groupingMenu=browserPreview.locator('#sidebar-group-menu');
      const combined=groupingMenu.getByRole('option',{name:'По компьютеру и проекту',exact:true});
      assert.equal(await combined.locator(':scope > span').first().evaluate(label=>
        Math.round(label.getBoundingClientRect().height)===Math.round(parseFloat(getComputedStyle(label).lineHeight))),true);
      const groupingWidth=(await groupingMenu.boundingBox()).width;
      assert(groupingWidth>=220&&groupingWidth<300);
      await groupingMenu.getByRole('option').first().press('Escape');
      const names=['Computers with ongoing cross-platform integration and packaging checks',
        'Client for a long running build '.repeat(30).trim()];
      for(const [index,name] of names.entries()){
        const select=browserPreview.locator('#sidebar-group');
        await select.evaluate((node,label)=>node.add(new Option(label,'preview-width')),name);
        await grouping.click();
        const option=groupingMenu.getByRole('option',{name,exact:true}).locator('.am-select-option-label');
        const geometry=await option.evaluate(label=>{
          const menu=label.closest('[popover]'),box=menu.getBoundingClientRect();
          return {inside:box.left>=8&&box.right<=innerWidth-8,width:box.width,
            singleLine:getComputedStyle(label).whiteSpace==='nowrap',
            clipped:label.scrollWidth>label.clientWidth,title:label.getAttribute('title')};
        });
        assert(geometry.inside&&geometry.width>groupingWidth&&geometry.singleLine);
        assert.equal(geometry.clipped,index===1);
        assert.equal(geometry.title,index===1?name:null);
        await groupingMenu.getByRole('option').first().press('Escape');
        await select.evaluate(node=>node.querySelector('[value="preview-width"]').remove());
      }
      await grouping.click();
      if(process.env.SCREENSHOT_DIR)await groupingMenu.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'task-grouping.png')});
      await combined.click();
      const localGame=card(browserPreview,'local').locator('.am-sidebar-folder').filter({has:browserPreview.getByRole('button',{name:'Игра',exact:true})});
      assert.equal(await localGame.getByText('Экран настроек',{exact:true}).count(),1);
      const localFolderButton=localGame.locator('.am-folder-heading');
      assert.equal(await localGame.locator('.am-group-new').count(),0);
      await localFolderButton.press('Shift+F10');
      await projectMenu.waitFor();
      assert.equal(await projectMenu.locator('.am-context-device').count(),0);
      assert.equal(await projectMenu.getByRole('menuitem').count(),2);
      await projectMenu.getByRole('menuitem').first().press('Escape');
      const machineHeader=card(browserPreview,'local').locator('.am-machine-name');
      assert.equal((await localFolderButton.boundingBox()).height,(await machineHeader.boundingBox()).height);
      assert.equal((await localMark.locator('svg').boundingBox()).width,16);
      assert.equal((await localFolderButton.locator('svg').boundingBox()).width,16);
      const artworkBounds=svg=>svg.evaluate(node=>{
        const {x,y,width,height}=node.getBBox();
        return [x,y,width,height].map(v=>Math.round(v*100)/100);
      });
      const folderSvg=localFolderButton.locator('svg');
      const openBounds=await artworkBounds(folderSvg);
      assert.deepEqual(openBounds,[2,4,20,16]);
      const openFrame=await folderSvg.boundingBox();
      const rear=localFolderButton.locator('svg path').first();
      const rearOutline=await rear.getAttribute('d');
      const folderOutline=localFolderButton.locator('svg path').last();
      assert.equal(await folderSvg.locator('path').count(),2);
      const openedOutline=await folderOutline.getAttribute('d');
      await localFolderButton.click();
      assert.equal(await rear.getAttribute('d'),rearOutline);
      assert.equal(await folderSvg.locator('path').count(),1);
      assert.equal(rearOutline.match(/[Mm]/g).length,1);
      assert.match(rearOutline,/z$/i);
      assert.deepEqual(await artworkBounds(folderSvg),openBounds);
      assert.deepEqual(await folderSvg.boundingBox(),openFrame);
      const paths=svg=>svg.locator('path').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('d')));
      assert.deepEqual(await paths(browserPreview.locator('#task-draft-folder svg')),await paths(folderSvg));
      assert.equal(await localFolderButton.locator('.am-sidebar-task-count:visible').textContent(),'2');
      await localFolderButton.click();
      assert.equal(await folderSvg.locator('path').count(),2);
      assert.equal(await rear.getAttribute('d'),rearOutline);
      assert.equal(await folderOutline.getAttribute('d'),openedOutline);
      const treeGaps=await card(browserPreview,'local').evaluate(node=>{
        const rows=[...node.querySelectorAll('.am-machine-name,.am-folder-heading,.am-sidebar-task')].map(row=>row.getBoundingClientRect());
        return rows.slice(1).map((row,i)=>row.top-rows[i].bottom);
      });
      assert(treeGaps.length>=3);
      assert(treeGaps.every(gap=>Math.abs(gap-4)<0.1),JSON.stringify(treeGaps));
      await localGame.locator('.am-sidebar-task').filter({hasText:'Экран настроек'}).click();
      await browserPreview.locator('#task-head').getByText('Экран настроек',{exact:true}).waitFor();
      await group('По проекту и компьютеру');
      const reverseGame=machines.locator('.am-sidebar-folder').filter({has:browserPreview.getByRole('button',{name:'Игра',exact:true})});
      const reverseLocal=reverseGame.locator('[data-computer=local]');
      const reversePC=reverseGame.locator('[data-computer=pc1]');
      assert.equal(await reversePC.locator('.am-group-new').count(),0);
      await reverseGame.locator('.am-folder-heading').click({button:'right'});
      assert.equal(await projectMenu.locator('.am-context-device').count(),0);
      await projectMenu.getByRole('menuitem').first().press('Escape');
      await reversePC.locator('.am-machine-name').click({button:'right'});
      await projectMenu.getByText('v1.0.5',{exact:true}).waitFor();
      await projectMenu.getByRole('menuitem',{name:'Обновить версию'}).waitFor();
      await projectMenu.getByRole('menuitem').first().press('Escape');
      await reverseLocal.getByText('Экран настроек',{exact:true}).waitFor();
      await reversePC.getByText('Проверка навигации',{exact:true}).waitFor();
      await reverseLocal.locator('.am-sidebar-disclosure').click();
      assert.equal(await reverseLocal.locator('.am-sidebar-tasks').getAttribute('inert'),'');
      assert.equal(await reversePC.locator('.am-sidebar-tasks').getAttribute('inert'),null);
      await reverseLocal.locator('.am-sidebar-disclosure').click();
      if(process.env.SCREENSHOT_DIR)await machines.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'project-computer.png')});
      await group('По компьютеру');
      const relayHeader=card(browserPreview,'relay').locator('.am-machine-name');
      await relayHeader.hover();
      assert.equal(await relayHeader.locator('.am-group-new').count(),0);
      await checkGroupPlus(card(browserPreview,'pc1').locator('.am-machine-name'));
      assert.equal(await browserPreview.locator('#task-draft-computer').inputValue(),'pc1');
      await card(browserPreview,'local').locator('.am-sidebar-task').filter({hasText:'Экран настроек'}).click();
      await card(browserPreview,'pc1').locator('.am-machine-name').press('Shift+F10');
      const computerMenu=browserPreview.locator('#device-menu');
      await computerMenu.getByText('v1.0.5',{exact:true}).waitFor();
      const peerUpdate=computerMenu.getByRole('menuitem',{name:'Обновить версию'});
      assert.deepEqual(await computerMenu.getByRole('menuitem').allTextContents(),['Обновить версию']);
      await browserPreview.mouse.move(0,0);
      await computerMenu.waitFor();
      await peerUpdate.hover();
      const spacing=await peerUpdate.evaluate(async row=>{
        await Promise.all(row.getAnimations().map(animation=>animation.finished));
        const style=getComputedStyle(row),bounds=row.getBoundingClientRect();
        const menu=row.closest('.am-context-menu');
        const footer=menu.querySelector('.am-context-device').getBoundingClientRect();
        return {rowPadding:[style.paddingBlockStart,style.paddingBlockEnd],highlight:style.backgroundColor,
          beforeDivider:footer.top-bounds.bottom,menuPadding:getComputedStyle(menu).paddingBlockStart};
      });
      assert.deepEqual(spacing.rowPadding,['4px','4px']);
      assert.notEqual(spacing.highlight,'rgba(0, 0, 0, 0)');
      assert.equal(spacing.beforeDivider,4);
      assert.equal(spacing.menuPadding,'8px');
      if(process.env.SCREENSHOT_DIR){
        await computerMenu.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'update-menu.png')});
        console.log('Update menu:',spacing);
      }
      await peerUpdate.click();
      await browserPreview.locator('#confirm-dialog').getByText('Обновить ПК-1 до v1.0.9?').waitFor();
      await browserPreview.locator('#confirm-cancel').click();
      await offlineMark.locator('svg').waitFor();
      assert.match(await offlineMark.locator('svg path').getAttribute('d'),/M2 2l20 20/);
      for(const mark of [localMark,remoteMark]){
        assert.match(await mark.locator(':scope > svg path').getAttribute('d'),/M4 3.*M4 14/);
      }
      const markColor=mark=>mark.evaluate(node=>getComputedStyle(node).color);
      assert.deepEqual(await Promise.all([localMark,remoteMark,offlineMark].map(markColor)),
        Array(3).fill(await markColor(remoteMark)));
      assert.equal(await remoteMark.locator('.am-machine-signal').count(),0);
      assert.equal(await browserPreview.locator('.am-shell').evaluate(shell=>
        shell.getBoundingClientRect().top-shell.closest('.am-window').getBoundingClientRect().top),1);
      await toggle.click();
      const filter=await browserPreview.locator('#agent-filter + .am-select-trigger').boundingBox();
      const button=await toggle.boundingBox();
      assert(filter.y>=button.y+button.height+12);
      assert.deepEqual(await browserPreview.locator('#thread .am-message-group').first().evaluate(message=>{
        const pane=message.closest('.am-chat').getBoundingClientRect();
        const chat=message.getBoundingClientRect();
        const footer=document.querySelector('.am-chat-footer').getBoundingClientRect();
        return [chat.left-pane.left,pane.right-chat.right,chat.left-footer.left,footer.right-chat.right];
      }),[24,24,0,0]);
      await toggle.click();
      await browserPreview.locator('#task-panel').waitFor({state:'hidden'});
      await browserPreview.setViewportSize({width:450,height:720});
      const plus=await browserPreview.locator('#task-new').boundingBox();
      const narrowToggle=await toggle.boundingBox();
      assert(plus.y+plus.height<=narrowToggle.y);
      await toggle.click();
      const narrowArchive=browserPreview.locator('#task-panel');
      await narrowArchive.waitFor();
      const toolbar=await browserPreview.locator('.am-task-toolbar').boundingBox();
      assert.equal((await narrowArchive.boundingBox()).y,toolbar.y+toolbar.height);
    }finally{await browserPreview.close();}

    let addedProject=null;
    const compactPreview=await open(projects,{width:450,height:720},'light',(url,p)=>{
      if(url.pathname==='/api/pick')return {json:{ok:true,path:'/Проекты/Черновики'}};
      if(url.pathname==='/api/project-create'){
        addedProject=JSON.parse(seen.at(-1).body);
        return {json:{ok:true}};
      }
      if(url.pathname==='/api/window')return {json:{...reply(url,p,addedProject?[...projects,addedProject]:projects),coordinator_link:{
        state:'unknown',detail:'Файл настроек проекта недоступен. Проверьте разрешения на папку проекта и попробуйте подключиться ещё раз.',
      }}};
    },true);
    try{
      const plus=compactPreview.getByRole('button',{name:'Новая задача',exact:true});
      await plus.waitFor();
      assert.equal(await compactPreview.locator('.am-project').evaluate(node=>node.scrollWidth>node.clientWidth),false);
      assert.equal(await compactPreview.locator('body').evaluate(node=>node.scrollWidth>innerWidth),false);
      await plus.click();
      await compactPreview.locator('#task-draft-text').waitFor();
      await compactPreview.locator('#task-draft-text').fill('Черновик');
      await compactPreview.locator('#settings-open').click();
      await compactPreview.locator('#settings-menu-open').click();
      await compactPreview.waitForFunction(()=>document.activeElement.id==='settings-title');
      const closeSettings=compactPreview.locator('#settings-close');
      assert.equal(await closeSettings.evaluate(n=>n.matches(':hover,:focus-visible')),false);
      await closeSettings.hover();
      assert(await closeSettings.evaluate(n=>n.matches(':hover')));
      await compactPreview.mouse.move(1,1);
      // WebKit's default Mac keyboard setting reaches buttons with Option-Tab.
      await compactPreview.keyboard.press(engine==='webkit'?'Alt+Tab':'Tab');
      assert(await closeSettings.evaluate(n=>n.matches(':focus-visible')));
      const modal=compactPreview.locator('#settings-dialog');
      await modal.waitFor();
      assert.equal(await modal.evaluate(node=>node.scrollWidth>node.clientWidth),false);
      const nav=modal.locator('.am-settings-nav');
      assert.deepEqual(await nav.locator(':scope > *').evaluateAll(items=>items.map(item=>item.dataset.tab||item.localName)),['project','agents','server','hr','settings','voice','notifications']);
      assert.deepEqual(await nav.locator('hr').evaluate(line=>{
        const bounds=line.getBoundingClientRect();
        const navBounds=line.parentElement.getBoundingClientRect();
        const before=line.previousElementSibling.getBoundingClientRect();
        const after=line.nextElementSibling.getBoundingClientRect();
        return [bounds.left>navBounds.left,bounds.right<navBounds.right,bounds.top>=before.bottom,bounds.bottom<=after.top,bounds.height];
      }),[true,true,true,true,1]);
      assert.deepEqual(await modal.locator('.am-settings-nav [data-tab] > svg').evaluateAll(icons=>icons.map(icon=>{
        const {width,height}=icon.getBoundingClientRect();
        return [width,height,icon.getAttribute('aria-hidden')];
      })),Array(6).fill([16,16,'true']));
      await modal.locator('[data-tab=server]').click();
      const name=modal.getByRole('textbox',{name:'Имя в сети',exact:true});
      const nameLabel=modal.locator('label[for=computer-name] > span');
      await expectCentered(nameLabel,name);
      assert((await name.boundingBox()).x>(await nameLabel.boundingBox()).x);
      await modal.locator('[data-tab=project]').click();
      const plugin=modal.locator('#coord-box .am-coord-row').first();
      const subtitle=plugin.locator('.am-coord-detail');
      await subtitle.waitFor();
      assert(await subtitle.evaluate(node=>node.clientHeight>parseFloat(getComputedStyle(node).lineHeight)));
      await expectCentered(plugin.locator('.am-access-text'),plugin.locator('button'));
      await modal.locator('#settings-close').click();
      await compactPreview.locator('#stats-open').click();
      const statisticsDialog=compactPreview.locator('#stats-dialog');
      await statisticsDialog.waitFor();
      assert.equal(await modal.isVisible(),false);
      await total(compactPreview,'103578');
      await statisticsDialog.locator('#stats-close').click();
      assert.equal(await compactPreview.locator('#task-draft-text').inputValue(),'Черновик');
      await select(compactPreview,'task-draft-project','Открыть папку…');
      await compactPreview.waitForFunction(()=>document.getElementById('project-folder').value==='/Проекты/Черновики');
      await compactPreview.locator('#project-name').fill('Черновики');
      await compactPreview.locator('#project-save').click();
      await compactPreview.locator('#project-dialog').waitFor({state:'hidden'});
      await compactPreview.waitForFunction(()=>document.getElementById('task-draft-project').value==='Черновики');
      assert.deepEqual(addedProject,{name:'Черновики',folder:'/Проекты/Черновики'});
      assert.equal(await compactPreview.locator('#task-draft-text').inputValue(),'Черновик');
      assert.equal(await compactPreview.locator('#task-draft-send').isEnabled(),true);
      assert.deepEqual(await compactPreview.locator('#task-draft .am-compose-field').evaluate(field=>{
        const box=field.getBoundingClientRect();
        const add=field.querySelector('#task-draft-add').getBoundingClientRect();
        const send=field.querySelector('#task-draft-send').getBoundingClientRect();
        const microphone=field.querySelector('.am-dictation-button');
        const mic=microphone.getBoundingClientRect();
        const input=field.querySelector('textarea').getBoundingClientRect();
        return [add.left-box.left,box.right-mic.right,box.bottom-send.bottom,add.top-box.top,input.width>32,
          mic.width,mic.left-send.right,getComputedStyle(microphone).borderRadius];
      }),[9,9,9,9,true,32,8,'12px']);
    }finally{await compactPreview.close();}

    const single=await open(projects.slice(0,1),{width:1100,height:706},'light');
    assert.equal(await split(single).isVisible(),false);
    assert.equal(await single.locator('#project-column-second').isVisible(),false);
    assert.equal(await single.locator('.am-machine-project').count(),0);
    await single.locator('[data-tab=stats]').click();
    await total(single,'1234');
    assert.equal(await single.locator('#stats-project-filter').isVisible(),false);
    await single.close();

    const combined=await open(projects,{width:1197,height:706},'dark',(url,p)=>{
      if(['/api/task-hide-history','/api/task-hide'].includes(url.pathname))return {json:{ok:true}};
      if(url.pathname==='/api/task'&&[toolDone.id,toolOlder.id].includes(url.searchParams.get('id'))){
        const task=url.searchParams.get('id')===toolOlder.id?toolOlder:toolDone;
        return {json:{task,items:[{kind:'text',author:task.agent,at:iso(2),text:'Сообщение из tools'}]}};
      }
      if(p!=='tools')return;
      const result=reply(url,p,projects),computer=url.searchParams.get('computer');
      if(url.pathname==='/api/task-history')return {json:{tasks:[toolOlder]}};
      if(url.pathname==='/api/window'||url.pathname==='/api/project-activity'&&url.searchParams.get('history')==='1'){
        return {json:{...result,tasks:[...result.tasks,...(!computer?[toolDone]:[])],shared:[toolShared],history_paged:true,history_next:computer?'':toolDone.id}};
      }
    });
    const list=combined.locator('#task-list');
    const task=(title)=>list.getByText(title,{exact:true});
    const gameTasks=list.getByRole('region',{name:'Игра'}),toolsTasks=list.getByRole('region',{name:'Инструменты'});
    assert.equal(await task('Проверка файлов').count(),0);
    await split(combined).click();
    await gameTasks.getByText('Звуки меню',{exact:true}).waitFor();
    await toolsTasks.getByText('Готовый отчёт',{exact:true}).waitFor();
    await toolsTasks.getByRole('button',{name:'Показать ещё 10'}).click();
    await task('Старый отчёт').waitFor();
    assert(seen.some(r=>r.path==='/api/task-history'&&r.params.get('project')==='tools'&&r.params.get('before')==='tools-done'&&!r.params.get('computer')));
    assert.equal(await chat(combined,'game').isVisible(),true);
    await task('Старый отчёт').click();
    await chat(combined,'tools').waitFor();
    await task('Старый отчёт').waitFor();
    await task('Экран настроек').click();
    await chat(combined,'game').waitFor();
    await toolsTasks.getByText('Отчёт другого компьютера',{exact:true}).click();
    await combined.locator('#thread').getByText('Общий результат',{exact:true}).waitFor();
    await gameTasks.getByText('Проверка навигации',{exact:true}).waitFor();
    await cells(combined,'pc1').nth(0).locator('.am-machine-name').click();
    await toolsTasks.waitFor({state:'hidden'});
    await task('Проверка навигации').waitFor();
    assert.deepEqual(await list.locator('.am-task-title').allTextContents(),['Проверка навигации']);
    await cells(combined,'pc1').nth(0).locator('.am-machine-name').click();
    await toolsTasks.getByText('Проверка файлов',{exact:true}).waitFor();
    await gameTasks.getByText('Экран настроек',{exact:true}).waitFor();
    await cells(combined,'linux').nth(1).locator('.am-machine-name').click();
    await gameTasks.waitFor({state:'hidden'});
    await task('Проверка файлов').waitFor();
    assert.deepEqual(await list.locator('.am-task-title').allTextContents(),['Проверка файлов']);
    await cells(combined,'linux').nth(1).locator('.am-machine-name').click();
    await gameTasks.getByText('Экран настроек',{exact:true}).waitFor();
    await task('Экран настроек').click();
    await chat(combined,'game').waitFor();
    await toolsTasks.getByText('Готовый отчёт',{exact:true}).waitFor();
    assert.equal(await combined.locator('.am-machine-project[aria-pressed=true]').count(),0);
    await toolsTasks.getByRole('button',{name:'Убрать все',exact:true}).click();
    await combined.locator('#confirm-go').click();
    await combined.locator('#confirm-dialog').waitFor({state:'hidden'});
    const cleared=seen.findLast(r=>r.path==='/api/task-hide-history');
    assert.deepEqual(JSON.parse(cleared.body),{project:'tools',agent:'',computer:''});
    await select(combined,'project-select-second','Сайт');
    await task('Подготовка сайта').waitFor();
    assert.equal(await toolsTasks.count(),0);
    await split(combined).click();
    assert.equal(await task('Подготовка сайта').count(),0);
    assert.equal(await task('Экран настроек').count(),1);
    await combined.close();

    const available=[...projects];
    let loadTools;
    const toolsActivity=new Promise(resolve=>{loadTools=resolve;});
    const page=await open(available,{width:1197,height:706},'dark',
      (url,project)=>{
        if(url.pathname==='/api/project-activity'&&project==='tools')return toolsActivity;
        if(url.pathname==='/api/self-update')return {json:{installed_version:'1.0.8',version:'1.0.9',state:'available'}};
      });
    assert.equal(await card(page,'local').count(),1);
    await card(page,'pc1').getByText('ждёт ответа').waitFor();
    const stableCards=['local','pc1','pc2'];
    const cardSizes=()=>Promise.all(stableCards.map(id=>card(page,id).boundingBox()));
    const singleSizes=await cardSizes();
    await split(page).click();
    await cells(page,'pc2').nth(1).getByText('Codex',{exact:true}).waitFor();
    assert.equal(await cells(page,'pc2').nth(1).getAttribute('title'),'Загружаем статусы…');
    assert.equal(await card(page,'vps').getByText('Агенты не подключены',{exact:true}).count(),2);
    const coordinatorRole=card(page,'local').locator('.am-machine-name').getByText('координатор',{exact:true});
    assert.equal(await coordinatorRole.count(),0);
    loadTools();
    await cells(page,'local').nth(1).getByText('ждёт ответа').waitFor();
    await coordinatorRole.waitFor();
    assert.match(await coordinatorRole.getAttribute('title'),/Инструменты$/);
    assert.equal(await card(page,'vps').getByText('сервер',{exact:true}).count(),1);
    assert.equal(await chat(page,'game').isVisible(),true);
    await cells(page,'local').nth(0).locator('.am-agent-parallel summary').waitFor();
    const roster=cell=>cell.locator('[data-provider]').evaluateAll(lines=>lines.map(line=>line.dataset.provider));
    for(const id of ['local','pc1','pc2','linux']){
      assert.deepEqual(await roster(cells(page,id).nth(0)),await roster(cells(page,id).nth(1)),id+' agent roster');
    }
    assert.equal(await cells(page,'linux').nth(0).getByText('Codex',{exact:true}).count(),1);
    assert.equal(await cells(page,'linux').nth(0).locator('.am-agent-run').count(),0);
    assert.equal(await cells(page,'linux').nth(1).locator('.am-agent-run[data-provider=codex]').count(),1);
    assert.equal(await card(page,'vps').getByText('Агенты не подключены',{exact:true}).count(),2);
    assert.equal(await page.locator('#machines').getByText('Нет в проекте',{exact:true}).count(),0);
    const splitSizes=await cardSizes();
    assert(splitSizes.every((size,i)=>size.width>singleSizes[i].width));
    assert.deepEqual(splitSizes.map(size=>size.height),singleSizes.map(size=>size.height),
      'switching to two project columns should preserve the height of equivalent cards');
    assert.equal(await page.locator('#machines .am-machine-card').count(),5);
    assert.equal(await cells(page,'local').count(),2);
    const [leftTile,rightTile]=await cells(page,'local').all();
    const [left,right]=await Promise.all([leftTile.boundingBox(),rightTile.boundingBox()]);
    const [firstMenu,secondMenu]=await Promise.all(['project-select','project-select-second']
      .map(id=>page.locator('button[aria-controls="'+id+'-menu"]').boundingBox()));
    const gap=right.x-left.x-left.width;
    assert(gap>0);
    assert(Math.abs(gap-(secondMenu.x-firstMenu.x-firstMenu.width))<0.1);
    assert.equal(left.height,right.height);
    assert(await cells(page,'local').evaluateAll(tiles=>tiles.every(tile=>parseFloat(getComputedStyle(tile).borderTopLeftRadius)>0)));
    assert.equal(await cells(page,'pc1').nth(0).getByText('ПК-1',{exact:true}).count(),1);
    assert.equal(await cells(page,'pc1').nth(0).locator('.am-machine-version').count(),0);
    assert.equal(await cells(page,'pc1').nth(1).getByText('v1.0.5',{exact:true}).count(),1);
    await cells(page,'pc1').nth(1).getByRole('button',{name:'Обновить версию'}).click();
    await page.locator('#confirm-dialog').getByText('Обновить ПК-1 до v1.0.9?').waitFor();
    await page.locator('#confirm-cancel').click();
    await cells(page,'pc1').nth(0).getByText('ПК-1',{exact:true}).click({button:'right'});
    const peerMenu=page.locator('#device-menu');
    await peerMenu.getByText('v1.0.5',{exact:true}).waitFor();
    await peerMenu.getByRole('menuitem',{name:'Обновить версию'}).click();
    await page.locator('#confirm-dialog').getByText('Обновить ПК-1 до v1.0.9?').waitFor();
    await page.locator('#confirm-cancel').click();
    assert.equal(await cells(page,'pc1').nth(1).getAttribute('aria-pressed'),'false');
    assert.equal(await chat(page,'game').isVisible(),true);
    await page.locator('#list-toggle').click();
    assert.equal(await page.locator('#task-panel').isVisible(),false);
    assert.equal(await chat(page,'game').isVisible(),true);
    await page.locator('#list-toggle').click();
    assert.equal(await page.locator('#task-panel').isVisible(),true);
    assert.equal(await page.locator('#machines').getByText('Параллельная задача',{exact:true}).count(),0);
    const closedCard=await card(page,'local').boundingBox();
    const otherAgent=cells(page,'local').nth(1).locator('.am-agent-line').first();
    const otherAgentTop=(await otherAgent.boundingBox()).y;
    await cells(page,'local').nth(0).locator('summary').click();
    assert.equal(await cells(page,'local').nth(0).locator('details[open]').count(),1);
    assert.equal(await cells(page,'local').nth(0).locator('.am-agent-model[title]').count(),0);
    assert((await card(page,'local').boundingBox()).height>closedCard.height);
    assert.equal((await otherAgent.boundingBox()).y,otherAgentTop);
    assert.equal(await cells(page,'local').nth(0).getAttribute('aria-pressed'),'false');
    if(output)await page.screenshot({path:path.join(output,'messenger-t316-expanded.png')});
    await cells(page,'local').nth(0).locator('summary').click();
    assert.equal(await chat(page,'game').isVisible(),true);
    await page.mouse.move(810,5);
    if(output)await page.screenshot({path:path.join(output,'messenger-t316-projects.png')});

    await page.locator('#answer-text').fill('Черновик в первом проекте');
    await page.locator('button[aria-controls=project-select-second-menu]').click();
    assert.equal(await page.locator('#project-select-second-menu').getByRole('option',{name:'Игра',exact:true}).count(),0);
    await page.locator('#project-select-second-menu').getByRole('option',{name:'Сайт',exact:true}).click();
    await cells(page,'local').nth(1).locator('.am-agent-run').waitFor();
    await coordinatorRole.waitFor({state:'detached'});
    assert.equal(await chat(page,'game').isVisible(),true);
    assert.equal(await page.locator('#answer-text').inputValue(),'Черновик в первом проекте');
    await page.locator('#answer-text').fill('');
    await select(page,'project-select-second','Инструменты',true);
    await cells(page,'local').nth(1).getByText('ждёт ответа').waitFor();
    await page.locator('[data-tab=stats]').click();
    await total(page,'3579');
    assert.equal(await page.locator('button[aria-controls=stats-project-menu]').innerText(),'Выбранные проекты');
    await page.mouse.move(810,5);
    if(output)await page.screenshot({path:path.join(output,'messenger-t316-statistics.png')});
    await page.locator('#stats-export').click();
    await page.locator('#stats-export-status').getByText(/Файл сохранён/).waitFor();
    const exportBody=JSON.parse(seen.findLast(r=>r.path==='/api/usage-export').body);
    assert.deepEqual(exportBody.projects,['game','tools']);
    assert.equal(exportBody.project,undefined);
    await select(page,'stats-project','Инструменты');
    await total(page,'2345');
    assert.equal(seen.findLast(r=>r.path==='/api/usage-stats').params.get('project'),'tools');
    await page.locator('[data-tab=tasks]').click();
    assert.equal(await chat(page,'game').isVisible(),true);
    await page.locator('[data-tab=stats]').click();
    await select(page,'stats-project','Выбранные проекты');
    await total(page,'3579');
    const statsTask=page.locator('#stats-top tr').filter({hasText:'Экспорт отчёта'});
    const taskButton=statsTask.locator('.am-stats-task-text');
    assert.deepEqual(await taskButton.evaluate(button=>{
      const card=button.closest('.am-card'),style=getComputedStyle(card);
      const last=card.querySelector('#stats-top tr:last-child').getBoundingClientRect();
      const bottom=card.getBoundingClientRect().bottom-parseFloat(style.borderBottomWidth);
      return [style.paddingBlockStart,style.paddingInlineStart,bottom-last.bottom];
    }),['12px','12px',12]);
    const dateCell=statsTask.locator('td').first();
    await dateCell.hover();
    assert.deepEqual(await taskButton.evaluate(button=>{
      const row=button.closest('tr'),highlight=getComputedStyle(row.cells[0]);
      const title=button.firstElementChild.getBoundingClientRect();
      const header=button.closest('table').tHead.rows[0].cells[1];
      const titleColumnStart=header.getBoundingClientRect().left+parseFloat(getComputedStyle(header).paddingLeft);
      const [first,second]=row.parentElement.rows;
      const gap=second.getBoundingClientRect().top-first.getBoundingClientRect().bottom;
      return [highlight.paddingBlockStart,highlight.paddingBlockEnd,highlight.borderBlockStartWidth,highlight.borderBlockEndWidth,title.left-titleColumnStart,gap];
    }),['2px','2px','0px','0px',0,4]);
    await dateCell.click();
    await chat(page,'tools').waitFor();
    await cells(page,'local').nth(0).press('Enter');
    await chat(page,'game').waitFor();
    assert.equal(await card(page,'local').getAttribute('aria-pressed'),null);
    assert.equal(await cells(page,'local').nth(0).getAttribute('aria-pressed'),'true');
    const localCard=card(page,'local');
    await page.mouse.move(810,5);
    const pcTiles=cells(page,'pc1');
    assert.deepEqual(await fills(pcTiles.nth(0)),await fills(pcTiles.nth(1)));
    const neutralFill=await fills(rightTile);
    const selectedFill=await fills(leftTile);
    assert.notDeepEqual(selectedFill,neutralFill);
    const clickHeading=async(id,right)=>{
      const heading=cells(page,id).nth(right?1:0).locator('.am-machine-name');
      const {width,height}=await heading.boundingBox();
      await heading.click({position:{x:width*.25,y:height/2}});
    };
    await clickHeading('local',true);
    await chat(page,'tools').waitFor();
    assert.equal(await cells(page,'local').nth(1).getAttribute('aria-pressed'),'true');
    await page.mouse.move(810,5);
    assert.deepEqual(await fills(leftTile),neutralFill);
    assert.deepEqual(await fills(rightTile),selectedFill);
    const cardBeforeHover=await localCard.boundingBox();
    for(const part of ['.am-machine-name','.am-machine-body']){
      await leftTile.locator(part).hover();
      const hoveredFill=await fills(leftTile);
      assert(hoveredFill.every((color,index)=>color!==neutralFill[index]));
      assert.deepEqual(await fills(rightTile),selectedFill);
      await rightTile.locator(part).hover();
      assert.deepEqual(await fills(leftTile),neutralFill);
      assert.deepEqual(await fills(rightTile),selectedFill);
    }
    assert.deepEqual(await localCard.boundingBox(),cardBeforeHover);
    const gapX=cardBeforeHover.x+cardBeforeHover.width/2;
    for(const inset of [2,cardBeforeHover.height/2,cardBeforeHover.height-2]){
      const y=cardBeforeHover.y+inset;
      assert.equal(await page.evaluate(([x,y])=>!!document.elementFromPoint(x,y)?.closest('.am-machine-project'),[gapX,y]),false);
      await page.mouse.click(gapX,y);
      assert.deepEqual(await fills(leftTile),neutralFill);
      assert.equal(await rightTile.getAttribute('aria-pressed'),'true');
    }
    if(output){
      await page.mouse.move(810,5);
      await page.screenshot({path:path.join(output,'messenger-t318-split.png')});
    }
    const selectedSizes=await cardSizes();
    assert.deepEqual(selectedSizes.map(size=>size.height),splitSizes.map(size=>size.height));
    await clickHeading('linux',true);
    await page.locator('#task-list').getByText('Проверка файлов',{exact:true}).waitFor();
    assert.equal(await cells(page,'linux').nth(1).getAttribute('aria-pressed'),'true');
    assert.equal(await cells(page,'local').nth(1).getAttribute('aria-pressed'),'false');
    assert(seen.some(r=>r.path==='/api/window'&&r.params.get('project')==='tools'&&r.params.get('computer')==='linux'));
    await clickHeading('local',false);
    await chat(page,'game').waitFor();
    await select(page,'project-select','Сайт');
    await chat(page,'site').waitFor();
    assert.equal(await page.locator('.am-machine-project[aria-pressed=true]').count(),0);
    await select(page,'project-select','Игра');
    await chat(page,'game').waitFor();
    assert.equal(await cells(page,'local').nth(0).getAttribute('aria-pressed'),'true');
    await split(page).click();
    assert.equal(await cells(page,'local').count(),0);
    assert.equal(await card(page,'local').getAttribute('aria-pressed'),'true');
    const selectedBody=await card(page,'local').evaluate(card=>getComputedStyle(card).backgroundColor);
    assert.notEqual(selectedBody,await card(page,'pc1').evaluate(card=>getComputedStyle(card).backgroundColor));
    assert.equal(await chat(page,'game').isVisible(),true);
    if(output){
      await page.mouse.move(810,5);
      await page.screenshot({path:path.join(output,'messenger-t318-single.png')});
    }
    await page.locator('[data-tab=stats]').click();
    await total(page,'1234');
    await split(page).click();
    await total(page,'3579');
    available.splice(1);
    await split(page).waitFor({state:'hidden'});
    await total(page,'1234');
    assert.equal(await page.locator('#stats-project-filter').isVisible(),false);
    await page.close();

    const statistics=await open(projects,{width:1197,height:706},'dark');
    await split(statistics).click();
    await statistics.locator('[data-tab=stats]').click();
    await total(statistics,'3579');
    const statisticsProject=statistics.locator('button[aria-controls=stats-project-menu]');
    const lastStatisticsQuery=()=>seen.findLast(r=>r.path==='/api/usage-stats').params;
    for(const [index,name,label,tokens] of [[0,'game','Игра','321'],[1,'tools','Инструменты','654'],[0,'game','Игра','321']]){
      await cells(statistics,'pc1').nth(index).locator('.am-machine-body').click();
      await total(statistics,tokens);
      assert.equal(await statisticsProject.innerText(),label);
      assert.equal(lastStatisticsQuery().get('project'),name);
      assert.equal(lastStatisticsQuery().get('computer'),'pc1');
      assert.equal(lastStatisticsQuery().has('projects'),false);
    }
    await cells(statistics,'pc1').nth(0).press('Enter');
    await total(statistics,'1234');
    assert.equal(await statisticsProject.innerText(),'Игра');
    assert.equal(lastStatisticsQuery().get('computer'),'');
    await select(statistics,'stats-project','Выбранные проекты');
    await total(statistics,'3579');
    await statistics.close();

    const narrow=await open(projects,{width:600,height:720},'light');
    await split(narrow).click();
    await cells(narrow,'local').nth(1).getByText('ждёт ответа').waitFor();
    assert.equal(await narrow.locator('#project-columns').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    assert.equal(await narrow.locator('body').evaluate(el=>el.scrollWidth>innerWidth),false);
    assert.equal(await split(narrow).evaluate(el=>el.getBoundingClientRect().height),28);
    const divider=await cells(narrow,'local').nth(1).evaluate(el=>getComputedStyle(el,'::before').content);
    assert.equal(divider,'none');
    await narrow.mouse.move(590,5);
    assert.deepEqual(await fills(cells(narrow,'local').nth(0)),await fills(cells(narrow,'local').nth(1)));
    await narrow.locator('[data-tab=agents]').click();
    assert.equal(await narrow.locator('[data-screen=agents]').isVisible(),true);
    await narrow.locator('[data-tab=server]').click();
    assert.equal(await narrow.locator('[data-screen=server]').isVisible(),true);
    await narrow.close();

    let busy=true,outdated=true;
    const restartPage=await open(projects,{width:1197,height:706},'light',url=>{
      if(url.pathname==='/api/client-info')return {json:{client:'running',restart:true,outdated}};
      if(url.pathname==='/api/restart-client'){
        if(busy)return {status:409,json:{ok:false,state:'confirm',running:1,known:true,tasks:[]}};
        outdated=false;
        return {json:{ok:true}};
      }
    });
    const restartDialog=restartPage.locator('#restart-dialog');
    const waitStatus=restartPage.locator('#restart-wait-show');
    await restartPage.locator('#restart-go').click();
    await restartDialog.waitFor({state:'hidden'});
    await waitStatus.waitFor();
    await select(restartPage,'project-select','Инструменты');
    await chat(restartPage,'tools').waitFor();
    await waitStatus.click();
    await restartDialog.getByRole('button',{name:'Закрыть',exact:true}).click();
    await restartDialog.waitFor({state:'hidden'});
    assert.deepEqual(await restartPage.evaluate(()=>window.nativeAppMessages),[]);
    busy=false;
    await waitStatus.waitFor({state:'hidden',timeout:11000});
    const restartCalls=seen.filter(r=>r.path==='/api/restart-client').map(r=>JSON.parse(r.body));
    assert(restartCalls.length>=3&&restartCalls.every(call=>call.confirm===false));
    assert.equal(restartCalls.at(-1).project,'tools');
    assert.equal(await chat(restartPage,'tools').isVisible(),true);
    await restartPage.close();
    assert.deepEqual(errors,[]);
    console.log(engine+': sidebar and archive, direct tasks, drag and keyboard, project split, chat transitions, statistics, agents, restart and narrow layouts passed');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

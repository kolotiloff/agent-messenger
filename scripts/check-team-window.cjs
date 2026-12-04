// Exercise three isolated loopback networks and three paired desktop clients.
// KOTEL_TEST_BINARY is cmd/messenger; KOTEL_TEAM_WORKER is the compiled
// internal/supervisor test binary. Both must be built from the same checkout.
const {strict: assert} = require('node:assert');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const {spawn, execFile} = require('node:child_process');
const {once} = require('node:events');
const {promisify} = require('node:util');
const execute = promisify(execFile);
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function freePort() {
  const listener = net.createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return port;
}

(async () => {
  const program=process.env.KOTEL_TEST_BINARY, worker=process.env.KOTEL_TEAM_WORKER;
  assert(program && worker, 'supply the Kotel binary and fake worker');
  const base=path.join(os.homedir(),'AgentMessengerTest');
  await fs.mkdir(base,{recursive:true});
  const run=await fs.mkdtemp(path.join(base,'team-ui-'));
  const children=[];
  const browser=await playwright[process.env.BROWSER_ENGINE || 'chromium'].launch();
  async function network(label,computer,parent){
    const home=path.join(run,label), root=path.join(home,'data'), checkout=path.join(home,'game');
    await fs.mkdir(checkout,{recursive:true});
    await fs.writeFile(path.join(checkout,'REVISION'),'fixture-r17');
    const env={...process.env,HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:home,XDG_DATA_HOME:home,PATH:'/usr/bin:/bin',
      MESSENGER_TASK_FIXTURE:label==='Source'?'report':'team-report',MESSENGER_TASK_LOG:path.join(home,'launches'),MESSENGER_TASK_DIR:home};
    const args=['--root',root];
    const cli=(...tail)=>execute(program,[...args,...tail],{env});
    function start(...tail){
      const child=spawn(program,[...args,...tail],{env,stdio:['ignore','pipe','ignore']});
      children.push(child);return child;
    }
    await cli('project-add','--name','Game','--folder',checkout);
    if(label==='Source'){
      const studio=path.join(home,'studio');
      await fs.mkdir(studio);
      await cli('project-add','--name','Studio','--folder',studio);
    }
    await cli('agent-set','--provider','claude','--cli',worker,'--profile','messenger-only');
    const supervisor=start('serve','--allow-tasks');
    let up=false;
    for(let i=0;i<100&&!up;i++){
      assert.equal(supervisor.exitCode,null,'isolated supervisor exited');
      try{await cli('server','status');up=true;}catch{await sleep(100);}
    }
    assert(up,'supervisor unavailable');
    const port=await freePort();
    if(!parent&&label!=='Source')await cli('server','enable','--port',String(port));
    await cli('server','rename','--name',computer);
    const ui=start('ui');
    const [url]=await once(ui.stdout,'data');
    const page=await browser.newPage({viewport:{width:1040,height:960},colorScheme:'dark'});
    page.setDefaultTimeout(15000);
    page.on('pageerror',error=>console.error(error.message));
    await page.goto(String(url).trim());
    await page.locator('#settings-open').click();
    await page.locator('#settings-menu-open').click();
    await page.getByRole('button',{name:'Сеть',exact:true}).click();
    if(parent){
      const {stdout}=await parent.cli('server','invite');
      const code=stdout.match(/^am1:\S+$/m)?.[0];
      assert(code,'device invitation missing');
      await page.locator('#member-code').fill(code);
      await page.locator('#member-connect').click();
      await page.locator('#member-joined').waitFor();
    }
    await page.locator('#team-tab-shared').click();
    if(label==='Source'){
      await page.locator('#team-tab-create').click();
      const notice=page.locator('#team-create-requirement');
      await notice.waitFor();
      assert.match(await notice.textContent(),/Чтобы создать команду, запустите сервер/);
      assert(await page.locator('#team-create-form button').isDisabled());
      await cli('server','enable','--port',String(port));
      await notice.waitFor({state:'hidden'});
    }
    return {page,port,home,cli};
  }
  async function choose(page,id,name){
    await page.locator('[aria-controls="'+id+'-menu"]').click();
    await page.locator('#'+id+'-menu').getByRole('option',{name,exact:true}).click();
  }
  async function nameNetwork(page,name){
    const field=page.locator('#team-local-name');
    await field.fill(name);
    const saved=page.waitForResponse(r=>r.url().endsWith('/api/server-action')&&r.request().postDataJSON()?.action==='team-rename-network');
    await field.blur();
    assert((await saved).ok());
  }
  try{
    const a=await network('Source','Workstation'), b=await network('Destination','Render Mac');
    await a.page.locator('#team-tab-create').click();
    const name=a.page.locator('#team-create-form [name=team]');
    const networkWidth=(await a.page.locator('#team-local-name').boundingBox()).width;
    assert.equal(await name.getAttribute('placeholder'),'Команда А');
    assert.equal(await name.inputValue(),'');
    assert.equal(await a.page.locator('#team-create-form input').count(),1);
    assert.equal((await name.boundingBox()).width,networkWidth);
    const creator=await network('DesignLaptop','Design Laptop',a);
    const pairedName=creator.page.locator('#team-local-name');
    await pairedName.waitFor();
    await creator.page.waitForFunction(()=>document.querySelector('#team-local-name').value==='Workstation');
    const observer=await network('Observer','Second paired desktop',a);
    await nameNetwork(creator.page,'Studio before enrollment');
    await observer.page.waitForFunction(()=>document.querySelector('#team-local-name').value==='Studio before enrollment');
    await a.page.waitForFunction(()=>document.querySelector('#team-local-name').value==='Studio before enrollment');
    await nameNetwork(observer.page,'');
    await creator.page.waitForFunction(()=>document.querySelector('#team-local-name').value==='Workstation');
    await creator.page.locator('#team-tab-create').click();
    await creator.page.locator('#team-create-form [name=team]').fill('Fixture team');
    const [created]=await Promise.all([
      creator.page.waitForResponse(r=>r.url().endsWith('/api/server-action')&&r.request().postDataJSON()?.action==='team-create'),
      creator.page.locator('#team-create-form button').click()
    ]);
    assert(created.ok());
    assert.equal(created.request().postDataJSON().name,'Fixture team');
    await creator.page.locator('#team-join-link').waitFor();
    await a.page.locator('#team-join-link').waitFor();
    await pairedName.fill('Concurrent edit');
    await nameNetwork(a.page,'Host rename');
    await creator.page.waitForResponse(r=>r.url().endsWith('/api/server?team=1'));
    assert.equal(await pairedName.inputValue(),'Concurrent edit');
    await pairedName.blur();
    await creator.page.locator('#team-status').getByText('Название сети изменилось. Проверьте текущее название.').waitFor();
    await creator.page.waitForFunction(()=>document.querySelector('#team-local-name').value==='Host rename');
    await nameNetwork(creator.page,'Design');
    await observer.page.waitForFunction(()=>document.querySelector('#team-local-name').value==='Design');
    const share=a.page.locator('#team-share');
    const invitation=await share.textContent();
    assert.equal(await creator.page.locator('#team-share').textContent(),invitation);
    assert(await creator.page.locator('#team-grant-card').isVisible());
    await creator.page.waitForFunction(()=>document.querySelector('#team-local-name').value==='Design');
    assert(await pairedName.isVisible());
    assert(await pairedName.isEditable());
    assert.equal(new URL(invitation).origin,'https://127.0.0.1:'+a.port);
    const lineStyle=node=>{
      const {whiteSpace,overflowX,textOverflow}=getComputedStyle(node);
      return [whiteSpace,overflowX,textOverflow];
    };
    assert.deepEqual(await share.evaluate(lineStyle),['nowrap','hidden','ellipsis']);
    assert(await share.evaluate(link=>link.scrollWidth>link.clientWidth),'long link is clipped within the card');
    await a.page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{
      configurable:true,value:{writeText:async value=>{window.copiedInvitation=value;}}
    }));
    await a.page.locator('[data-team-copy]').click();
    assert(await a.page.evaluate(expected=>window.copiedInvitation===expected,invitation),'copy uses the whole invitation');
    await a.page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw new DOMException('disabled','NotAllowedError');}}}));
    await a.page.locator('[data-team-copy]').click();
    await a.page.locator('[data-team-copy-status]').getByText('Ссылка выделена. Скопируйте её вручную.').waitFor();
    await a.page.waitForResponse(r=>r.url().endsWith('/api/server'));
    assert.equal(await share.textContent(),invitation);
    assert(await share.evaluate(link=>getSelection().toString()===link.textContent),'manual copy selection survives polling');
    const joiner=await network('ArtLaptop','Art Laptop',b);
    // The status read can fail while the network host still accepts enrollment.
    const teamStatusURL='**/api/server?team=1';
    const statusProblem='Проверка команды временно недоступна.';
    await joiner.page.route(teamStatusURL,async route=>{
      const response=await route.fetch();
      const status=await response.json();
      await route.fulfill({response,json:{...status,paired_team:{problem:statusProblem}}});
    });
    await joiner.page.locator('#team-paired-status').getByText(statusProblem,{exact:true}).waitFor();
    const joinInput=joiner.page.locator('#team-join-form [name=invitation]');
    assert.equal(await joinInput.getAttribute('type'),'text');
    await joinInput.fill(invitation);
    await joinInput.blur();
    const [whiteSpace,overflow,textOverflow]=await joinInput.evaluate(lineStyle);
    assert.equal(whiteSpace,'nowrap');
    assert(['hidden','clip'].includes(overflow),'native input clips its text');
    assert.equal(textOverflow,'ellipsis');
    assert((await joinInput.inputValue())===invitation,'paste preserves the whole invitation');
    await joiner.page.locator('[data-team-invite-preview]').getByText('Подключиться к команде «Fixture team»?',{exact:true}).waitFor();
    const joinButton=joiner.page.locator('#team-join-form button');
    assert(await joinButton.isEnabled(),'a failed status check must not disable Connect');
    await joinButton.click();
    await joiner.page.locator('#team-joined').waitFor();
    await joiner.page.unroute(teamStatusURL);
    assert.equal(await joiner.page.locator('[data-team-connected-name]').textContent(),'Fixture team');
    await joiner.page.waitForResponse(r=>r.url().endsWith('/api/server?team=1'));
    assert(await joiner.page.locator('#team-joined').isVisible());
    const teamStatus=joiner.page.locator('#team-link-status');
    assert.equal(await teamStatus.textContent(),'Подключено');
    assert(await teamStatus.evaluate(label=>label.classList.contains('am-good')));
    assert(await joiner.page.locator('[data-team-since]').getAttribute('datetime'));
    console.log('Verified team creation and joining from paired computers, including the reusable host invitation.');
    await b.page.locator('#team-joined').waitFor();
    await b.page.locator('#team-roster').getByText('Design',{exact:true}).first().waitFor();
    await nameNetwork(joiner.page,'Art');
    await joiner.page.waitForFunction(()=>document.querySelector('#team-local-name').value==='Art');
    const savePaired=async(mode)=>{
      const response=joiner.page.waitForResponse(r=>r.url().endsWith('/api/server-action')&&r.request().postDataJSON()?.action==='team-paired-policy');
      await choose(joiner.page,'team-policy',mode);
      const reply=await response;
      if(!reply.ok())throw new Error(mode+' '+(await reply.text()));
    };
    await joiner.page.waitForFunction(()=>!document.querySelector('#team-policy').disabled);
    await savePaired('Всегда разрешать');
    await b.page.waitForFunction(()=>document.querySelector('#team-policy').value==='allow');
    await savePaired('Не разрешать');
    await b.page.waitForFunction(()=>document.querySelector('#team-policy').value==='deny');
    await savePaired('Спрашивать каждый раз');
    await b.page.waitForFunction(()=>document.querySelector('#team-policy').value==='ask');
    await joiner.page.locator('[data-team-open=leave]').click();
    await joiner.page.locator('#confirm-go').click();
    await joiner.page.locator('#team-join-form').waitFor();
    await b.page.locator('#team-join-form').waitFor();
    await joiner.page.locator('#team-tab-local').click();
    await joiner.page.locator('#member-joined').waitFor();
    await joiner.page.locator('#team-tab-shared').click();
    await joinInput.fill(invitation);
    await joiner.page.locator('#team-join-form button').click();
    await joiner.page.locator('#team-joined').waitFor();
    assert.equal(await joiner.page.locator('#team-policy').inputValue(),'deny');
    await savePaired('Спрашивать каждый раз');
    const c=await network('Third','Build PC');
    await c.page.locator('[name=invitation]').fill(invitation);
    await c.page.locator('#team-join-form button').click();
    await c.page.locator('#team-joined').waitFor();
    await nameNetwork(c.page,'Build');
    await a.page.locator('#team-roster').getByText('Build',{exact:true}).first().waitFor();
    const teamTable=a.page.getByRole('table',{name:'Компьютеры команды'});
    assert.deepEqual(await teamTable.getByRole('columnheader').allTextContents(),['Название','Версия','Статус']);
    assert.equal(await teamTable.getByRole('button').count(),0);
    if(process.env.KOTEL_TEAM_TEST_VERSION){
      const peer=teamTable.getByRole('row',{name:/Build PC/});
      await peer.getByText('v'+process.env.KOTEL_TEAM_TEST_VERSION,{exact:true}).waitFor();
    }
    const rosterName=a.page.locator('#team-roster th[scope=rowgroup]').filter({hasText:/^Art$/});
    const nameStyle=node=>{const style=getComputedStyle(node);return [style.color,style.fontWeight];};
    const rosterStyle=await rosterName.evaluate(nameStyle);
    await c.page.locator('#settings-close').click();
    await b.page.locator('#settings-close').click();
    await a.page.locator('#settings-close').click();
    const heading=a.page.locator('#machines .am-team-sidebar-label').filter({hasText:/^Art$/});
    await heading.waitFor();
    assert.deepEqual(await heading.evaluate(nameStyle),rosterStyle);
    assert.equal(rosterStyle[1],'400');
    assert.equal(await heading.locator('button,svg,[aria-expanded]').count(),0);
    const sidebarInset=await heading.evaluate(el=>{
      const range=document.createRange();
      range.selectNodeContents(el);
      return el.nextElementSibling.querySelector('.am-machine-label').getBoundingClientRect().left-range.getBoundingClientRect().left;
    });
    assert.equal(sidebarInset,24);
    await a.page.getByRole('button',{name:'Новая задача',exact:true}).first().click();
    const select=a.page.locator('#task-draft-computer');
    await a.page.waitForFunction(()=>[...document.querySelector('#task-draft-computer').options].some(o=>o.dataset.network));
    await select.locator('xpath=following-sibling::button[1]').click();
    const menu=a.page.locator('#task-draft-computer-menu');
    const rows=await menu.locator(':scope > *').allTextContents();
    assert.deepEqual(rows.slice(-3),['Команда','Art','Render Mac']);
    const inset=await menu.evaluate(el=>{
      const pos=selector=>el.querySelector(selector).getBoundingClientRect().left;
      return pos('.am-team-target .am-select-option-label')-pos('.am-select-option .am-select-option-label');
    });
    assert.equal(inset,24);
    await menu.getByRole('option',{name:'Art / Render Mac'}).click();
    await a.page.locator('#task-draft-text').fill('You are the coordinator. Check this revision.');
    const recipient=await select.inputValue();
    assert(await a.page.locator('#task-draft-access').isDisabled());
    assert.equal(await a.page.locator('#task-draft-access').evaluate(button=>button.value),'standard');
    assert(await a.page.locator('#task-draft-add').isDisabled());
    await b.page.locator('#settings-open').click();
    await b.page.locator('#settings-menu-open').click();
    await b.page.getByRole('button',{name:'Сеть',exact:true}).click();
    await b.page.locator('#team-tab-shared').click();
    await choose(b.page,'team-policy','Не разрешать');
    await a.page.locator('#task-draft-status').getByText(/Выбранный компьютер команды недоступен/).waitFor({timeout:40000});
    assert.equal(await select.inputValue(),recipient);
    assert.equal(await a.page.locator('#task-draft-text').inputValue(),'You are the coordinator. Check this revision.');
    assert(await a.page.locator('#task-draft-send').isDisabled());
    const saved=b.page.waitForResponse(r=>r.url().endsWith('/api/server-action')&&r.request().postDataJSON()?.action==='team-policy');
    await choose(b.page,'team-policy','Спрашивать каждый раз');
    assert((await saved).ok());
    await b.page.locator('#settings-close').click();
    await a.page.waitForFunction(()=>!document.querySelector('#task-draft-send').disabled,null,{timeout:40000});
    assert.equal(await select.inputValue(),recipient);
    await a.page.locator('#task-draft-send').click();
    await b.page.locator('#team-request[open]').waitFor({timeout:40000});
    const grouping=a.page.locator('#sidebar-group');
    await a.page.getByRole('button',{name:'Новая задача',exact:true}).first().click();
    await a.page.locator('#task-draft-project').selectOption('Studio',{force:true});
    await a.page.locator('#task-draft-text').fill('Local storyboard');
    await a.page.locator('#task-draft-send').click();
    const tasks=a.page.locator('#machines button.am-sidebar-task');
    const task=tasks.filter({hasText:'You are the coordinator'});
    const localTask=tasks.filter({hasText:'Local storyboard'});
    await localTask.waitFor();
    const taskIDs=async()=> (await tasks.evaluateAll(rows=>rows.map(row=>row.dataset.motionTask))).sort();
    const originalIDs=await taskIDs();
    assert.equal(originalIDs.length,2);
    for(const width of [1040,840]){
      await a.page.setViewportSize({width,height:960});
      const geometry=new Map();
      for(const mode of ['computer','project','nested','project-computer','project','computer','project-computer','nested']){
        const option=await grouping.locator('option[value="'+mode+'"]').textContent();
        await a.page.locator('[aria-controls=sidebar-group-menu]').click();
        await a.page.locator('#sidebar-group-menu').getByRole('option',{name:option,exact:true}).click();
        await task.waitFor();
        assert.deepEqual(await taskIDs(),originalIDs,mode);
        assert.equal(await task.count(),1,mode);
        // Resolve the row and its parents in the same browser turn as the roster.
        const tree=await task.evaluateAll(([el])=>({
          folder:el.closest('.am-sidebar-folder')?.querySelector('.am-folder-heading > span')?.textContent,
          machine:el.closest('.am-machine-card')?.querySelector('.am-machine-label')?.textContent,
          localFolder:!!el.closest('#machines > .am-sidebar-folder'),
          networkFolder:el.closest('.am-team-sidebar-projects')?.firstElementChild.textContent,
          computerNetwork:el.closest('.am-machine-card')?.previousElementSibling?.textContent,
          team:document.querySelector('#machines .am-team-sidebar-title')?.textContent,
          networks:[...document.querySelectorAll('#machines .am-team-sidebar-label:not(.am-team-sidebar-title)')].map(label=>label.textContent),
          label:el.querySelector('.am-sidebar-task-title').textContent,
          local:document.querySelector('#machines > [aria-current=true] .am-machine-label')?.textContent,
          linked:[...document.querySelectorAll('#machines > .am-team-sidebar-label + .am-machine-card .am-machine-label')].map(label=>label.textContent),
          projects:[...document.querySelectorAll('#machines > .am-sidebar-folder .am-folder-heading > span:first-of-type')].map(label=>label.textContent)
        }));
        assert.equal(tree.folder,mode==='computer'?undefined:'Game',mode);
        const projectFirst=mode.startsWith('project');
        assert.equal(tree.localFolder,false,mode);
        assert.equal(tree.team,'Команда',mode);
        assert.deepEqual(tree.networks,['Art','Build'],mode);
        assert.equal(tree.local,projectFirst?undefined:'Workstation',mode);
        assert.deepEqual(tree.linked,projectFirst?[]:['Render Mac','Build PC'],mode);
        assert.equal(projectFirst?tree.networkFolder:tree.computerNetwork,'Art',mode);
        if(mode==='project')assert(tree.label.startsWith('Render Mac, '),mode);
        const localParent=await localTask.evaluateAll(([el])=>({
          folder:el.closest('.am-sidebar-folder')?.querySelector('.am-folder-heading > span')?.textContent,
          computer:el.closest('.am-machine-card')?.querySelector('.am-machine-label')?.textContent
        }));
        assert.equal(localParent.folder,mode==='computer'?undefined:'Studio',mode);
        assert.equal(localParent.computer,mode==='project'?undefined:'Workstation',mode);
        assert.deepEqual(tree.projects.sort(),projectFirst?['Game','Studio']:[],mode);
        const rowID=await task.getAttribute('data-motion-task');
        const snapshot=await a.page.waitForFunction(id=>{
          const el=[...document.querySelectorAll('#machines [data-motion-task]')].find(row=>row.dataset.motionTask===id);
          if(!el)return false;
          const list=document.querySelector('#machines');
          const rect=node=>node.getBoundingClientRect();
          const top=list.firstElementChild.querySelector('.am-machine-presence,.am-folder-heading svg');
          const parent=el.closest('.am-sidebar-task-rows').parentElement;
          const title=parent.matches('.am-sidebar-folder')?parent.querySelector('.am-folder-heading > span'):parent.parentElement.querySelector('.am-machine-label');
          if(!top||!title||[top,title,el.querySelector('.am-sidebar-task-title')].some(node=>!rect(node).width))return false;
          return {panel:rect(list).x,width:rect(list).width,firstIcon:rect(top).x,firstY:rect(top).y,
            title:rect(title).x,task:rect(el.querySelector('.am-sidebar-task-title')).x};
        },rowID);
        const positions=await snapshot.jsonValue();
        await snapshot.dispose();
        assert.equal(positions.task,positions.title,mode+' task and parent label must align');
        if(geometry.has(mode))assert.deepEqual(positions,geometry.get(mode),mode+' moved on returning');
        geometry.set(mode,positions);
        assert.equal(tree.machine,mode==='project'?undefined:'Render Mac',mode);
      }
      for(const axes of geometry.values()){
        assert.equal(axes.firstIcon,geometry.get('computer').firstIcon,'first icon column');
        assert.equal(axes.firstY,geometry.get('computer').firstY,'first icon height');
        assert.equal(axes.panel,geometry.get('computer').panel,'panel left edge');
        assert.equal(axes.width,geometry.get('computer').width,'panel width');
      }
      assert.equal(geometry.get('project').task,geometry.get('computer').task);
      assert.equal(geometry.get('nested').task,geometry.get('project-computer').task);
      assert.equal(geometry.get('nested').task-geometry.get('computer').task,24);
      const folder=a.page.locator('#machines .am-sidebar-folder .am-folder-heading').filter({hasText:'Game'});
      await folder.click();assert.equal(await task.isVisible(),false);
      await folder.click();assert.equal(await task.isVisible(),true);
      assert.equal(await task.locator('.am-sidebar-task-title').evaluateAll(([el])=>el.getBoundingClientRect().x),geometry.get('nested').task);
      console.log('Sidebar at '+width+' px: aligned headings, repeatable positions, 24 px per level.');
    }
    await a.page.locator('[aria-controls=sidebar-group-menu]').click();
    await a.page.locator('#sidebar-group-menu').getByRole('option',{name:'По проекту',exact:true}).click();
    async function filter(name){
      await a.page.locator('[aria-controls=project-select-menu]').click();
      await a.page.locator('#project-select-menu').getByRole('option',{name,exact:true}).click();
    }
    const folders=a.page.locator('#machines > .am-sidebar-folder > .am-folder-row .am-folder-heading > span:first-of-type');
    await filter('Studio');
    assert.deepEqual(await folders.allTextContents(),['Studio']);
    assert.equal(await task.count(),0);
    await a.page.locator('#machines .am-team-sidebar-title').waitFor();
    assert.deepEqual(await a.page.locator('.am-team-sidebar-projects > .am-team-sidebar-label').allTextContents(),['Art','Build']);
    assert.equal(await localTask.count(),1);
    await filter('Все проекты');
    await task.first().waitFor();
    assert.deepEqual((await folders.allTextContents()).sort(),['Game','Studio']);
    await task.click();
    await b.page.locator('#team-request button[value=allow]').click();
    await a.page.getByText('verified fixture-r17; coordinator operation denied',{exact:true}).first().waitFor({timeout:60000});
    const launches=(await fs.readFile(path.join(b.home,'launches'),'utf8')).trimEnd().split('\n').map(line=>JSON.parse(line));
    assert.equal(launches.filter(launch=>launch.worker_run).length,1,'the approved task launches exactly one worker');
    async function openTeam(page){
      await page.locator('#settings-open').click();
      await page.locator('#settings-menu-open').click();
      await page.getByRole('button',{name:'Сеть',exact:true}).click();
      await page.locator('#team-tab-shared').click();
      await page.locator('#team-tab-join').click();
    }
    await openTeam(a.page);await openTeam(b.page);
    await openTeam(c.page);
    for(const {page} of [a,b,c]){
      assert.equal(await page.locator('#team-joined [data-team-open]').count(),1);
      assert.equal(await page.getByRole('button',{name:'Распустить команду',exact:true}).count(),0);
    }
    await creator.page.locator('#team-tab-join').click();
    await creator.page.locator('[data-team-open=leave]').click();
    assert.equal(await creator.page.locator('#confirm-title').textContent(),'Отключить всю сеть от команды?');
    const dialog=creator.page.getByRole('alertdialog',{name:'Отключить всю сеть от команды?'});
    assert.deepEqual(await dialog.getByRole('button').allTextContents(),['Отмена','Отключить']);
    const cancelBox=await dialog.locator('#confirm-cancel').boundingBox(),goBox=await dialog.locator('#confirm-go.am-danger').boundingBox();
    assert(cancelBox.x+cancelBox.width<goBox.x && cancelBox.y===goBox.y);
    assert.equal(await dialog.evaluate(node=>getComputedStyle(node).paddingTop),'16px');
    await creator.page.locator('#confirm-cancel').click();
    await creator.page.locator('#team-joined').waitFor();
    await creator.page.locator('[data-team-open=leave]').click();
    await creator.page.locator('#confirm-go').click();
    await creator.page.locator('#team-join-form').waitFor({timeout:45000});
    await a.page.locator('#team-join-form').waitFor({timeout:45000});
    await Promise.all([b,c].map(({page})=>page.waitForFunction(()=>document.querySelectorAll('#team-roster tbody').length===1)));
    for(const {page} of [b,c])await page.locator('#team-joined').waitFor();
    await b.page.evaluate(()=>localStorage.setItem('messenger-lang','en'));
    await b.page.reload();
    assert.equal(await b.page.locator('#team-tab-shared').textContent(),'Team');
    assert.equal(await b.page.locator('#team-joined dt[data-i18n-context]').textContent(),'Team');
    assert.equal(await b.page.evaluate(()=>window.tr('Команда')),'Command');
    console.log('Verified shared settings menus, matching network labels, and creator departure on three networks.');
    console.log('Team window: invitation, scoped approval, grouped picker (24 px), one worker and originating conversation verified.');
  }finally{
    await browser.close();
    for(const child of children.reverse()){
      if(child.exitCode===null && child.signalCode===null){
        const stopped=once(child,'exit');child.kill('SIGTERM');await stopped;
      }
    }
  }
})().catch(error=>{console.error(error.message.replace(/#[a-f0-9]{64}/g,'#[private]'));process.exitCode=1;});

// Verify task tabs and comparisons against a fictional client.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {projects, reply} = require('./check-window-project-split.cjs');
const assets = path.resolve(__dirname, '../internal/localui/assets');

(async () => {
  const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const engine = process.env.BROWSER_ENGINE || 'chromium';
  const macTitlebar = process.env.MAC_TITLEBAR === '1';
  const browser = await playwright[engine].launch();
  try {
    const page = await browser.newPage({viewport:{width:1450,height:900},colorScheme:'dark'});
    page.setDefaultTimeout(6500);
    const jpeg=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=2;
      return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    const png=await page.evaluate(()=>{
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      canvas.width=240;canvas.height=160;
      ctx.fillStyle='#dce9f6';ctx.fillRect(0,0,240,160);
      ctx.fillStyle='#496887';ctx.fillRect(28,32,184,96);
      ctx.fillStyle='#f1b574';ctx.fillRect(52,86,32,28);ctx.fillRect(104,64,32,50);ctx.fillRect(156,42,32,72);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    const output=process.env.SCREENSHOT_DIR;
    if(output)await fs.mkdir(output,{recursive:true});
    const reads = [], writes = [], errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    let stoppedPrimary=false,resumedPrimary=false,remoteCoordinatorStage="",reportRevision=0,originalSecondDate;
    const reportAt=new Date().toISOString();
    const longMissingPath='D:\\Project\\Diagnostics\\'+'LongFolderName'.repeat(10)+'\\One.cs';
    const reportedMissingPath='Diagnostics/'+'LongFolderName'.repeat(10)+'/One.cs';
    let startedTask=null;
    let sentAttachmentNote=null;
    let pickedAttachments=[{path:'photo.png',data:png}];
    let updateBlocked=true;
    let showFirstFrame;
    const firstFrame=new Promise(resolve=>{showFirstFrame=resolve;});
    await page.addInitScript(macTitlebar => {
      if(window===window.top){
        window.amMacTitlebar=macTitlebar;
        window.dictationCommands=[];
        window.webkit={messageHandlers:{
          composerDictation:{postMessage:message=>window.dictationCommands.push(message)},
          titlebar:{postMessage:message=>{window.titlebarAreas=message;}},
        }};
      }
      const every = window.setInterval;
      window.setInterval = (callback, delay, ...args) => delay===2000
        ? every(() => { if(!window.pauseFixturePolling)callback(...args); },200)
        : every(callback,delay,...args);
    },macTitlebar);
    await page.context().route('http://127.0.0.1:18736/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) {
        if(url.pathname==='/api/client-info'&&!request.frame().parentFrame())
          return route.fulfill({json:{client:'running',restart:true,outdated:updateBlocked}});
        if (url.pathname==='/api/task') reads.push({id:url.searchParams.get('id'),pane:request.frame().parentFrame()!=null});
        if (request.method()==='POST') {
          writes.push({path:url.pathname, body:request.postDataJSON()});
          if(url.pathname==='/api/restart-client'&&updateBlocked)
            return route.fulfill({status:409,json:{ok:false,state:'confirm',running:1,known:true,tasks:[]}});
          if(url.pathname==='/api/task-file'){
            const file=request.postDataJSON().path;
            if(file.endsWith('.jpg'))return route.fulfill({json:{name:path.basename(file),format:'image',media_type:'image/jpeg',data:jpeg}});
            const markdown=file.endsWith('.md');
            return route.fulfill({json:{name:path.basename(file),path:'/fixture/'+file,format:markdown?'markdown':'text',text:markdown?'# Guide\n\n| InterchangeableLookSlot | Variant A coverage and remaining geometry |\n| --- | --- |\n| FaceGear | Detailed coverage across several groups of objects. More details after wrapping. |':'console.log("script");'}});
          }
          if(url.pathname==='/api/task-file-status')
            return route.fulfill({json:{ok:true,missing:request.postDataJSON().paths.filter(file=>file===longMissingPath||file===reportedMissingPath)}});
          if(url.pathname==='/api/pick')return route.fulfill({json:{ok:true,attachments:pickedAttachments}});
          if(url.pathname==='/api/task-start'){
            const payload=request.postDataJSON();
            const existing=reply(new URL('/api/window',url),payload.project,projects).tasks[0];
            startedTask={...existing,id:'draft-started',title:payload.text};
            return route.fulfill({json:{ok:true,result:startedTask.id}});
          }
          if(url.pathname==='/api/task-note'){
            const payload=request.postDataJSON();
            if(payload.task==='game-1'&&payload.attachments?.length){
              sentAttachmentNote={kind:'note',author:'owner',at:new Date().toISOString(),text:payload.text,
                attachments:payload.attachments.map(file=>file.path==='photo.png'
                  ? {path:file.path,image_id:'attachment|game-1|note.fixture|0'}
                  : {path:file.path,preview:Buffer.from(file.data,'base64').toString('utf8')})};
            }
          }
          return route.fulfill({json:{ok:true}});
        }
        if(url.pathname==='/api/task'&&startedTask&&url.searchParams.get('id')===startedTask.id)
          return route.fulfill({json:{task:startedTask,items:[{kind:'task',author:'owner',at:startedTask.created_at,text:startedTask.title}]}});
        if(url.pathname==='/api/task-image'){
          const data=url.searchParams.get('id')?.startsWith('attachment|')?png:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBC4AAAAASUVORK5CYII=';
          return route.fulfill({contentType:'image/png',body:Buffer.from(data,'base64')});
        }
        const json=reply(url,url.searchParams.get('project') || 'game',projects);
        if(url.pathname==='/api/window'&&startedTask?.project===json.project)json.tasks=[...json.tasks,startedTask];
        if(url.pathname==='/api/usage-stats')json.recent.push({
          ...json.recent.find(task=>task.project==='game'),id:'game-3',project:'game',title:'Звуки меню'
        });
        if(url.pathname==='/api/window')json.tasks=json.tasks.map(task=>{
          if(request.frame().parentFrame()&&task.id==='game-1')return {...task,state:'interrupted',can_continue:true,remote:{id:'pc1',name:'Проверочный компьютер'}};
          if(task.id==='game-2')return {...task,remote:undefined,created_at:'',started_at:undefined,owner_question:{id:'fixture-question',text:'Подтвердите проверку'}};
          if(task.id==='game-4'&&remoteCoordinatorStage)return {...task,state:'running',chat_coordinator:remoteCoordinatorStage!=='pending',updated_at:'2026-11-29T12:55:15Z',remote:{id:'pc1',name:'ПК-1',lost:true}};
          if(task.id==='game-4'&&stoppedPrimary)return {...task,state:resumedPrimary?'running':'cancelled',can_continue:!resumedPrimary};
          return task;
        });
        if(url.pathname==='/api/task'){
          json.task={...json.task};
          delete json.task.project;
          json.items[1].text='Ответ по задаче '+json.task.id;
          if(json.task.id==='game-1'){
            json.task.state='interrupted';
            json.task.can_continue=true;
            json.task.remote={id:'pc1',name:'Проверочный компьютер'};
            json.items.push({kind:'report',verified:true,run:1,at:reportAt,text:'Готово.\nФайлы: '+reportedMissingPath+', Src/Two.cs, Src/Three.cs, Src/Four.cs\nТесты прошли. '+reportRevision+'\n[Messenger] Tokens of this task so far: new input 100, output 10.', images:[{id:'fixture-image',name:'check.png'}]});
            if(sentAttachmentNote)json.items.push(sentAttachmentNote);
          }
          if(json.task.id==='game-4'&&remoteCoordinatorStage){
            const finished=remoteCoordinatorStage==='finished';
            json.task={...json.task,state:finished?'done':'running',chat_coordinator:remoteCoordinatorStage!=='pending',updated_at:finished?'2026-11-29T12:56:14Z':'2026-11-29T12:55:16Z',
              can_continue:finished,remote:{id:'pc1',name:'ПК-1',unaccepted:remoteCoordinatorStage==='pending'}};
            json.items=[{kind:'task',author:'owner',text:'Ты координатор проекта. Отправь задачу на Мак.',at:'2026-11-29T12:55:05Z'}];
            if(['partial-first','partial-second'].includes(remoteCoordinatorStage)){
              json.items.push({kind:'text_delta',run:1,text:'Проверяю',at:'2026-11-29T12:55:17Z'});
              if(remoteCoordinatorStage==='partial-second')json.items.push({kind:'text_delta',run:1,text:' результат',at:'2026-11-29T12:55:18Z'});
            }
            if(finished)json.items.push(
              {kind:'accepted',text:'ПК-1',at:'2026-11-29T12:55:15Z'},
              {kind:'report',author:'worker',verified:true,text:'Задача отправлена на Мак.',at:'2026-11-29T12:56:14Z'}
            );
          }else if(json.task.id==='game-4'&&stoppedPrimary){
            json.task.state=resumedPrimary?'running':'cancelled';
            json.task.can_continue=!resumedPrimary;
            json.items.push(
              {kind:'tool',title:'Bash',text:'git status --short',at:reportAt},
              {kind:'tool',title:'Bash',text:'git diff --stat',at:reportAt},
              {kind:'outcome',state:'cancelled',at:reportAt,text:'the task was cancelled; its report, if any, was not published'}
            );
            if(resumedPrimary)json.items.push(
              {kind:'answer',author:'owner',text:'Продолжи проверку',at:reportAt},
              {kind:'thinking_start',title:'fixture',at:reportAt}
            );
          }
          if(json.task.id==='game-2'){
            delete json.task.remote;
            delete json.task.created_at;
            delete json.task.started_at;
            originalSecondDate=json.items[0].at;
            json.task.owner_question={id:'fixture-question',text:'Подтвердите проверку'};
            json.items.push({kind:'report',verified:true,run:1,at:reportAt,text:'See [Guide](Docs/Guide.md), [Script](Docs/script.js) and [Photo](Art/Fit.jpg).',
              file_changes:['Two','One','Three','Four','Five'].map(name=>({path:name==='One'?longMissingPath:'D:\\Project\\Source\\'+name+'.cs',counts:'+2 −1'}))});
          }
        }
        return route.fulfill({json});
      }
      if (url.pathname === '/' || url.pathname === '/task-pane') {
        if(url.pathname==='/task-pane'&&url.searchParams.get('task')==='game-1')await firstFrame;
        const body = (await fs.readFile(path.join(assets,'index.html'),'utf8'))
          .replace('id="am-concept"','id="am-concept" class="am-task-sidebar-preview"');
        const ancestors=url.pathname==='/'?"'none'":"'self'";
        const frameSource=url.pathname==='/'?"; frame-src 'self'":"";
        return route.fulfill({contentType:'text/html; charset=utf-8',body,headers:{
          'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; font-src 'self'; img-src 'self' blob:; frame-ancestors "+ancestors+frameSource
        }});
      }
      return route.fulfill({path:path.join(assets,url.pathname.slice(1))});
    });
    await page.goto('http://127.0.0.1:18736/#preview-only');
    await page.getByText(/Ответ по задаче game-/).waitFor();
    const mainTitle=page.locator('#task-head h3');
    const initialTab=page.locator('#task-head').getByRole('tab');
    const initialTitle=await initialTab.textContent();
    const waiting=page.locator('#notices #restart-wait-show');
    const beforeWait=await initialTab.boundingBox();
    await page.locator('#restart-go').click();
    await waiting.waitFor();
    assert.deepEqual(await initialTab.boundingBox(),beforeWait,'A waiting update must not move the chat tab');
    await waiting.click();
    await page.locator('#restart-dialog').getByRole('button',{name:'Закрыть',exact:true}).click();
    updateBlocked=false;
    await waiting.waitFor({state:'hidden'});
    assert.deepEqual(await initialTab.boundingBox(),beforeWait,'Finishing an update must not move the chat tab');
    await initialTab.evaluate(button=>{
      const row=button.closest('.am-task-toolbar').getBoundingClientRect();
      const tab=button.closest('.am-pane-tab').getBoundingClientRect();
      if(Math.abs(row.top-tab.top)>=1||Math.abs(row.bottom-tab.bottom)>1)
        throw new Error('The single tab must fill the caption through its bottom border');
    });
    const newTask=page.locator('#task-draft-text');
    const initialClose=page.getByRole('button',{name:'Закрыть вкладку '+initialTitle,exact:true});
    await initialClose.click();
    await newTask.waitFor();
    assert.equal(await mainTitle.textContent(),'Новая задача');
    assert.equal(await initialTab.count(),0);
    await page.waitForResponse(response=>new URL(response.url()).pathname==='/api/window');
    assert.equal(await mainTitle.textContent(),'Новая задача');
    const initialRow=page.locator('#machines .am-sidebar-task').filter({hasText:initialTitle});
    const taskTooltip=page.locator('.am-button-tooltip:popover-open');
    await initialRow.locator('.am-sidebar-task-title').hover();
    await taskTooltip.getByText(initialTitle,{exact:true}).waitFor();
    const hoveredRow=await initialRow.elementHandle();
    await page.waitForResponse(response=>new URL(response.url()).pathname==='/api/window');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await hoveredRow.evaluate(row=>row.isConnected),true,
      'Polling must preserve the hovered task row when its data is unchanged');
    await initialRow.locator('.am-sidebar-task-meta').hover();
    assert.equal(await taskTooltip.textContent(),initialTitle);
    await page.mouse.move(1,899);
    await taskTooltip.waitFor({state:'hidden'});
    const openActions=page.getByRole('menuitem',{name:/^Открыть (во вкладке|рядом|в окне)$/});
    const noOpenActions=async title=>{
      await page.locator('#machines .am-sidebar-task').filter({hasText:title}).click({button:'right'});
      await page.getByRole('menuitem',{name:'Переименовать задачу',exact:true}).waitFor();
      assert.equal(await openActions.count(),0);
      await page.keyboard.press('Escape');
    };
    await initialRow.click();
    await initialTab.waitFor();
    await noOpenActions(initialTitle);
    await initialTab.press('Delete');
    await newTask.waitFor();
    await initialRow.click();
    await initialTab.waitFor();
    const primary=page.locator('#answer-text');
    await primary.fill('Основной черновик');
    const open = async (title, command='Открыть во вкладке') => {
      const task=page.locator('#machines .am-sidebar-task').filter({hasText:title});
      await task.click({button:'right'});
      await page.getByRole('menuitem',{name:command,exact:true}).click();
    };
    const first='Экран настроек', second='Проверка навигации', third='Параллельная задача';
    const strip=page.locator('.am-pane-strip');
    const tabs=page.locator('.am-pane-tab').getByRole('tab');
    const tab = title => page.getByRole('tab',{name:title,exact:true});
    const tabChip = title => tab(title).locator('xpath=..');
    const panel = title => page.getByRole('tabpanel',{name:title,exact:true});
    const content = title => title===third?panel(title):panel(title).frameLocator('iframe');
    const replyBox = title => content(title).getByRole('textbox',{name:'Ответ исполнителю'});
    const count = id => reads.filter(read=>read.id===id&&read.pane).length;
    const openStatistic = async title => {
      await page.locator('#stats-open').click();
      await page.locator('#stats-top').getByRole('button',{name:new RegExp(title)}).click();
      await page.locator('#stats-dialog').waitFor({state:'hidden'});
    };
    await open(first);
    const loadingFrame=panel(first).locator('iframe');
    assert.equal(await loadingFrame.evaluate(node=>getComputedStyle(node).visibility),'hidden');
    const frameMark=panel(first).locator('.am-pane-frame-loading .am-activity-mark');
    await frameMark.waitFor();
    assert.equal(await frameMark.evaluate(node=>{
      const mark=node.getBoundingClientRect(), pane=node.closest('.am-pane-conversation').getBoundingClientRect();
      return Math.abs(mark.x+mark.width/2-pane.x-pane.width/2)<1&&Math.abs(mark.y+mark.height/2-pane.y-pane.height/2)<1;
    }),true);
    showFirstFrame();
    await content(first).locator('.am-disposition').getByText(/Тесты прошли/).waitFor();
    await frameMark.waitFor({state:'hidden'});
    const modelTrigger=content(first).locator('#answer-context').getByRole('button',{name:'Модель',exact:true});
    await modelTrigger.click();
    const remoteModels=content(first).locator('#answer-model-menu:popover-open');
    await remoteModels.waitFor();
    // Resizing a split while the menu is open must preserve the user's selection menu.
    await page.setViewportSize({width:1430,height:900});
    await content(first).locator('html').evaluate(()=>new Promise(resolve=>{
      requestAnimationFrame(()=>requestAnimationFrame(resolve));
    }));
    assert.equal(await modelTrigger.getAttribute('aria-expanded'),'true');
    await remoteModels.getByRole('option',{name:'Codex Astra 6.2 High',exact:true}).click();
    await page.setViewportSize({width:1450,height:900});
    assert.equal(await loadingFrame.getAttribute('data-ready'),'');
    assert.equal(await content(first).locator('html').getAttribute('data-theme'),await page.locator('html').getAttribute('data-theme'));
    const reportedFiles=content(first).locator('.am-file-changes');
    await reportedFiles.getByText('Файлы из отчёта (4)',{exact:true}).waitFor();
    async function checkMissingFile(card,path,withCounts){
      const missingPath=card.locator('.am-file-path-missing').and(card.locator('[data-file-path='+JSON.stringify(path)+']'));
      const row=missingPath.locator('xpath=../..');
      const tooltip='Файл отсутствует на этом компьютере';
      await missingPath.waitFor();
      assert.equal(await row.getByRole('button').count(),0);
      assert.equal(await row.getByText(tooltip,{exact:true}).count(),0);
      assert.equal(await row.getAttribute('data-tooltip'),tooltip);
      await missingPath.locator('span:not([hidden])').waitFor();
      const geometry=await missingPath.evaluate(node=>{
        const row=node.closest('.am-file-change-row');
        const nameBox=node.getBoundingClientRect(),rowBox=row.getBoundingClientRect();
        const marker=node.firstElementChild.getBoundingClientRect();
        const text=node.lastElementChild.getBoundingClientRect();
        const countBox=row.querySelector('.am-file-counts')?.getBoundingClientRect();
        return {
          aligned:Math.abs(marker.left-rowBox.left)<1&&Math.abs(nameBox.left-rowBox.left)<1,
          fits:text.right<=nameBox.right+1,
          tail:node.lastElementChild.textContent.endsWith('One.cs')&&node.lastElementChild.textContent!==node.dataset.filePath,
          counts:!!countBox&&nameBox.right<countBox.left&&Math.abs(countBox.right-rowBox.right)<1,
        };
      });
      assert(geometry.aligned&&geometry.fits&&geometry.tail&&geometry.counts===withCounts,JSON.stringify(geometry));
      return missingPath;
    }
    const reportedPath=await checkMissingFile(reportedFiles,reportedMissingPath,false);
    assert.equal(await reportedFiles.getByRole('button').count(),2);
    assert.equal(await reportedFiles.locator('.am-file-counts').count(),0);
    await reportedPath.evaluate(()=>{window.pauseFixturePolling=true;});
    try {
      await reportedPath.scrollIntoViewIfNeeded();
      await reportedFiles.locator('.am-card-head').hover();
      const row=reportedPath.locator('xpath=../..');
      const box=await row.boundingBox();
      await row.hover({position:{x:box.width-2,y:box.height/2}});
      const pathTooltip=content(first).locator('.am-button-tooltip:popover-open');
      await pathTooltip.waitFor();
      assert.equal(await pathTooltip.textContent(),'Файл отсутствует на этом компьютере');
      if(output)await reportedFiles.screenshot({path:path.join(output,'missing-file-tooltip-'+engine+'.png'),animations:'disabled'});
    } finally {
      await reportedPath.evaluate(()=>{window.pauseFixturePolling=false;});
    }
    async function checkFileSpacing(card){
      const measure=()=>card.evaluate(card=>{
        if(!card.isConnected)return null;
        const css=node=>card.ownerDocument.defaultView.getComputedStyle(node);
        const px=value=>parseFloat(value);
        const token=name=>px(css(card).getPropertyValue(name));
        const rows=[...card.querySelectorAll('.am-file-change-list > .am-file-change-row, details[open] > .am-file-change-row')];
        const header=card.querySelector('.am-card-head').getBoundingClientRect();
        const summary=card.querySelector('summary');
        const bounds=card.getBoundingClientRect();
        const lastRow=rows.at(-1).getBoundingClientRect();
        return {
          gapToCard:bounds.top-card.previousElementSibling.getBoundingClientRect().bottom,
          sectionGap:token('--am-space-4'),
          controlGap:token('--am-space-2'),
          contentGap:token('--am-space-3'),
          rowGaps:rows.slice(1).map((row,i)=>row.getBoundingClientRect().top-rows[i].getBoundingClientRect().bottom),
          rowsAreCompact:rows.every(row=>px(css(row).paddingBlockStart)===0&&px(css(row).paddingBlockEnd)===0),
          headerGap:rows[0].getBoundingClientRect().top-header.bottom,
          disclosureGap:summary?summary.getBoundingClientRect().top-lastRow.bottom:null,
          topInset:header.top-bounds.top-px(css(card).borderTopWidth),
          bottomInset:bounds.bottom-(summary?.getBoundingClientRect()||lastRow).bottom-px(css(card).borderBottomWidth),
          marker:summary?css(summary).listStyleType:null,
        };
      });
      // A feed refresh can replace the card between locator lookup and measurement.
      let spacing=await measure();
      if(!spacing)spacing=await measure();
      assert(spacing,'a rendered file card is available');
      const align=(actual,expected)=>assert(Math.abs(actual-expected)<.1,JSON.stringify(spacing));
      align(spacing.gapToCard,spacing.sectionGap);
      spacing.rowGaps.forEach(gap=>align(gap,0));
      assert(spacing.rowsAreCompact);
      align(spacing.headerGap,spacing.contentGap);
      align(spacing.topInset,spacing.contentGap);
      align(spacing.bottomInset,spacing.contentGap);
      if(spacing.marker!==null){
        assert.equal(spacing.marker,'none');
        align(spacing.disclosureGap,spacing.controlGap);
      }
    }
    await checkFileSpacing(reportedFiles);
    const moreFiles=reportedFiles.getByText('Показать ещё (1)',{exact:true});
    const disclosureSpacing=label=>label.evaluate(node=>{
      const icon=node.parentNode.querySelector('svg');
      const path=[...icon.querySelectorAll('path')].find(path=>getComputedStyle(path).display!=='none');
      const labelRect=node.getBoundingClientRect(),iconRect=icon.getBoundingClientRect(),mark=path.getBoundingClientRect();
      return [iconRect.left-labelRect.right,mark.left-labelRect.right,(mark.top+mark.bottom-labelRect.top-labelRect.bottom)/2];
    });
    const collapsedSpacing=await disclosureSpacing(moreFiles);
    assert.deepEqual(collapsedSpacing,[8,10,0]);
    await moreFiles.hover();
    await page.mouse.down();
    reportRevision=1;
    await page.waitForResponse(response=>new URL(response.url()).searchParams.get('id')==='game-1');
    await page.mouse.up();
    const finalFile=reportedFiles.getByRole('button',{name:'Src/Four.cs',exact:true});
    await finalFile.waitFor();
    const collapseFiles=reportedFiles.getByText('Свернуть список',{exact:true});
    await collapseFiles.waitFor();
    assert.deepEqual(await disclosureSpacing(collapseFiles),collapsedSpacing);
    assert.equal(await moreFiles.isVisible(),false);
    assert((await collapseFiles.boundingBox()).y>(await finalFile.boundingBox()).y);
    await checkFileSpacing(reportedFiles);
    await collapseFiles.click();
    await moreFiles.waitFor();
    assert.equal(await finalFile.isVisible(),false);
    await content(first).getByText('Тесты прошли. 1',{exact:false}).waitFor();
    await content(first).getByRole('img',{name:'check.png'}).click();
    const photo=page.getByRole('dialog',{name:'check.png'});
    await photo.waitFor();
    assert.ok((await photo.boundingBox()).width>1300);
    assert.equal(await content(first).locator('#picture-dialog[open]').count(),0);
    await photo.locator('img').hover();
    await page.mouse.wheel(0,-280);
    await photo.locator('#picture-zoom-reset').getByText(/^(?:1[1-9]\d|[2-8]\d\d)%$/).waitFor();
    await page.keyboard.press('Escape');
    await photo.waitFor({state:'hidden'});
    // The date scrolls with the messages, and a short chat stays at the top through a refresh.
    const firstThread=content(first).locator('#thread');
    const fade=await firstThread.evaluate(thread=>{
      const footer=thread.parentElement.querySelector('.am-chat-footer');
      const field=footer.querySelector('#compose .am-compose-field');
      const threadBox=thread.getBoundingClientRect();
      const {left,right}=field.getBoundingClientRect();
      const {paddingLeft,paddingRight,rowGap}=getComputedStyle(thread);
      const style=getComputedStyle(footer,'::before');
      return {
        leftAligned:Math.abs(left-threadBox.left-parseFloat(paddingLeft))<1,
        rightAligned:Math.abs(right-threadBox.left-thread.clientWidth+parseFloat(paddingRight))<1,
        fadeWidth:parseFloat(style.width),
        fieldWidth:right-left,
        height:style.height,
        gap:rowGap,
        background:style.backgroundImage,
        pointerEvents:style.pointerEvents,
      };
    });
    assert(fade.leftAligned&&fade.rightAligned,'the reply field and messages share their column edges');
    assert(Math.abs(fade.fadeWidth-fade.fieldWidth)<1,'the fade covers the full message column');
    assert.equal(fade.height,fade.gap);
    assert.match(fade.background,/linear-gradient/);
    assert.equal(fade.pointerEvents,'none');

    const date=content(first).locator('#conversation-date');
    const viewport=page.viewportSize();
    const compact={width:viewport.width,height:360};
    await page.setViewportSize(compact);
    const overflow=await firstThread.evaluate(async node=>{
      node.scrollTop=node.scrollHeight;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return node.scrollHeight-node.clientHeight;
    });
    assert(overflow>80,'the compact viewport can scroll past the opening date');
    await page.setViewportSize({...compact,height:compact.height+overflow-24});
    await firstThread.evaluate(async node=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const remaining=node.scrollHeight-node.clientHeight-node.scrollTop;
      if(Math.abs(remaining)>=1)throw Error(`The resized chat lost the latest message: remaining=${remaining}`);
      node.scrollTop=0;
      const date=node.firstElementChild;
      const dateBox=date.getBoundingClientRect();
      const above=dateBox.top-node.getBoundingClientRect().top;
      const below=date.nextElementSibling.getBoundingClientRect().top-dateBox.bottom;
      if(node.scrollTop!==0||above<32||Math.abs(above-below)>=1){
        throw Error(`The resized chat clips its opening date: scroll=${node.scrollTop}, above=${above}, below=${below}`);
      }
    });
    await firstThread.evaluate(node=>{node.scrollTop=node.scrollHeight;});
    const dateTopAtEnd=await date.evaluate(node=>node.getBoundingClientRect().top);
    const scrollRange=await firstThread.evaluate(async node=>{
      const pause=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const range=node.scrollHeight-node.clientHeight;
      node.scrollTop=0;
      await pause();
      return range;
    });
    assert(scrollRange>12&&scrollRange<40,'fixture scroll range: '+scrollRange);
    const dateTopAtStart=await date.evaluate(node=>node.getBoundingClientRect().top);
    assert(Math.abs(dateTopAtStart-dateTopAtEnd-scrollRange)<1,
      JSON.stringify({dateTopAtStart,dateTopAtEnd,scrollRange}));
    const shortChatReply=content(first).locator('#answer-text');
    const savedReply=await shortChatReply.inputValue();
    const replyHeight=await shortChatReply.evaluate(input=>input.offsetHeight);
    const expandedReply='Первая строка\nВторая строка\nТретья строка';
    for(const text of [expandedReply,savedReply]){
      await shortChatReply.fill(text);
      const height=await shortChatReply.evaluate(input=>input.offsetHeight);
      if(text===expandedReply)assert(height>replyHeight);
      else assert.equal(height,replyHeight);
      const opening=await firstThread.evaluate(async node=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return [node.scrollTop,node.firstElementChild.getBoundingClientRect().top];
      });
      assert.deepEqual(opening,[0,dateTopAtStart],'reply resizing keeps the opening of the short chat visible');
    }
    const frameAtStart=await loadingFrame.boundingBox();
    const bar=await page.locator('.am-task-toolbar').boundingBox();
    assert(frameAtStart&&bar&&frameAtStart.y+dateTopAtStart>=bar.y+bar.height,'the date starts below the tab bar');
    reportRevision=2;
    await content(first).getByText('Тесты прошли. 2',{exact:false}).waitFor();
    assert.equal(await firstThread.evaluate(node=>node.scrollTop),0,'a live refresh keeps the chat at its start');
    assert.equal(await date.evaluate(node=>node.getBoundingClientRect().top),dateTopAtStart);
    await tabChip(third).click();
    await tabChip(first).click();
    await content(first).getByText('Тесты прошли. 2',{exact:false}).waitFor();
    assert.equal(await firstThread.locator('#conversation-date').count(),1);
    await page.setViewportSize(viewport);
    assert.equal(await content(first).getByText(/Tokens of this task so far/).count(),0);
    assert.equal(await content(first).locator('.am-disposition .am-file-link').count(),0);
    assert.equal(await mainTitle.isVisible(),false);
    assert.equal(await strip.evaluate(node=>!!node.closest('.am-task-toolbar')),true);
    const singleInset=(await tabChip(third).boundingBox()).x-(await page.locator('#task-layout').boundingBox()).x;
    const archive=page.locator('#list-toggle');
    const singleArchiveBox=await archive.boundingBox();
    assert.equal(await page.locator('.am-pane-expand:visible').count(),0);
    await archive.click();
    await page.locator('#task-panel').waitFor();
    assert.equal(await page.locator('.am-pane-expand:visible').count(),0,'the archive alone does not make a single chat expandable');
    await archive.click();
    await page.locator('#task-panel').waitFor({state:'hidden'});
    await page.mouse.move(0,0);
    const background=title=>tabChip(title).evaluate(node=>getComputedStyle(node).backgroundColor);
    const selectedRow=page.locator('#machines .am-sidebar-task[aria-pressed=true]');
    const selectedFill=await selectedRow.evaluate(node=>getComputedStyle(node).backgroundColor);
    assert.equal(await background(first),selectedFill);
    assert.equal(await background(third),'rgba(0, 0, 0, 0)');
    const inactiveRow=page.locator('#machines .am-sidebar-task').filter({hasText:third});
    await inactiveRow.hover();
    const hoverFill=await inactiveRow.evaluate(node=>getComputedStyle(node).backgroundColor);
    await tab(third).hover();
    assert.equal(await background(third),hoverFill);
    assert.notEqual(hoverFill,selectedFill);
    await page.mouse.move(0,0);
    const tabStyle=await tabChip(first).evaluate(node=>{
      const style=getComputedStyle(node);
      return {radius:style.borderRadius,edge:style.borderInlineEndWidth};
    });
    assert.deepEqual(tabStyle,{radius:'0px',edge:'1px'});
    assert.equal((await tabChip(first).boundingBox()).height,(await strip.boundingBox()).height);
    assert.equal(await primary.inputValue(),'Основной черновик');
    const draft=replyBox(first);
    assert.equal(await draft.getAttribute('placeholder'),'Продолжить в этой сессии…');
    await draft.fill('Отдельный черновик');
    await draft.press('Escape');
    assert.equal(await page.locator('dialog[open]').count(),0);
    assert.equal(writes.some(write=>write.path==='/api/task-cancel'),false);
    await open(second);
    await content(second).locator('.am-disposition').getByText('Guide',{exact:true}).waitFor();
    assert.equal(await panel(first).count(),0);
    const hiddenReads=count('game-1'), visibleReads=count('game-2');
    await page.waitForTimeout(350);
    assert.equal(count('game-1'),hiddenReads);
    assert(count('game-2')>visibleReads);
    const ownerReply=replyBox(second);
    await ownerReply.fill('Подтверждаю');
    const ownerRequest=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/task-answer');
    await ownerReply.press('Enter');
    const answer=(await ownerRequest).postDataJSON();
    assert.equal(answer.task,'game-2');
    assert.equal(answer.question,'fixture-question');
    assert.equal(answer.text,'Подтверждаю');
    await tab(first).click();
    assert.equal(await draft.inputValue(),'Отдельный черновик');
    assert.equal(await primary.inputValue(),'Основной черновик');
    const inputBeforeAttachment=await draft.boundingBox();
    await content(first).locator('#answer-add').click();
    const picker=content(first).getByRole('button',{name:'Добавить файл…',exact:true});
    await picker.click();
    await content(first).getByRole('button',{name:'Убрать вложение photo.png',exact:true}).waitFor();
    const tray=content(first).locator('#compose .am-compose-field > .am-composer-attachments');
    const photoPreview=tray.getByRole('img',{name:'photo.png',exact:true});
    await photoPreview.waitFor();
    assert.equal(await photoPreview.evaluate(image=>image.naturalWidth),240);
    const draftTile=await photoPreview.boundingBox();
    const inputWithAttachment=await draft.boundingBox(), trayBox=await tray.boundingBox();
    assert(trayBox.y+trayBox.height < inputWithAttachment.y,'previews must sit above the input row');
    assert.equal(inputWithAttachment.x,inputBeforeAttachment.x);
    assert.equal(inputWithAttachment.height,inputBeforeAttachment.height);
    assert.equal(await draft.inputValue(),'Отдельный черновик');
    const sourceText='def check_preview():\n    return "ready"\n\n# Local fixture';
    pickedAttachments=[{path:'check_preview.py',data:Buffer.from(sourceText).toString('base64')}];
    await content(first).locator('#answer-add').click();
    await picker.click();
    const textCard=tray.locator('.am-attachment-with-text');
    await textCard.waitFor();
    assert.equal(await textCard.locator('pre').textContent(),sourceText);
    assert.equal(await textCard.locator('.am-attachment-kind').textContent(),'PY');
    assert.equal(await photoPreview.evaluate(image=>image.naturalWidth),240);
    pickedAttachments=[{path:'Документы',dir:true}];
    await content(first).locator('#answer-add').click();
    await content(first).locator('#task-draft-folder').click();
    const folder=tray.locator('.am-attachment').filter({hasText:'Документы'});
    await folder.waitFor();
    assert.equal(await folder.locator('.am-attachment-kind').textContent(),'Папка');
    if(output)await page.screenshot({path:path.join(output,'composer-attachment-previews.png')});
    await folder.getByRole('button',{name:'Убрать вложение Документы',exact:true}).click();
    for (const [kind, name, attachments] of [
      ['file','oversize.bin',[{path:'oversize.bin',data:Buffer.alloc(112*1024).toString('base64')}]],
      ['folder','fixture',[{path:'fixture',dir:true},...Array.from({length:63},(_,i)=>({path:'fixture/'+i}))]]
    ]) {
      pickedAttachments=attachments;
      await content(first).locator('#answer-add').click();
      await content(first).locator('#task-draft-'+kind).click();
      const remove=content(first).getByRole('button',{name:'Убрать вложение '+name,exact:true});
      await remove.waitFor();
      const status=content(first).locator('#answer-status');
      const send=content(first).locator('#answer-send');
      assert.match(await status.textContent(),/112 КБ или 64/);
      assert.equal(await send.isEnabled(),false);
      await remove.click();
      assert.equal(await send.isEnabled(),true);
      assert.equal(await status.textContent(),'','Resolving the attachment limit must clear its error');
    }
    if(output)await content(first).locator('#compose .am-compose-field').screenshot({path:path.join(output,'attachments-in-composer.png')});
    const replyRequest=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/task-note');
    await content(first).getByRole('button',{name:'Отправить сообщение'}).click();
    const sentReply=(await replyRequest).postDataJSON();
    assert.equal(sentReply.task,'game-1');
    assert.equal(sentReply.text,'Отдельный черновик\n\nВложения\nphoto.png\ncheck_preview.py');
    assert.deepEqual(sentReply.attachments,[{path:'photo.png',data:png},{path:'check_preview.py',data:Buffer.from(sourceText).toString('base64')}]);
    const messageWithPhoto=content(first).locator('.am-outgoing').filter({hasText:'Отдельный черновик'});
    const sentTile=messageWithPhoto.getByRole('button',{name:'photo.png',exact:true});
    const sentImage=sentTile.locator('img');
    await sentImage.waitFor();
    await sentImage.scrollIntoViewIfNeeded();
    // The transcript may replace the sent tile during a background refresh.
    // Read both dimensions and the style from the same mounted image.
    let sentLayout;
    const layoutDeadline=Date.now()+5000;
    while(!sentLayout&&Date.now()<layoutDeadline){
      await sentImage.waitFor();
      sentLayout=await sentImage.evaluateAll(([image])=>{
        if(!image?.isConnected)return null;
        const {width,height}=image.getBoundingClientRect();
        return width&&height ? {width,height,fit:getComputedStyle(image).objectFit} : null;
      });
    }
    assert(sentLayout,'sent photo must have a visible layout');
    assert.deepEqual([sentLayout.width,sentLayout.height],[draftTile.width,draftTile.height]);
    assert.equal(sentLayout.fit,'cover');
    assert.equal(await messageWithPhoto.locator('.am-message-content').textContent(),'Отдельный черновик');
    assert.equal(await messageWithPhoto.locator('.am-attachment-with-text pre').textContent(),sourceText);
    assert.equal(await sentTile.locator('.am-attachment-remove').count(),0);
    if(output)await messageWithPhoto.screenshot({path:path.join(output,'attachments-in-chat.png')});
    await sentTile.click();
    const sentViewer=page.getByRole('dialog',{name:'photo.png'});
    await sentViewer.waitFor();
    await page.waitForFunction(()=>document.getElementById('picture-image').naturalWidth===240);
    if(output)await sentViewer.screenshot({path:path.join(output,'attachment-open.png')});
    await page.keyboard.press('Escape');
    await sentViewer.waitFor({state:'hidden'});
    assert.equal(writes.find(write=>write.path==='/api/pick').body.kind,'attach-file');
    assert.equal(await primary.inputValue(),'Основной черновик');
    await tab(first).focus();
    await tab(first).press('Alt+ArrowRight');
    assert.deepEqual(await strip.getByRole('tab').allTextContents(),[third,second,first]);
    async function startDrag(locator){
      const rect=await locator.boundingBox(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+16,y,{steps:5});
    }
    async function dragTo(x,y){
      await page.mouse.move(x,y,{steps:8});
      await page.mouse.move(x+1,y);
    }
    const board=page.locator('.am-pane-board');
    const cell=title=>panel(title).locator('xpath=ancestor::*[contains(@class,"am-pane-cell")]');
    const preview=page.locator('.am-pane-preview');
    await tab(third).click();
    const original=await cell(third).boundingBox();
    await startDrag(tab(first));
    for(const [fraction,left] of [[0.45,true],[0.55,false]]){
      await dragTo(original.x+original.width*fraction,original.y+original.height/2);
      await preview.waitFor();
      const side=await preview.boundingBox();
      const header=await page.locator('.am-task-toolbar').boundingBox();
      assert(Math.abs(side.x-original.x-(left?0:original.width/2))<2);
      assert(Math.abs(side.height-(original.y+original.height-header.y))<2);
    }
    await dragTo(original.x+original.width/2,original.y+original.height-12);
    await preview.waitFor();
    const wholeHeight=original.height+(await page.locator('.am-task-toolbar').boundingBox()).height;
    assert(Math.abs((await preview.boundingBox()).height-wholeHeight/2)<2);
    assert.equal(await page.locator('.am-pane-targets,.am-pane-layouts').count(),0);
    await page.mouse.up();
    await preview.waitFor({state:'hidden'});
    const top=await cell(third).boundingBox(),bottom=await cell(first).boundingBox();
    assert(bottom.y>=top.y+top.height&&bottom.width===top.width);
    assert.equal(count('game-4'),0,'the originally selected chat retains the primary document');
    await replyBox(first).fill('Черновик в нижней панели');
    const sidebarTask=page.locator('#machines .am-sidebar-task').filter({hasText:second});
    await page.evaluate(()=>{
      const original=DataTransfer.prototype.setDragImage;
      DataTransfer.prototype.setDragImage=function(node,...args){
        window.taskUsedMachineDragImage=!!node.closest('.am-machine-name');
        return original.call(this,node,...args);
      };
    });
    await startDrag(sidebarTask.locator('.am-sidebar-task-title'));
    await dragTo(top.x+top.width*0.56,top.y+12);
    await preview.waitFor();
    const highlight=await preview.boundingBox();
    assert(Math.abs(highlight.width-top.width/2)<2&&Math.abs(highlight.height-top.height)<2);
    if(output)await page.screenshot({path:path.join(output,'task-split-preview.png')});
    await page.mouse.up();
    await preview.waitFor({state:'hidden'});
    await content(second).locator('.am-disposition').getByText('Guide',{exact:true}).waitFor();
    assert.equal(await replyBox(first).inputValue(),'Черновик в нижней панели');
    assert.equal(await primary.inputValue(),'Основной черновик');
    assert.equal(await strip.isVisible(),false);
    assert.equal(await sidebarTask.getAttribute('aria-pressed'),'true');
    async function checkDateBelowTab(title){
      const feed=content(title).locator('#thread');
      const header=await cell(title).locator(':scope > .am-pane-header').boundingBox();
      const scrollBox=await feed.boundingBox();
      assert(scrollBox.y>=header.y+header.height-1,'the thread starts below its own tab');
      const dateLayout=await feed.evaluate(async node=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        node.scrollTop=0;
        const date=node.firstElementChild;
        const {x,y,width,height}=date.getBoundingClientRect();
        return {
          first:date.id,
          top:y-node.getBoundingClientRect().top,
          inset:parseFloat(getComputedStyle(node).paddingBlockStart),
          messageGap:node.querySelector('.am-message').getBoundingClientRect().top-y-height,
          visible:document.elementFromPoint(x+width/2,y+height/2)===date,
        };
      });
      assert.equal(dateLayout.first,'conversation-date');
      assert(Math.abs(dateLayout.top-dateLayout.inset)<1,'the date follows the thread inset');
      assert(dateLayout.messageGap>0&&Math.abs(dateLayout.messageGap-dateLayout.top)<1,'the top inset matches the gap before the first message');
      assert(dateLayout.visible,'the date is fully visible');
    }
    await checkDateBelowTab(second);
    await checkDateBelowTab(first);
    assert.equal(await content(second).locator('#conversation-date').getAttribute('datetime'),originalSecondDate);
    const changedFiles=content(second).locator('.am-file-changes');
    await changedFiles.getByText('Изменённые файлы (5)',{exact:true}).waitFor();
    await checkFileSpacing(changedFiles);
    const missingPath=await checkMissingFile(changedFiles,longMissingPath,true);
    if(output)await changedFiles.screenshot({path:path.join(output,'missing-file-row-'+engine+'.png')});
    await missingPath.dispatchEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:100});
    const pathMenu=content(second).locator('.am-context-menu:popover-open');
    await pathMenu.waitFor();
    assert.deepEqual(await pathMenu.getByRole('menuitem').allTextContents(),['Копировать путь']);
    await page.keyboard.press('Escape');
    await pathMenu.waitFor({state:'hidden'});
    assert.equal(writes.some(write=>write.path==='/api/task-cancel'),false,'Escape from the file path menu must not stop a task');
    await content(second).getByRole('button',{name:'Guide',exact:true}).click();
    const fileTab=page.getByRole('tab',{name:'Guide.md',exact:true});
    const fileView=page.locator('.am-file-viewer:visible');
    await fileView.getByRole('heading',{name:'Guide',exact:true}).waitFor();
    const slot=fileView.getByRole('columnheader',{name:'InterchangeableLookSlot',exact:true});
    assert(await slot.evaluate(cell=>{
      const text=document.createRange();
      text.selectNodeContents(cell);
      return text.getClientRects().length===1&&cell.getBoundingClientRect().width>=text.getBoundingClientRect().width;
    }), 'a long Markdown column header must stay on a readable line');
    if(output)await fileView.screenshot({path:path.join(output,'markdown-table.png')});
    assert.equal(await fileTab.getAttribute('aria-selected'),'true');
    assert.equal(await content(second).locator('.am-file-viewer').count(),0);
    assert.equal(await fileTab.evaluate(node=>!!node.closest('.am-file-header')),true);
    const reader=await fileView.boundingBox();
    const chatBoard=await board.boundingBox();
    assert(Math.abs(chatBoard.x+chatBoard.width-reader.x)<1,'reader is next to the chats');
    await checkDateBelowTab(second);
    async function checkArchiveWithReader(){
      await archive.hover();
      const readerArchive=await archive.boundingBox();
      assert.equal(readerArchive.height,singleArchiveBox.height,'archive hover uses the compact button');
      assert.equal(readerArchive.width,singleArchiveBox.width);
      assert(Math.abs(readerArchive.x-singleArchiveBox.x)<1&&Math.abs(readerArchive.y-singleArchiveBox.y)<1);
      await archive.click();
      const archivePanel=page.locator('#task-panel');
      await archivePanel.waitFor();
      assert.deepEqual(await archive.boundingBox(),readerArchive);
      assert.deepEqual(await page.locator('#task-layout').evaluate(node=>{
        const line=getComputedStyle(node,'::before');
        return [line.gridColumnStart,line.gridRowStart,line.borderBlockEndWidth,line.borderBlockEndStyle];
      }),['3','1','1px','solid']);
      const fileHeaderBox=await fileView.locator('.am-file-header').boundingBox();
      assert(Math.abs((await archivePanel.boundingBox()).y-fileHeaderBox.y-fileHeaderBox.height)<1);
      await archive.click();
      await archivePanel.waitFor({state:'hidden'});
    }
    await checkArchiveWithReader();
    const photoLink=content(second).getByRole('button',{name:'Photo',exact:true});
    await photoLink.click();
    const filePicture=page.getByRole('dialog',{name:'Fit.jpg'});
    await filePicture.waitFor();
    await page.waitForFunction(()=>document.querySelector('#picture-image').naturalWidth===2);
    assert.equal(await page.getByRole('tab',{name:'Fit.jpg',exact:true}).count(),0);
    await page.keyboard.press('Escape');
    await filePicture.waitFor({state:'hidden'});
    assert.equal(writes.some(write=>write.path==='/api/task-cancel'),false,'Escape from the image viewer must not stop a task');
    await fileView.getByRole('heading',{name:'Guide',exact:true}).waitFor();
    const expandControl=host=>host.getByRole('button',{name:'Развернуть панель',exact:true});
    const restoreControl=host=>host.getByRole('button',{name:'Восстановить раскладку',exact:true});
    const readerExpand=expandControl(fileView);
    const moveToReader=async()=>{
      await page.locator('.am-file-header[data-docked]:visible').getByRole('button',{name:'Действия с файлом'}).click();
      await page.getByRole('menuitem',{name:'Переместить в правую колонку'}).click();
    };
    if(macTitlebar){
      const dockBox=await readerExpand.boundingBox();
      await page.waitForFunction(box=>window.titlebarAreas?.holes.some(([x,y,w,h])=>
        Math.abs(x-box.x)<1&&Math.abs(y-box.y)<1&&Math.abs(w-box.width)<1&&Math.abs(h-box.height)<1),dockBox);
    }
    const readerBounds=await fileView.boundingBox();
    await readerExpand.click();
    assert.deepEqual(await fileView.boundingBox(),await page.locator('#task-layout').boundingBox());
    await restoreControl(fileView).click();
    assert.deepEqual(await fileView.boundingBox(),readerBounds);
    await archive.click();
    const archivePanel=page.locator('#task-panel');
    await archivePanel.waitFor();
    await readerExpand.click();
    await archivePanel.waitFor({state:'hidden'});
    await restoreControl(fileView).click();
    await archivePanel.waitFor();
    await archive.click();
    await fileTab.dragTo(tab(second));
    await fileView.getByRole('heading',{name:'Guide',exact:true}).waitFor();
    assert.equal(await fileTab.evaluate(node=>!!node.closest('.am-file-header[data-docked]')),true);
    const ownerCell=fileView.locator('xpath=ancestor::*[@data-task-pane]');
    const ownerTitle=await ownerCell.locator('.am-pane-header > .am-pane-tab > button[role=tab]').first().textContent();
    assert.equal(await tab(ownerTitle).getAttribute('aria-selected'),'false');
    assert.equal(await tabChip(ownerTitle).getAttribute('data-active'),null);
    await tab(ownerTitle).click();
    await fileView.waitFor({state:'hidden'});
    assert.equal(await tab(ownerTitle).getAttribute('aria-selected'),'true');
    await fileTab.click();
    await fileView.getByRole('heading',{name:'Guide',exact:true}).waitFor();
    const dockedHeader=page.locator('.am-file-header[data-docked]:visible');
    await expandControl(dockedHeader).click();
    assert.equal(await fileView.locator('xpath=ancestor::*[@data-task-pane]').getAttribute('data-expanded-pane'),'');
    await restoreControl(dockedHeader).click();
    await moveToReader();
    const targetTab=tab(first);
    await fileTab.dragTo(targetTab);
    assert.equal(await fileView.locator('xpath=ancestor::*[@data-task-pane]').getAttribute('data-task-pane'),'game-1');
    await moveToReader();
    assert.equal(await replyBox(first).inputValue(),'Черновик в нижней панели');
    await tab(first).click();
    await fileView.getByRole('heading',{name:'Guide',exact:true}).waitFor();
    assert.equal(await replyBox(first).inputValue(),'Черновик в нижней панели');
    await page.getByTitle('Закрыть Guide.md',{exact:true}).click();
    await fileView.waitFor({state:'hidden'});
    assert.equal(await replyBox(first).inputValue(),'Черновик в нижней панели');
    await content(second).getByRole('button',{name:'Guide',exact:true}).click();
    await content(second).getByRole('button',{name:'Script',exact:true}).click();
    const scriptTab=page.getByRole('tab',{name:'script.js',exact:true});
    const sideReader=page.locator('#task-layout > .am-file-viewer');
    const targetCell=await cell(first).boundingBox();
    await startDrag(scriptTab);
    await dragTo(targetCell.x+targetCell.width/2,targetCell.y+targetCell.height*.9);
    await preview.waitFor();
    const fileDrop=await preview.boundingBox();
    assert(Math.abs(fileDrop.y-targetCell.y-targetCell.height/2)<2,'highlight covers the lower half');
    await page.mouse.up();
    await preview.waitFor({state:'hidden'});
    const scriptPane=scriptTab.locator('xpath=ancestor::*[@data-task-pane]');
    await scriptPane.getByText('console.log("script");',{exact:true}).waitFor();
    assert((await scriptPane.boundingBox()).y>(await cell(first).boundingBox()).y,'script opens below the target chat');
    await sideReader.getByRole('heading',{name:'Guide',exact:true}).waitFor();
    assert.equal(await sideReader.getByRole('tab',{name:'script.js'}).count(),0);
    const nextTarget=await cell(second).boundingBox();
    await startDrag(fileTab);
    await dragTo(nextTarget.x+nextTarget.width*.1,nextTarget.y+nextTarget.height*.5);
    await preview.waitFor();
    await page.mouse.up();
    await preview.waitFor({state:'hidden'});
    const guidePane=fileTab.locator('xpath=ancestor::*[@data-task-pane]');
    assert((await guidePane.boundingBox()).x<(await cell(second).boundingBox()).x,'markdown opens to the left of that chat');
    assert.equal(await scriptPane.getByText('console.log("script");',{exact:true}).isVisible(),true);
    for(const tile of [scriptPane,guidePane,cell(first)]){
      const positions=await Promise.all([scriptPane,guidePane,cell(first)].map(pane=>pane.boundingBox()));
      await expandControl(tile).click();
      await tile.locator('xpath=self::*[@data-expanded-pane]').waitFor();
      const {area,bounds}=await tile.evaluate(async pane=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return {area:pane.closest('#task-layout').getBoundingClientRect().toJSON(),
          bounds:pane.getBoundingClientRect().toJSON()};
      });
      assert(Math.abs(bounds.x-area.x)<1&&Math.abs(bounds.width-area.width)<1,JSON.stringify({area,bounds}));
      assert(Math.abs(bounds.y-area.y)<1&&Math.abs(bounds.height-area.height)<1,JSON.stringify({area,bounds}));
      await restoreControl(tile).click();
      assert.deepEqual(await Promise.all([scriptPane,guidePane,cell(first)].map(pane=>pane.boundingBox())),positions);
    }
    assert.equal(await replyBox(first).inputValue(),'Черновик в нижней панели');
    await expandControl(scriptPane).click();
    await page.getByTitle('Закрыть script.js',{exact:true}).click();
    assert.equal(await page.locator('#task-layout').getAttribute('data-pane-expanded'),null);
    await page.getByTitle('Закрыть Guide.md',{exact:true}).click();
    assert.notEqual(await page.evaluate(()=>window.taskUsedMachineDragImage),true);
    assert.equal(writes.some(write=>write.path==='/api/machine-order'),false);
    async function verifySplit(){
      const positions=[];
      for(const title of [third,second,first]){
        const header=tab(title).locator('xpath=ancestor::*[@role="tablist"]');
        assert.equal(await panel(title).getAttribute('id'),await tab(title).getAttribute('aria-controls'));
        const head=await header.boundingBox(),body=await panel(title).boundingBox();
        const chip=await tabChip(title).boundingBox();
        assert(Math.abs(head.x-body.x)<1&&Math.abs(head.width-body.width)<1);
        assert(Math.abs(head.y+head.height-body.y)<1);
        assert(Math.abs(chip.y-head.y)<1&&Math.abs(chip.height-(head.height-1))<1);
        positions.push(head);
      }
      const [left,right,below]=positions;
      assert(right.x>left.x&&right.y===left.y&&below.y>left.y&&below.x===left.x&&below.width>left.width+right.width-2);
      assert.equal(below.height,left.height,'the lower pane header matches the top row');
    }
    await verifySplit();
    await page.locator('#machines .am-sidebar-task').filter({hasText:first}).click({button:'right'});
    const existingTaskMenu=page.getByRole('menuitem',{name:'Переименовать задачу',exact:true});
    await existingTaskMenu.waitFor();
    assert.equal(await openActions.count(),0);
    await page.keyboard.press('Escape');
    const lowerPane=await cell(first).boundingBox();
    await tab(third).click();
    await verifySplit();
    assert.deepEqual(await cell(first).boundingBox(),lowerPane,'switching a visible tab keeps the pane in place');
    assert.equal(await replyBox(first).inputValue(),'Черновик в нижней панели');
    await tab(first).click();
    await verifySplit();
    const workspaceTabs=await tabs.count();
    const otherTask='Экспорт отчёта';
    await open(otherTask);
    await panel(otherTask).frameLocator('iframe').getByText('Ответ по задаче tools-1',{exact:true}).waitFor();
    assert.deepEqual(await cell(otherTask).boundingBox(),lowerPane);
    assert.equal(await cell(first).isVisible(),false);
    assert.equal(await tabs.count(),workspaceTabs+1);
    await tab(first).click();
    await verifySplit();
    await page.getByRole('button',{name:'Закрыть вкладку '+otherTask,exact:true}).click();
    await page.locator('#machines .am-sidebar-task').filter({hasText:otherTask}).click();
    await content(otherTask).getByText('Ответ по задаче tools-1',{exact:true}).waitFor();
    assert.deepEqual(await cell(otherTask).boundingBox(),lowerPane);
    assert.equal(await tabs.count(),workspaceTabs);
    assert.equal(await tab(first).count(),0);
    await panel(third).waitFor();
    await panel(second).waitFor();
    await page.locator('#machines .am-sidebar-task').filter({hasText:first}).click();
    await verifySplit();
    assert.equal(await replyBox(first).inputValue(),'Черновик в нижней панели');
    await sidebarTask.click();
    await verifySplit();
    assert.equal(await tabChip(second).getAttribute('data-active'),'');
    await tab(first).click();
    assert.equal((await tabChip(third).boundingBox()).x-(await cell(third).boundingBox()).x,singleInset,
      'the first tab uses the same inset in both layouts');
    assert.equal(await page.locator('.am-pane-toolbar').isVisible(),false);
    const captionTop=await page.locator('#task-layout').evaluate(node=>node.getBoundingClientRect().top);
    const archiveBox=await archive.boundingBox();
    assert.deepEqual(archiveBox,singleArchiveBox,'splitting keeps the archive toggle in the same place');
    for(const title of [third,second]){
      const header=await tab(title).locator('xpath=ancestor::*[@role="tablist"]').boundingBox();
      assert(Math.abs(header.y-captionTop)<1&&archiveBox.y>=header.y&&archiveBox.y+archiveBox.height<=header.y+header.height);
    }
    await archive.click();
    await page.locator('#task-panel').waitFor();
    assert.deepEqual(await archive.boundingBox(),archiveBox,'opening the archive keeps its toggle in place');
    const archiveCaptionDivider = () => page.locator('#task-layout').evaluate(node => {
      const line = getComputedStyle(node, '::before');
      return {content: line.content, column: line.gridColumnStart, width: line.borderInlineStartWidth,
        color: line.borderInlineStartColor, panelColor: getComputedStyle(node.querySelector('#task-panel')).borderLeftColor};
    });
    const archiveDivider = await archiveCaptionDivider();
    assert.equal(archiveDivider.content,'""');
    assert.equal(archiveDivider.column,'2');
    assert.equal(archiveDivider.width,'1px');
    assert.equal(archiveDivider.color,archiveDivider.panelColor);
    const mountHTMLMenu = host => host.evaluate(async node => {
      await document.fonts.ready;
      const snippet = window.taskFiles.htmlSnippet('<title>HTML fixture</title>');
      snippet.dataset.menuFixture = '';
      // Keep the real card header above the workspace and near the bottom edge.
      Object.assign(snippet.style, {position:'fixed', zIndex:'10', right:'8px', bottom:'8px', width:'min(250px, 100%)'});
      snippet.querySelector('iframe').hidden = true;
      node.prepend(snippet);
    });
    const menuFixture = '[data-menu-fixture]';
    const menuTrigger = 'button[aria-haspopup]';
    const openMenu = '.am-html-snippet-menu:popover-open';
    const measureHTMLMenu = menu => menu.evaluate(async node => {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const bounds = node.getBoundingClientRect();
      const viewport = document.documentElement;
      const options = [...node.querySelectorAll('button')].map(button => {
        const icon = button.querySelector('svg').getBoundingClientRect();
        const caption = button.lastElementChild;
        const style = getComputedStyle(caption);
        const range = document.createRange();
        range.selectNodeContents(caption);
        const label = range.getBoundingClientRect();
        // Chromium can expose a second rectangle on the same line for clipped text.
        const lines = new Set([...range.getClientRects()].map(rect => rect.top)).size;
        return {lines, iconX:icon.left, labelX:label.left, labelRight:label.right,
          clipped:label.right > caption.getBoundingClientRect().right + 0.5, text:caption.textContent,
          overflow:style.overflowX, textOverflow:style.textOverflow, tooltip:caption.title};
      });
      const inset = parseFloat(getComputedStyle(node).getPropertyValue('--am-menu-inset'));
      const previousMaxWidth = node.style.maxInlineSize;
      node.style.maxInlineSize = 'none';
      const intrinsicWidth = node.getBoundingClientRect().width;
      node.style.maxInlineSize = previousMaxWidth;
      return {left:bounds.left, right:bounds.right, top:bounds.top, bottom:bounds.bottom,
        paneWidth:viewport.clientWidth, paneHeight:viewport.clientHeight, inset, intrinsicWidth, options};
    });
    const assertMenuBounds = menu => {
      assert(menu.left >= -0.5 && menu.right <= menu.paneWidth + 0.5,
        'the menu stays inside the pane horizontally: '+JSON.stringify(menu));
      assert(menu.top >= -0.5 && menu.bottom <= menu.paneHeight + 0.5,
        'the menu stays inside the pane vertically: '+JSON.stringify(menu));
    };

    const splitContent = content(second).locator('#am-concept');
    async function measureSplitMenu(width) {
      await page.setViewportSize({width,height:900});
      await mountHTMLMenu(splitContent);
      const card = splitContent.locator(menuFixture);
      await card.locator(menuTrigger).evaluate(button => button.click());
      const menu = await measureHTMLMenu(card.locator(openMenu));
      await card.evaluate(node => node.remove());
      return menu;
    }
    const widths = {};
    // Find split panes on either side of the actual font's fit threshold.
    for (let width = 1070; width <= 1340 && !widths.full; width += 10) {
      const menu = await measureSplitMenu(width);
      const available = menu.paneWidth - 2 * menu.inset;
      if (available <= menu.intrinsicWidth - 4) widths.narrow = width;
      if (available >= menu.intrinsicWidth + 4) widths.full = width;
    }
    assert(widths.narrow && widths.full && widths.narrow < widths.full,
      'the split layout provides widths just below and above the measured fit threshold');
    for (const [fit, width] of Object.entries(widths)) {
      const menu = await measureSplitMenu(width);
      assertMenuBounds(menu);
      const [copy, open] = menu.options;
      assert.deepEqual([copy.lines, open.lines], [1, 1], `both labels use one line at ${width}px`);
      assert.equal(copy.iconX, open.iconX);
      assert.equal(copy.labelX, open.labelX);
      if (fit === 'full') {
        assert.deepEqual(menu.options.map(option => option.text), ['Скопировать HTML', 'Открыть в отдельном окне']);
        assert(menu.options.every(option => !option.clipped && option.labelRight < menu.right),
          'the full labels are visible once the pane can fit the measured text');
      } else {
        assert(open.clipped && open.overflow === 'hidden' && open.textOverflow === 'ellipsis',
          'the narrower pane truncates the longer label with an ellipsis');
        assert.equal(open.tooltip, 'Открыть в отдельном окне');
      }
    }

    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({colorScheme:theme, reducedMotion:'reduce'});
      await page.setViewportSize({width:1100,height:720});
      await mountHTMLMenu(page.locator('#am-concept'));
      const card = page.locator(menuFixture);
      const trigger = card.locator(menuTrigger);
      const menu = card.locator(openMenu);
      await trigger.click();
      const wideBounds = await measureHTMLMenu(menu);
      assertMenuBounds(wideBounds);
      await page.setViewportSize({width:600,height:720});
      await page.locator('html').evaluate(() => new Promise(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }));
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
      const narrowBounds = await measureHTMLMenu(menu);
      assertMenuBounds(narrowBounds);
      assert(narrowBounds.right < wideBounds.right, 'the open menu moves with the trigger');
      await page.keyboard.press('Escape');
      await menu.waitFor({state:'hidden'});
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');

      await trigger.press('Enter');
      const bounds = await measureHTMLMenu(menu);
      assertMenuBounds(bounds);
      assert(bounds.bottom <= (await trigger.boundingBox()).y, 'the keyboard-opened menu flips above the trigger');
      const items = menu.locator('button');
      assert.equal(await items.first().evaluate(button => button === document.activeElement), true);
      assert.equal(await items.last().evaluate(button => {
        const fileRow = document.querySelector('.am-file-actions > button.am-select-option');
        return getComputedStyle(button).backgroundColor === getComputedStyle(fileRow).backgroundColor;
      }), true, 'the idle HTML row matches the idle file action row');
      await page.keyboard.press('ArrowDown');
      assert.equal(await items.last().evaluate(button => button === document.activeElement), true);
      await page.keyboard.press('ArrowUp');
      assert.equal(await items.first().evaluate(button => button === document.activeElement), true);
      assert.equal(await items.first().evaluate(button => button.matches(':focus-visible')), true);
      await page.keyboard.press('Escape');
      await menu.waitFor({state:'hidden'});
      assert.equal(await trigger.evaluate(button => button === document.activeElement), true);

      await trigger.click();
      await measureHTMLMenu(menu);
      await trigger.click();
      await menu.waitFor({state:'hidden'});
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');

      await trigger.press('Enter');
      await measureHTMLMenu(menu);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Tab');
      await menu.waitFor({state:'hidden'});
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');

      await trigger.press('Enter');
      await measureHTMLMenu(menu);
      await card.evaluate(node => {
        node.parentElement.dispatchEvent(new WheelEvent('wheel',{deltaY:190}));
      });
      await menu.waitFor({state:'hidden'});
      await card.evaluate(node => node.remove());
    }
    await page.emulateMedia({colorScheme:'dark', reducedMotion:'no-preference'});
    await page.setViewportSize({width:1450,height:900});
    await tab(second).locator('xpath=ancestor::*[@role="tablist"]').getByRole('button', {name:'Развернуть панель'}).click();
    assert.equal((await archiveCaptionDivider()).content,'none','expanding a pane hides the archive divider');
    await tab(second).locator('xpath=ancestor::*[@role="tablist"]').getByRole('button', {name:'Восстановить раскладку'}).click();
    assert.equal((await archiveCaptionDivider()).content,'""','restoring the split restores the divider');
    await archive.click();
    await page.locator('#task-panel').waitFor({state:'hidden'});
    assert.equal((await archiveCaptionDivider()).content,'none','the closed archive has no divider');
    await page.locator('#limits-open').click();
    await page.locator('#agent-limits').waitFor();
    const otherThread=await content(second).locator('#thread').boundingBox();
    await page.mouse.click(otherThread.x+otherThread.width-20,otherThread.y+20);
    await page.locator('#agent-limits').waitFor({state:'hidden'});
    if(macTitlebar){
      assert.equal(await page.locator('body').evaluate(node=>node.classList.contains('am-mac-titlebar')),true);
      await page.waitForFunction(()=>[...document.querySelectorAll('[data-caption] .am-close-x,#list-toggle')].every(button=>{
        const box=button.getBoundingClientRect();
        return window.titlebarAreas?.holes.some(([x,y,w,h])=>Math.abs(x-box.x)<1&&Math.abs(y-box.y)<1&&Math.abs(w-box.width)<1&&Math.abs(h-box.height)<1);
      }));
    }
    const close=tab(first).locator('xpath=..').locator('.am-close-x');
    await tab(first).hover();
    const idleCloseColor=await close.evaluate(node=>getComputedStyle(node).color);
    await close.hover();
    const closeStyle=await close.evaluate(node=>{
      const style=getComputedStyle(node);
      return {color:style.color, background:style.backgroundColor};
    });
    assert.equal(closeStyle.background,'rgba(0, 0, 0, 0)');
    assert.notEqual(closeStyle.color,idleCloseColor);
    for(const title of [first,second,third]){
      const composer=content(title).locator('.am-compose-field:visible');
      const input=replyBox(title),draftText=await input.inputValue();
      if(!draftText)await input.fill('Проверка кнопки отправки');
      await composer.locator(':is(#answer-send,#task-stop):visible > svg').waitFor();
      if(!draftText)await input.fill('');
      assert.equal(await content(title).locator('.am-watch-compose').count(),0);
      const thread=content(title).locator('#thread');
      assert(await thread.locator('.am-message-content').count());
      assert(await thread.evaluate(node=>{
        const footer=node.parentElement.querySelector('.am-chat-footer').getBoundingClientRect();
        return footer.height>0&&Math.abs(node.getBoundingClientRect().bottom-footer.bottom)<1;
      }),title+' has a scrollbar beside its composer');
    }
    const leftField=content(third).locator('.am-compose-field:visible');
    const rightField=content(second).locator('.am-compose-field:visible');
    const leftDraft=await replyBox(third).inputValue();
    const leftWithDraft=await leftField.boundingBox();
    const rightWithDraft=await rightField.boundingBox();
    assert(Math.abs(leftWithDraft.y+leftWithDraft.height-rightWithDraft.y-rightWithDraft.height)<2,
      'a growing reply stays anchored to the same baseline');
    await replyBox(third).fill('');
    const leftComposer=await leftField.boundingBox();
    const rightComposer=await rightField.boundingBox();
    await replyBox(third).fill(leftDraft);
    assert(Math.abs(leftComposer.y-rightComposer.y)<2,`same-height panes align their reply fields (${leftComposer.y}, ${rightComposer.y})`);
    await page.evaluate(()=>window.messengerDictationModels({enabled:true,ready:true,supported:true,selected:null,models:[]}));
    await content(second).locator('#compose .am-dictation-button').click();
    const recording=await page.evaluate(()=>window.dictationCommands.at(-1));
    assert.equal(recording.action,'start');
    await page.evaluate(id=>{
      window.messengerDictationEvent({id,event:'recording'});
      window.messengerDictationEvent({id,event:'text',text:'Проверочный голос'});
    },recording.id);
    assert.equal(await replyBox(second).inputValue(),'Проверочный голос');
    await replyBox(second).fill('');
    const microphone=content(second).locator('#compose .am-dictation-button');
    const microphoneAtRest=await microphone.boundingBox();
    await microphone.click();
    const sendRecording=await page.evaluate(()=>window.dictationCommands.at(-1));
    await page.evaluate(id=>window.messengerDictationEvent({id,event:'recording'}),sendRecording.id);
    const sendVoiceReply=content(second).locator('#answer-send');
    assert.equal(await microphone.getAttribute('aria-pressed'),'true');
    assert.deepEqual(await microphone.boundingBox(),microphoneAtRest);
    assert((await sendVoiceReply.boundingBox()).x<microphoneAtRest.x);
    const voiceReply=page.waitForResponse(res=>new URL(res.url()).pathname==='/api/task-answer');
    await sendVoiceReply.click();
    assert.equal(await sendVoiceReply.isDisabled(),true);
    assert.equal(await page.evaluate(()=>window.dictationCommands.at(-1).action),'stop');
    await page.evaluate(id=>{
      window.messengerDictationEvent({id,event:'text',text:'Подтверждаю голосом'});
      window.messengerDictationEvent({id,event:'text',text:'Дубликат'});
    },sendRecording.id);
    assert.equal((await voiceReply).request().postDataJSON().text,'Подтверждаю голосом');
    assert.equal(writes.filter(write=>write.body?.text==='Подтверждаю голосом').length,1);
    assert.equal(await primary.inputValue(),'Основной черновик');
    assert.equal(await replyBox(first).inputValue(),'Черновик в нижней панели');
    if(output)await page.screenshot({path:path.join(output,'task-split.png')});
    await page.setViewportSize({width:760,height:850});
    assert.equal(await page.locator('.am-pane-grid').evaluate(grid=>getComputedStyle(grid).gridTemplateColumns.split(' ').length),1);
    await page.waitForFunction(()=>document.querySelectorAll('.am-pane-header[data-caption]').length===1);
    assert.equal(await archive.evaluate(node=>node.parentElement.classList.contains('am-task-toolbar')),true);
    await page.setViewportSize({width:1450,height:900});
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const whileHidden=count('game-1');
    await page.waitForTimeout(350);
    assert.equal(count('game-1'),whileHidden);
    await page.evaluate(()=>{
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await tab(third).click();
    await openStatistic(first);
    await tabChip(first).and(page.locator('[data-active]')).waitFor();
    await verifySplit();
    assert.equal(await replyBox(first).inputValue(),'Черновик в нижней панели');
    await page.locator('#stats-open').click();
    const before=count('game-1')+count('game-2')+count('game-3');
    await page.waitForTimeout(350);
    assert.equal(count('game-1')+count('game-2')+count('game-3'),before);
    assert.deepEqual(errors,[]);
    const clientReady=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/client-info');
    await page.reload();
    const clientInfo=await clientReady;
    assert(clientInfo.ok());
    await clientInfo.finished();
    await tabs.first().waitFor();
    await verifySplit();
    assert.equal(await tab(first).getAttribute('aria-selected'),'true');
    await panel(first).waitFor();
    await panel(third).waitFor();
    for(const title of [first,second,third]){
      if(title===third)assert.equal(await strip.getByRole('tab',{name:third,exact:true}).isVisible(),true);
      await tab(title).focus();
      await tab(title).press('Delete');
    }
    assert.equal(await board.count(),0);
    await newTask.waitFor();
    assert.equal(await mainTitle.textContent(),'Новая задача');
    assert.equal(await newTask.evaluate(input=>input===document.activeElement),true);
    await page.waitForResponse(response=>new URL(response.url()).pathname==='/api/window');
    assert.equal(await page.locator('#thread .am-message-content').count(),0);
    assert.equal(await mainTitle.textContent(),'Новая задача');
    await page.locator('#machines .am-sidebar-task').filter({hasText:initialTitle}).click();
    await primary.waitFor();
    await page.locator('#answer-context').getByRole('button',{name:'Модель',exact:true}).click();
    await page.locator('#answer-model-menu').getByRole('option',{name:'Codex Astra 6.2 High',exact:true}).click();
    await page.locator('#answer-access').click();
    await page.getByRole('menuitemradio',{name:/С ограничениями/}).click();
    await primary.fill('Продолжи проверку');
    assert(await page.locator('#answer-send').isDisabled());
    assert(await page.locator('#task-stop').isVisible());
    stoppedPrimary=true;
    const stopped=page.locator('#thread .am-message-content > .am-chat-status').getByText('Работа остановлена',{exact:true});
    await stopped.waitFor();
    assert.deepEqual(await stopped.evaluate(note=>{
      const actions=note.previousElementSibling;
      const style=getComputedStyle(note);
      return [
        actions.className,
        note.getBoundingClientRect().top-actions.getBoundingClientRect().bottom,
        parseFloat(style.marginBlockStart),
        note.closest('article').querySelectorAll('.am-meta').length
      ];
    }),['am-tool-group',16,16,0]);
    assert(!await page.getByText(/its report, if any/).count());
    await page.locator('#answer-text[placeholder="Продолжить в этой сессии…"]').waitFor();
    assert(await primary.isEnabled());
    if(output)await page.locator('.am-chat-body').screenshot({path:path.join(output,'stopped-conversation.png')});
    await primary.fill('Продолжи проверку');
    const followup=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/task-note');
    await page.locator('#answer-send').click();
    const continuation=(await followup).postDataJSON();
    assert.equal(continuation.task,'game-4');
    assert.equal(continuation.text,'Продолжи проверку');
    assert.equal(continuation.model,'gpt-6.2-astra[effort=high]');
    assert.equal(continuation.access,'standard');
    resumedPrimary=true;
    const thinking=page.locator('#thread .am-message-content > .am-turn-progress').getByText('Размышляю',{exact:true});
    await thinking.waitFor();
    assert(await stopped.evaluate(note=>note.closest('article').nextElementSibling.querySelector('.am-outgoing').textContent.includes('Продолжи проверку')));
    assert.equal(await thinking.evaluate(note=>note.closest('article').querySelectorAll('.am-meta').length),0);
    remoteCoordinatorStage='pending';
    await thinking.waitFor({state:'detached'});
    const transportReceipts=page.locator('#thread').getByText(/Ждём подтверждения от|Принято на компьютере/);
    assert.equal(await transportReceipts.count(),0);
    const coordinatorMark=page.locator('#machines .am-sidebar-task').filter({hasText:third}).getByRole('img',{name:'Координатор',exact:true});
    assert.equal(await coordinatorMark.count(),0,'the opening directive alone must not add the mark');
    const streamingReply=page.locator('#thread .am-message-content');
    remoteCoordinatorStage='partial-first';
    await streamingReply.getByText('Проверяю',{exact:true}).waitFor();
    await coordinatorMark.waitFor();
    assert.equal(await coordinatorMark.evaluate(mark => Boolean(mark.closest('.am-coordinator-running'))),false,
      'a coordinator on a computer out of contact keeps only the neutral role mark');
    remoteCoordinatorStage='partial-second';
    await streamingReply.getByText('Проверяю результат',{exact:true}).waitFor();
    remoteCoordinatorStage='finished';
    await page.getByText('Задача отправлена на Мак.',{exact:true}).waitFor();
    assert.equal(await transportReceipts.count(),0);
    if(output)await page.locator('.am-chat-body').screenshot({path:path.join(output,'remote-delivery.png')});
    await primary.fill('Как ты отправил задачу?');
    assert(await page.locator('#answer-send').isEnabled(),'the completed conversation feed must unblock a follow-up ahead of the sidebar');
    const remoteFollowup=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/task-note');
    await page.locator('#answer-send').click();
    assert.deepEqual((await remoteFollowup).postDataJSON().text,'Как ты отправил задачу?');
    remoteCoordinatorStage='';
    await openStatistic('Звуки меню');
    await page.getByText('Ответ по задаче game-3',{exact:true}).waitFor();
    assert.equal(await board.count(),0);
    await open(second);
    await tab(second).waitFor();
    await noOpenActions(second);
    const beforeOpening=await board.locator('.am-pane-cell:visible').count();
    const beforeTabs=await tabs.allTextContents();
    const popupOpening=page.waitForEvent('popup');
    await open(first,'Открыть в окне');
    const detached=await popupOpening;
    detached.setDefaultTimeout(6500);
    detached.on('pageerror',error=>errors.push(error.message));
    await detached.getByText('Ответ по задаче game-1',{exact:true}).waitFor({state:'attached'});
    await detached.locator('#thread').waitFor();
    await detached.getByRole('textbox',{name:'Ответ исполнителю'}).waitFor();
    assert.equal(await detached.locator('.am-sidebar').isVisible(),false);
    assert.equal((await detached.title()),first);
    assert.equal(await board.locator('.am-pane-cell:visible').count(),beforeOpening);
    assert.deepEqual(await tabs.allTextContents(),beforeTabs);
    assert.equal(await tab(first).count(),0);
    await noOpenActions(first);
    await detached.close();
    await page.locator('#machines .am-sidebar-task').filter({hasText:first}).click({button:'right'});
    await openActions.first().waitFor();
    assert.equal(await openActions.count(),3);
    assert.equal(await page.getByRole('menu').locator(':scope > :first-child').textContent(),'Переименовать задачу');
    assert.deepEqual(await page.getByRole('menu').locator(':scope > hr ~ *').allTextContents(),
      ['Открыть во вкладке','Открыть рядом','Открыть в окне']);
    await page.keyboard.press('Escape');
    await open(first,'Открыть рядом');
    await panel(first).waitFor();
    assert.equal(await board.locator('.am-pane-cell:visible').count(),beforeOpening+1);
    assert((await cell(first).boundingBox()).x>(await cell(second).boundingBox()).x);
    assert.equal(page.context().pages().length,1);
    await noOpenActions(first);
    await tab(first).press('Delete');
    await tab(second).press('Delete');
    const singleHeaderTab=tab('Звуки меню');
    await singleHeaderTab.waitFor();
    const heading=await singleHeaderTab.boundingBox();
    await startDrag(page.locator('#machines .am-sidebar-task').filter({hasText:first}).locator('.am-sidebar-task-meta'));
    await dragTo(heading.x+heading.width/2,heading.y+heading.height/2);
    await preview.waitFor();
    assert(Math.abs((await preview.boundingBox()).y-heading.y)<1);
    await page.mouse.up();
    await preview.waitFor({state:'hidden'});
    assert((await cell(first).boundingBox()).x<(await cell('Звуки меню').boundingBox()).x,
      'dropping over the active title opens a column to its left');
    const statsSlot=await cell(first).boundingBox();
    const otherColumn=await cell('Звуки меню').boundingBox();
    await openStatistic('Экспорт отчёта');
    await panel('Экспорт отчёта').frameLocator('iframe').getByText('Ответ по задаче tools-1',{exact:true}).waitFor();
    const projectPicker=page.locator('[aria-controls="project-select-menu"]');
    const projectMenu=page.locator('#project-select-menu');
    await projectPicker.click();
    await projectMenu.waitFor({state:'visible'});
    await panel('Экспорт отчёта').frameLocator('iframe').getByText('Ответ по задаче tools-1',{exact:true}).click();
    await projectMenu.waitFor({state:'hidden'});
    assert.deepEqual(await cell('Экспорт отчёта').boundingBox(),statsSlot);
    assert.deepEqual(await cell('Звуки меню').boundingBox(),otherColumn);
    assert.equal(await tab(first).count(),0);
    assert.equal(await tabs.count(),2);
    await openStatistic(first);
    await panel(first).waitFor();
    assert.deepEqual(await cell(first).boundingBox(),statsSlot);
    await singleHeaderTab.click();
    await sidebarTask.click();
    await archive.click();
    const archivedTask=page.locator('#task-list .am-task').filter({hasText:'Звуки меню'});
    await archivedTask.click();
    assert.equal(await archivedTask.getAttribute('aria-pressed'),'true');
    await archive.click();
    assert.deepEqual(await cell('Звуки меню').boundingBox(),otherColumn);
    assert.deepEqual(await cell(first).boundingBox(),statsSlot);
    assert.equal(await tabs.count(),2);
    await tab(first).click();
    await page.locator('#task-new').click();
    await newTask.waitFor();
    assert.deepEqual(await cell('Новая задача').boundingBox(),statsSlot);
    assert.deepEqual(await cell('Звуки меню').boundingBox(),otherColumn);
    assert.equal(await tabs.count(),2);
    const draftFoot=page.locator('#task-draft .am-composer-context');
    const replyFoot=panel('Звуки меню').frameLocator('iframe').locator('#answer-context');
    await replyFoot.waitFor();
    assert.equal((await draftFoot.boundingBox()).y,(await replyFoot.boundingBox()).y);
    assert.equal((await draftFoot.boundingBox()).height,(await replyFoot.boundingBox()).height);
    const newTitle='Задача из активной панели';
    const sendDraft=page.locator('#task-draft-send');
    await sendDraft.waitFor({state:'hidden'});
    await page.evaluate(()=>window.messengerDictationModels({enabled:true,ready:true,supported:true,selected:null,models:[]}));
    await page.locator('#task-draft .am-dictation-button').click();
    const draftRecording=await page.evaluate(()=>window.dictationCommands.at(-1));
    await page.evaluate(id=>window.messengerDictationEvent({id,event:'recording'}),draftRecording.id);
    await sendDraft.click();
    assert.equal(await page.evaluate(()=>window.dictationCommands.at(-1).action),'stop');
    await page.evaluate(({id,text})=>window.messengerDictationEvent({id,event:'text',text}),{id:draftRecording.id,text:newTitle});
    await panel(newTitle).getByText(newTitle,{exact:true}).waitFor();
    assert.deepEqual(await cell(newTitle).boundingBox(),statsSlot);
    assert.deepEqual(await cell('Звуки меню').boundingBox(),otherColumn);
    assert.equal(await tabs.count(),2);
    await tabChip(newTitle).locator('.am-close-x').click();
    await tabChip('Звуки меню').locator('.am-close-x').click();
    await newTask.waitFor();
    assert.equal(await tabs.count(),0);
    assert.equal(await mainTitle.textContent(),'Новая задача');
    await page.locator('#machines .am-sidebar-task').filter({hasText:second}).click();
    await page.locator('#thread').getByRole('button',{name:'Guide',exact:true}).click();
    await fileView.getByRole('heading',{name:'Guide',exact:true}).waitFor();
    await checkArchiveWithReader();
    const singleChatDrop=await page.locator('#task-layout > .am-chat').boundingBox();
    await startDrag(fileTab);
    await dragTo(singleChatDrop.x+singleChatDrop.width*.9,singleChatDrop.y+singleChatDrop.height/2);
    await preview.waitFor();
    await page.mouse.up();
    await preview.waitFor({state:'hidden'});
    assert((await fileTab.locator('xpath=ancestor::*[@data-task-pane]').boundingBox()).x>(await cell(second).boundingBox()).x);
    await page.getByTitle('Закрыть Guide.md',{exact:true}).click();
    // Move a file out of its own split, then follow the same report link again.
    // This runs with a single chat and with another file left in the reader.
    const singleChatThread=page.locator('#thread');
    await singleChatThread.getByRole('button',{name:'Script',exact:true}).click();
    await singleChatThread.getByRole('button',{name:'Guide',exact:true}).click();
    for(const [file,link,text] of [
      [fileTab,'Guide','Guide'],
      [scriptTab,'Script','console.log("script");'],
    ]){
      const chat=await cell(second).boundingBox();
      await startDrag(file);
      await dragTo(chat.x+chat.width/2,chat.y+chat.height*.9);
      await preview.waitFor();
      await page.mouse.up();
      const split=file.locator('xpath=ancestor::*[@data-task-pane]');
      await split.getByText(text,{exact:true}).waitFor();
      const top=await cell(second).boundingBox();
      assert((await split.boundingBox()).y>top.y,'file opens below the chat');
      await startDrag(file);
      await dragTo(top.x+top.width*.9,top.y+top.height/2);
      await preview.waitFor();
      await page.mouse.up();
      await split.getByText(text,{exact:true}).waitFor();
      const moved=await split.boundingBox(),left=await cell(second).boundingBox();
      assert(moved.x>left.x&&moved.y===left.y,'the same file moves beside the chat');
      assert.equal(await page.locator('.am-pane-cell:not([hidden])').count(),2);
      await singleChatThread.getByRole('button',{name:link,exact:true}).click();
      await split.getByText(text,{exact:true}).waitFor();
      assert.equal(await file.count(),1);
      await file.locator('..').getByRole('button',{name:'Закрыть',exact:true}).click();
      await singleChatThread.getByRole('button',{name:link,exact:true}).click();
      await sideReader.getByText(text,{exact:true}).waitFor();
      await file.locator('..').getByRole('button',{name:'Закрыть',exact:true}).click();
    }
    await tabChip(second).locator('.am-close-x').click();
    await newTask.waitFor();
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({engine,result:'passed'}));
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error);process.exitCode=1;});

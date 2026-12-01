// Exercise the composer queue without opening a client or running a model.
// Optional: PLAYWRIGHT_MODULE, BROWSER_ENGINE, BROWSER_EXECUTABLE, SCREENSHOT_DIR.
const {strict: assert} = require('node:assert');
const fs = require('node:fs/promises');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assets = path.resolve(__dirname, '../internal/localui/assets');

async function review(browser, colorScheme, output) {
  const context = await browser.newContext({
    viewport:{width:1040,height:710}, colorScheme, locale:'ru-RU',
    reducedMotion:!output&&colorScheme==='light'?'reduce':'no-preference',
    ...(output&&colorScheme==='dark'?{recordVideo:{dir:output,size:{width:1040,height:710}}}:{}),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const time = offset => new Date(Date.now()-60000+offset).toISOString();
  const began = time(0);
  const task = {
    id:'settings', project:'Атлас', agent:'codex', title:'Экран настроек игры',
    state:'running', created_at:began, started_at:began, updated_at:began,
    folder:'/fictional/atlas', model:'gpt-6.2-sol[effort=medium]',
  };
  const siblingTask = {...task,id:'graphics',title:'Настройки графики'};
  const thread = [
    {kind:'task',author:'owner',text:'Собери экран настроек игры с ползунками громкости и переключателем субтитров.',at:began},
    {kind:'text',text:'Собрал основные настройки. Сейчас проверяю, что значения сохраняются после перезапуска игры.',at:time(1000),run:1},
    {kind:'command_start',title:'npm test -- settings',at:time(2000),run:1},
  ];
  let sequence = 0;
  let feedRevision = 0, wakeFeedWatch;
  const notes = [];
  const fixtures = {
    '/api/window':{
      projects:[{name:task.project,folder:task.folder}], project:task.project, folder:task.folder,
      computer_name:'Этот Mac', tasks_enabled:true, tasks:[task,siblingTask], shared:[], change_watch:true,
      agents:[{agent:'codex',cli:'/fictional/codex',models:[task.model]}],
    },
    '/api/server':{host:{running:false,enabled:false,addresses:[]}, member:{connected:false},peers:[],updates:[],accept:true},
    '/api/discovery':{agents:[]},
    '/api/client-info':{client:'running',outdated:false},
    '/api/machine-order':{order:null},
    '/api/self-update':{current:'1.0.20'},
  };
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname;
    if(endpoint==='/api/task-note'){
      const {text} = route.request().postDataJSON();
      const id = 'note-'+(++sequence);
      notes.push({kind:'note',author:'owner',state:'pending',text,at:time(3000+sequence*100),
        note_id:id,deletable_note:id,steerable_note:true});
    }else if(endpoint==='/api/task-note-delete'||endpoint==='/api/task-note-steer'){
      const {note:id} = route.request().postDataJSON();
      const i = notes.findIndex(note=>note.note_id===id&&note.state==='pending');
      assert.notEqual(i,-1);
      if(endpoint.endsWith('delete'))notes.splice(i,1);
      else Object.assign(notes[i],{state:'steered',deletable_note:'',steerable_note:false});
    }else if(endpoint==='/api/task'){
      return route.fulfill({json:{task,items:[...thread,...notes]}});
    }else if(endpoint==='/api/window-changes'){
      // Sending a reply must show its queue entry even while the background
      // watch is waiting and the task list revision stays the same.
      if(url.searchParams.get('feed')===String(feedRevision)){
        await new Promise(resolve=>{wakeFeedWatch=resolve;});
      }
      return route.fulfill({json:{window:'unchanged',feed:String(feedRevision)}});
    }
    if(endpoint.startsWith('/api/'))return route.fulfill({json:fixtures[endpoint]||{ok:true}});
    const file = endpoint==='/'?'index.html':endpoint.slice(1);
    const type = {'.html':'text/html','.css':'text/css','.js':'text/javascript',
      '.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'}[path.extname(file)];
    if(!type)return route.fulfill({status:404,body:''});
    try{
      let body = await fs.readFile(path.join(assets,file));
      if(file==='index.html')body=body.toString().replace('<body>', '<body class="am-mac-titlebar">')
        .replace('id="am-concept"', 'id="am-concept" class="am-task-sidebar-preview"');
      return route.fulfill({contentType:type,body});
    }catch(error){
      if(error.code!=='ENOENT')throw error;
      return route.fulfill({status:404,body:''});
    }
  });
  await page.addInitScript(()=>{
    localStorage.setItem('kotel-sidebar-group','nested');
    window.queueFlights=0;
    new MutationObserver(records=>{
      for(const record of records){
        for(const node of record.addedNodes){
          if(node.classList?.contains('am-answer-queue-flight'))window.queueFlights++;
        }
      }
    }).observe(document,{childList:true,subtree:true});
  });
  if(output&&colorScheme==='dark')await page.addInitScript(()=>{
    document.addEventListener('click',event=>{
      if(!event.target.closest('#compose'))return;
      const mark=document.createElement('div');
      mark.style.cssText='position:fixed;z-index:100;pointer-events:none;width:30px;height:30px;'+
        'border:1.5px solid #a5c8ff;border-radius:50%;left:'+(event.clientX-15)+'px;top:'+(event.clientY-15)+'px';
      document.body.append(mark);
      mark.animate([{transform:'scale(.6)',opacity:.9},{transform:'scale(1.45)',opacity:0}],
        {duration:420,easing:'ease-out'}).finished.then(()=>mark.remove());
    });
  });
  const pause = ms => output?new Promise(resolve=>setTimeout(resolve,ms)):Promise.resolve();
  try{
    await page.goto('http://127.0.0.1/#fictional');
    await page.getByText(task.title,{exact:true}).first().click();
    const queue = page.locator('#answer-queue');
    const rows = queue.locator('li');
    const history = page.locator('#thread');
    const input = page.locator('#answer-text');
    const send = page.getByRole('button',{name:'В очередь',exact:true});
    const first = 'Сделай кнопку «Сбросить настройки».';
    const second = 'Проверь, что после закрытия окна настроек фокус возвращается на ту же кнопку, с которой игрок его открыл.';
    const third = 'Сохрани короткое видео для команды.';
    await history.getByText('Собрал основные настройки.',{exact:false}).waitFor();
    assert.equal(await queue.isVisible(),false);
    const fieldStyle = () => page.locator('#compose .am-compose-field').evaluate(field=>{
      const style=getComputedStyle(field);
      return [style.borderTopWidth,style.borderRadius,style.backgroundColor,style.boxShadow];
    });
    const emptyFieldStyle = await fieldStyle();
    const actionRects = async controls => controls.evaluateAll(buttons=>buttons.map(button=>{
      const {left,right,width}=button.getBoundingClientRect();
      return {left,right,width};
    }).sort((first,second)=>first.left-second.left));
    const actionGaps = rects=>rects.slice(1).map((rect,index)=>rect.left-rects[index].right);
    const sidebarFooter = await actionRects(page.locator('#settings-open, #limits-open, #stats-open'));
    assert.deepEqual(sidebarFooter.map(rect=>rect.width),[28,28,28]);
    assert.deepEqual(actionGaps(sidebarFooter),[4,4]);
    const sidebarTop = await actionRects(page.locator('#project-select + button, #sidebar-group + button, #project-new'));
    assert.deepEqual(actionGaps(sidebarTop),actionGaps(sidebarFooter),'the upper sidebar matches its footer');
    const composerFooter = await actionRects(page.locator('#answer-model + button, #answer-access, #answer-tokens'));
    assert.deepEqual(actionGaps(composerFooter),actionGaps(sidebarFooter),'model, access and usage match the sidebar footer');
    const glyph = locator=>locator.first().evaluate(svg=>{
      const {width,height}=svg.getBoundingClientRect();
      return {width,height,stroke:getComputedStyle(svg).strokeWidth,
        paths:[...svg.querySelectorAll('path')].map(path=>path.getAttribute('d'))};
    });
    const project = page.locator('.am-sidebar-folder').filter({hasText:task.title}).locator('.am-folder-heading');
    await project.click();
    assert.equal(await project.getAttribute('aria-expanded'),'false');
    const closedFolder = await glyph(project.locator('svg'));
    assert.deepEqual(await glyph(page.locator('#answer-project svg')),closedFolder);
    await project.click();
    assert.equal(await project.getAttribute('aria-expanded'),'true');
    assert.deepEqual(await glyph(page.locator('#answer-project svg')),closedFolder);
    assert.deepEqual(await glyph(page.locator('#answer-computer svg')),await glyph(page.locator('.am-machine-presence.online svg')));
    await input.fill(first);
    await pause(650);
    await send.click();
    await rows.getByText(first,{exact:true}).waitFor();
    await pause(520);
    await input.fill(second);
    await pause(620);
    await send.click();
    await rows.getByText(second,{exact:true}).waitFor();
    await pause(520);
    await input.fill(third);
    await pause(540);
    await send.click();
    await rows.getByText(third,{exact:true}).waitFor();
    assert.deepEqual(await rows.locator('.am-answer-queue-text').allTextContents(),[first,second,third]);
    assert.equal(await history.getByText(first,{exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>window.queueFlights),!output&&colorScheme==='light'?0:3);
    assert.equal(await page.locator('#answer-send').textContent(),'','the composer keeps its arrow');
    const summary = queue.locator('summary');
    assert.equal(await summary.innerText(),'В очереди 3, уйдут после текущего хода');
    const headerStyle = await summary.evaluate(header=>{
      const label=header.querySelector('[data-queue-label]');
      const count=header.querySelector('[data-queue-count]');
      const caption=header.querySelector('[data-queue-caption]');
      const styles=[label,count,caption].map(element=>getComputedStyle(element));
      return {
        colors:styles.map(style=>style.color),
        sizes:styles.map(style=>style.fontSize),
        backgrounds:styles.map(style=>style.backgroundColor),
        tops:[label,count,caption].map(element=>element.getBoundingClientRect().top),
      };
    });
    for(const values of [headerStyle.colors,headerStyle.sizes,headerStyle.tops]){
      assert.equal(new Set(values).size,1,'the whole header reads as one line');
    }
    const taskMetaSize = await page.locator('.am-sidebar-task[aria-pressed=true] .am-sidebar-task-meta')
      .evaluate(meta=>getComputedStyle(meta).fontSize);
    assert.equal(headerStyle.sizes[0],taskMetaSize,'the queue heading matches the sidebar agent and time');
    assert(headerStyle.backgrounds.every(color=>color==='rgba(0, 0, 0, 0)'), 'the count has no badge');
    assert.deepEqual(await rows.evaluateAll(items=>items.map(row=>getComputedStyle(row).borderTopWidth)),
      ['0px','0px','0px'],'queued messages share an uninterrupted panel');
    const heights=await rows.locator('.am-answer-queue-text').evaluateAll(items=>items.map(item=>item.getBoundingClientRect().height));
    assert.equal(heights[1],2*heights[0],'a long message wraps to two visible lines');
    const queueTextSpacing = await queue.evaluate(panel=>{
      const text=panel.querySelectorAll('summary > span:first-child, .am-answer-queue-text');
      const boxes=[...text].map(item=>item.getBoundingClientRect());
      const gaps=boxes.slice(1).map((box,index)=>box.top-boxes[index].bottom);
      const bottom=panel.getBoundingClientRect().bottom-parseFloat(getComputedStyle(panel).borderBottomWidth);
      return [...gaps,bottom-boxes.at(-1).bottom];
    });
    assert.deepEqual(queueTextSpacing,[8,8,8,8],'the heading, message previews and panel bottom use the same spacing');
    const panels = await queue.evaluate(panel=>{
      const field=panel.nextElementSibling;
      const queueBox=panel.getBoundingClientRect(),fieldBox=field.getBoundingClientRect();
      const style=getComputedStyle(panel);
      return {
        gap:fieldBox.top-queueBox.bottom,
        border:style.borderBottomWidth, radius:style.borderRadius,
        aligned:queueBox.left===fieldBox.left&&queueBox.right===fieldBox.right,
      };
    });
    const sidebarGap = await page.locator('.am-sidebar-folder > .am-sidebar-task-rows').filter({hasText:siblingTask.title}).evaluate(group=>{
      const [first,second]=group.querySelectorAll(':scope > .am-sidebar-task');
      return second.getBoundingClientRect().top-first.getBoundingClientRect().bottom;
    });
    assert(sidebarGap>0,'the sidebar tasks have a visible gap');
    assert.equal(panels.gap,sidebarGap,'the queue and input use the same gap as the sidebar tasks');
    assert.equal(panels.border,'1px','the queue has its own bottom edge');
    assert.equal(panels.radius,emptyFieldStyle[1],'both panels use the standard radius');
    assert(panels.aligned,'the two panels align horizontally');
    const disclosure = summary.locator('.am-answer-queue-disclosure svg');
    const iconCenter = icon=>icon.evaluate(svg=>{
      const {left,width}=svg.getBoundingClientRect();
      return left+width/2;
    });
    const disclosureCenter = await iconCenter(disclosure);
    for(const row of await rows.all()){
      const deleteIcon = row.getByRole('button',{name:'Удалить',exact:true}).locator('svg');
      assert.equal(await iconCenter(deleteIcon),disclosureCenter,'the disclosure and delete icons share a center line');
      const actions = await actionRects(row.getByRole('button'));
      assert.deepEqual(actions.map(rect=>rect.width),sidebarFooter.map(rect=>rect.width));
      assert.deepEqual(actionGaps(actions),actionGaps(sidebarFooter),'queue actions match the sidebar footer');
    }
    const scrolledDelete = await rows.first().locator('button:last-child > svg').evaluate(icon=>{
      const list=icon.closest('ol');
      list.style.maxBlockSize='32px';
      const {left,width}=icon.getBoundingClientRect();
      const scrolls=list.scrollHeight>list.clientHeight;
      list.style.removeProperty('max-block-size');
      return {center:left+width/2,scrolls};
    });
    assert(scrolledDelete.scrolls,'the long queue can scroll');
    assert.equal(scrolledDelete.center,disclosureCenter,'a scrolling queue keeps the disclosure aligned');
    assert.deepEqual(await fieldStyle(),emptyFieldStyle,'the composer keeps its own surface');
    const draft = 'Добавь подсказку к переключателю субтитров.';
    await input.fill(draft);
    await pause(750);
    if(output){
      await page.mouse.move(350,90);
      await input.evaluate(node=>node.blur());
      await page.screenshot({path:path.join(output,'queue-'+colorScheme+'.png'),animations:'disabled'});
    }
    await queue.locator('summary').click();
    assert.equal(await rows.first().isVisible(),false);
    assert.equal(await iconCenter(disclosure),disclosureCenter,'the disclosure stays aligned when collapsed');
    await pause(400);
    await queue.locator('summary').click();
    await pause(380);
    await rows.filter({hasText:second}).getByRole('button',{name:'Вернуть в поле ввода'}).click();
    await rows.getByText(second,{exact:true}).waitFor({state:'detached'});
    assert.equal(await input.inputValue(),draft+'\n\n'+second);
    await pause(720);
    await input.fill('Проверь фокус после закрытия окна по Escape.');
    await send.click();
    await rows.getByText('Проверь фокус после закрытия окна по Escape.',{exact:true}).waitFor();
    await pause(520);
    await rows.filter({hasText:third}).getByRole('button',{name:'Удалить',exact:true}).click();
    await rows.getByText(third,{exact:true}).waitFor({state:'detached'});
    assert.equal(await input.inputValue(),'');
    await pause(650);
    await rows.filter({hasText:first}).getByRole('button',{name:'Отправить сейчас'}).click();
    await history.getByText(first,{exact:true}).waitFor();
    assert.equal(await rows.getByText(first,{exact:true}).count(),0);
    await pause(800);
    Object.assign(notes.at(-1),{state:'delivered',deletable_note:'',steerable_note:false});
    feedRevision++;
    wakeFeedWatch?.();
    await history.getByText('Проверь фокус после закрытия окна по Escape.',{exact:true}).waitFor();
    await queue.waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    await pause(850);
  }catch(error){
    console.error(await page.locator('body').innerText(), errors);
    throw error;
  }finally{
    const video=page.video();
    wakeFeedWatch?.();
    await context.close();
    if(video){
      await video.saveAs(path.join(output,'queue-demo.webm'));
      await video.delete();
    }
  }
}

(async()=>{
  const engine=process.env.BROWSER_ENGINE||'chromium';
  const browser=await playwright[engine].launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
  try{
    for(const scheme of ['dark','light'])await review(browser,scheme,process.env.SCREENSHOT_DIR);
    console.log('Message queue checks passed in '+engine+' (dark and light).');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

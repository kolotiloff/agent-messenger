// Real composer and picker with fictional HTTP responses. No client or model.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const {projects, reply} = require('./check-window-project-split.cjs');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assets = path.resolve(__dirname, '../internal/localui/assets');

(async () => {
  const browser = await playwright[process.env.BROWSER_ENGINE || 'chromium'].launch();
  try {
    const page = await browser.newPage({viewport:{width:1200,height:800},locale:'ru-RU'});
    page.setDefaultTimeout(5000);
    const medium = 'gpt-6.2-sol[effort=medium]', high = 'gpt-6.2-sol[effort=high]';
    const textAttachment = '# Plan\n\n  Keep the indentation.';
    const attachment = {path:'plan.md',data:Buffer.from(textAttachment).toString('base64')};
    let incompatible = false, delayNext, delayUsage, pickerStarted, usage = 0;
    const probes = [], taskStarts = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => { window.amDesktop = 'mac'; });
    await page.route('https://messenger-preview.test/**', async route => {
      const url = new URL(route.request().url());
      const endpoint = url.pathname;
      if (endpoint === '/api/codex-composer-commands') {
        const payload = route.request().postDataJSON();
        probes.push(payload);
        const delay = delayNext;
        delayNext = undefined;
        if (delay) await delay;
        if (incompatible) return route.fulfill({status:502,json:{ok:false,state:'client_outdated'}});
        return route.fulfill({json:{ok:true,result:{usage:true,reasoning:[medium, high].includes(payload.model) ? [medium,high] : []}}});
      }
      if (endpoint === '/api/codex-account-limits') {
        usage++;
        if (delayUsage) await delayUsage;
        return route.fulfill({json:{ok:true}});
      }
      if (endpoint === '/api/task-start') {
        taskStarts.push(route.request().postDataJSON());
        return route.fulfill({json:{ok:true,result:'fixture-new-task'}});
      }
      if (endpoint === '/api/pick') {
        const {kind}=route.request().postDataJSON();
        await new Promise(resolve=>pickerStarted(resolve));
        return route.fulfill({json:{ok:true,attachments:kind==='attach-file'?[attachment]:[]}});
      }
      if (endpoint.startsWith('/api/')) {
        const fixture = reply(url,url.searchParams.get('project') || 'game',projects);
        if (endpoint === '/api/window') fixture.agents[0].cli = '/fictional/codex';
        return route.fulfill({json:fixture});
      }
      if (endpoint === '/') {
        const body = await fs.readFile(path.join(assets,'index.html'),'utf8');
        return route.fulfill({contentType:'text/html; charset=utf-8',
          body:body.replace('id="am-concept"','id="am-concept" class="am-task-sidebar-preview"')});
      }
      const name = endpoint.slice(1);
      return route.fulfill({path:path.join(assets,name)}).catch(()=>route.abort());
    });
    await page.goto('https://messenger-preview.test/#preview-only');
    await page.locator('#thread').getByText('Сообщение из game',{exact:true}).waitFor();
    await page.locator('#task-new').click();
    const input = page.locator('#task-draft-text');
    const picker = page.locator('#composer-commands');
    const visible = command => picker.getByRole('option',{name:new RegExp('^'+command)});
    const model = page.locator('#task-draft-model');
    const computer = page.locator('#task-draft-computer');
    const modelOption = id => page.locator('#task-draft-model-menu [role=option]').filter({hasText:id});
    const checkRoute = async (selection, target, confirmed) => {
      await input.fill('');
      await computer.selectOption(target,{force:true});
      await model.selectOption(selection,{force:true});
      const before = probes.length;
      const answer = selection.startsWith('codex:') && !target ?
        page.waitForResponse(response=>response.url().endsWith('/api/codex-composer-commands')) : null;
      await input.fill('/');
      if (answer) {
        await answer;
        assert.equal(probes.length,before+1);
      }
      await visible('/model').waitFor();
      if (confirmed) await visible('/reasoning').waitFor();
      else if (answer && !incompatible) await visible('/usage').waitFor();
      assert.equal(await visible('/reasoning').isVisible(),confirmed);
      assert.equal(await visible('/shell').count(),0);
      if (!answer) {
        assert.equal(probes.length,before);
        assert.equal(await visible('/usage').count(),0);
      }
    };
    await checkRoute('codex:'+medium,'',true);
    assert.deepEqual(probes.at(-1),{project:'game',model:medium});
    await input.fill('/reasoning');
    await input.press('Enter');
    const modelMenu=page.locator('#task-draft-model-menu');
    await modelMenu.waitFor();
    assert.deepEqual(await modelMenu.getByRole('option').allTextContents(),['Sol 6.2 Medium','Sol 6.2 High']);
    await modelOption('Sol 6.2 High').click();
    assert.equal(await model.inputValue(),'codex:'+high);
    assert.equal(await input.inputValue(),'');
    assert.deepEqual(taskStarts,[]);
    await checkRoute('codex:gpt-6-luna[effort=high]','',false);
    await checkRoute('claude:claude-opus-4-8','',false);
    await checkRoute('codex:'+medium,'pc1',false);
    await checkRoute('cursor:composer-2.5[effort=medium]','pc1',false);
    incompatible=true;
    await checkRoute('codex:'+medium,'',false);
    assert.equal(await visible('/usage').count(),0);

    incompatible=false;
    await input.fill('');
    let completeProbe;
    delayNext = new Promise(resolve => { completeProbe=resolve; });
    const delayed = page.waitForRequest(request=>request.url().endsWith('/api/codex-composer-commands'));
    await input.fill('/');
    await delayed;
    await model.selectOption('claude:claude-opus-4-8',{force:true});
    completeProbe();
    await visible('/model').waitFor();
    assert.equal(await visible('/reasoning').count(),0);
    assert.equal(await visible('/usage').count(),0);

    await checkRoute('codex:'+medium,'',true);
    await input.fill('/usage');
    const limits = page.waitForResponse(response=>response.url().endsWith('/api/codex-account-limits'));
    await input.press('Enter');
    await limits;
    const limitsPanel = page.locator('#agent-limits:popover-open');
    await limitsPanel.waitFor();
    await page.keyboard.press('Escape');
    await limitsPanel.waitFor({state:'hidden'});
    assert.equal(usage,1);
    assert.deepEqual(taskStarts,[]);

    let completeUsage;
    delayUsage = new Promise(resolve => { completeUsage=resolve; });
    await input.fill('/usage');
    await visible('/usage').waitFor();
    const usageRequest = page.waitForRequest(request=>request.url().endsWith('/api/codex-account-limits'));
    await input.press('Enter');
    await usageRequest;
    await input.fill('/reasoning');
    await visible('/reasoning').waitFor();
    const refreshed = page.waitForResponse(response=>new URL(response.url()).pathname==='/api/window');
    completeUsage();
    await refreshed;
    await input.evaluate(async () => {
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    assert.equal(usage,2);
    assert.equal(await limitsPanel.isVisible(),false,'an older usage result cannot take over a new command');
    assert(await visible('/reasoning').isVisible());
    await input.press('Enter');
    await modelOption('Sol 6.2 High').click();
    await input.fill('/attach');
    await visible('/attach').waitFor();
    await input.press('Enter');
    const attachMenu=page.locator('#task-draft-add-menu:popover-open');
    const filePicker=attachMenu.getByRole('button',{name:'Добавить файл…',exact:true});
    const folderPicker=attachMenu.getByRole('button',{name:'Добавить папку…',exact:true});
    const pathPicker=attachMenu.getByRole('button',{name:'Указать путь…',exact:true});
    const rows=await Promise.all([filePicker,folderPicker,pathPicker].map(button=>button.boundingBox()));
    assert.deepEqual(rows.slice(1).map((row,index)=>row.y-rows[index].y-rows[index].height),[4,4]);
    for(const [button,kind] of [[folderPicker,'attach-folder'],[filePicker,'attach-file']]){
      const pickerReady=new Promise(resolve=>{pickerStarted=resolve;});
      const request=page.waitForRequest(candidate=>candidate.url().endsWith('/api/pick'));
      await button.click();
      assert.equal((await request).postDataJSON().kind,kind);
      const releasePicker=await pickerReady;
      await attachMenu.locator('#task-draft-file:disabled').waitFor();
      const fills=await attachMenu.locator('button.am-select-option:disabled').evaluateAll(options=>
        options.map(option=>getComputedStyle(option).backgroundColor));
      assert.deepEqual(fills,['rgba(0, 0, 0, 0)','rgba(0, 0, 0, 0)']);
      releasePicker();
      if(kind==='attach-folder')await attachMenu.locator('#task-draft-folder:enabled').waitFor();
    }
    const attachments = page.locator('#task-draft .am-compose-field > .am-composer-attachments');
    const filePreview = attachments.locator('pre');
    await filePreview.waitFor();
    assert.equal(await filePreview.textContent(),textAttachment);
    await input.fill('/');
    await visible('/model').waitFor();
    const menuBox=await picker.boundingBox(), attachmentsBox=await attachments.boundingBox();
    assert(menuBox.y+menuBox.height<=attachmentsBox.y,'slash commands open above attached files');
    await input.fill('Fixture prompt');
    const sent = page.waitForRequest(request=>request.url().endsWith('/api/task-start'));
    await input.press('Enter');
    const payload = (await sent).postDataJSON();
    assert.equal(payload.model,high);
    assert.equal(payload.agent,'codex');
    assert.equal(payload.computer,'');
    assert.equal(payload.text,'Fixture prompt');
    assert.deepEqual(payload.attachments,[attachment]);
    assert.deepEqual(errors,[]);
    console.log('Composer commands passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode=1; });

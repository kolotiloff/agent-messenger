// Exercise the composer against a fictional native dictation bridge.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {projects, reply} = require('./check-window-project-split.cjs');
const assets = path.resolve(__dirname, '../internal/localui/assets');
const shots = process.env.SCREENSHOT_DIR;

(async () => {
  const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const engine = process.env.BROWSER_ENGINE || 'chromium';
  const browser = await playwright[engine].launch();
  try {
    const page = await browser.newPage({viewport:{width:1200,height:800},colorScheme:'dark',deviceScaleFactor:shots?2:1});
    const writes = [];
    await page.addInitScript(() => {
      window.amDesktop = 'mac';
      if (sessionStorage.getItem('fixture-no-dictation')) return;
      window.dictationCommands = [];
      window.webkit = {messageHandlers:{composerDictation:{
        postMessage:message => window.dictationCommands.push(message),
      }}};
    });
    await page.route('https://messenger-preview.test/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/task-metadata-notices') return route.fulfill({json: {ok: true, result: []}});
        if (request.method() === 'POST') writes.push(url.pathname);
        return route.fulfill({json:reply(url,url.searchParams.get('project') || 'game',projects)});
      }
      if (url.pathname === '/') {
        const body = (await fs.readFile(path.join(assets,'index.html'),'utf8'))
          .replace('id="am-concept"','id="am-concept" class="am-task-sidebar-preview"');
        return route.fulfill({contentType:'text/html; charset=utf-8',body});
      }
      return route.fulfill({path:path.join(assets,url.pathname.slice(1))});
    });
    await page.goto('https://messenger-preview.test/#preview-only');
    await page.getByText('Сообщение из game').waitFor();
    const last = () => page.evaluate(() => window.dictationCommands.at(-1));
    const emit = (id,event,text) => page.evaluate(data => window.messengerDictationEvent(data), {id,event,text});
    const models = state => page.evaluate(data => window.messengerDictationModels(data), state);
    const answer = page.locator('#answer-text');
    const mic = page.locator('#compose .am-dictation-button');
    const tiny = {id:'whisper-tiny',name:'Whisper Tiny',size:75000000,state:'available'};
    const base = {id:'whisper-base',name:'Whisper Base',size:142000000,state:'available'};
    const small = {id:'whisper-small',name:'Whisper Small',size:487601967,state:'available'};
    const voskSmall = {id:'vosk-model-small-ru-0.22',name:'Vosk Small',description:'vosk-small',size:46236750,state:'available'};
    const voskLarge = {id:'vosk-model-ru-0.42',name:'Vosk Large',description:'vosk-large',size:1937602113,state:'available'};
    const additionalModels = [small,voskSmall,voskLarge];
    const state = {enabled:false,ready:false,supported:true,selected:null,models:[tiny,base,...additionalModels]};
    assert.deepEqual(await last(),{action:'models'});
    assert.equal(await mic.isDisabled(),true);
    await page.locator('#settings-open').click();
    await page.locator('#settings-menu-open').click();
    await page.getByRole('button',{name:'Диктовка',exact:true}).click();
    assert.deepEqual(await last(),{action:'models'});
    const current=page.locator('#voice-model');
    const trigger=page.locator('[aria-controls="voice-model-menu"]');
    const menu=page.locator('#voice-model-menu');
    async function chooseModel(name){
      await trigger.click();
      await menu.getByRole('option',{name,exact:true}).click();
    }
    const voiceSwitch = page.getByRole('switch',{name:'Диктовка'});
    await models({...state,supported:false});
    await page.getByText('Диктовка недоступна в этой версии Kotel').waitFor();
    assert.equal(await voiceSwitch.isDisabled(),true);
    await models(state);
    assert(await trigger.isDisabled());
    assert.equal(await current.locator('option').textContent(),'Нет загруженных моделей');
    assert.equal(await mic.getAttribute('title'),'Включите диктовку в разделе «Диктовка»');
    assert.deepEqual(await page.locator('#voice-page h2').allTextContents(),['Диктовка']);
    const settingType = selector => page.locator(selector).evaluate(node => {
      const style=getComputedStyle(node);
      return [style.fontSize,style.fontWeight];
    });
    const voiceRowType=await settingType('#voice-enabled-label');
    assert.deepEqual(await settingType('#voice-models-title'),voiceRowType);
    assert.deepEqual(await page.locator('#voice-models-title').evaluate(title=>[
      title.parentElement.classList.contains('am-settings-roster'),getComputedStyle(title).borderBottomWidth,
      Math.round(title.getBoundingClientRect().height),
    ]),[true,'1px',44]);
    assert.equal(await page.locator('.am-settings > #voice-models-section.am-settings-roster').count(),1);
    assert.equal(await page.locator('#voice-microphone #voice-language-row').count(),1);
    assert.deepEqual(await settingType('#voice-microphone-title'),voiceRowType);
    assert.deepEqual(await page.locator('#voice-models > .am-setting-row').evaluateAll(
      rows=>rows.map(row=>getComputedStyle(row).borderTopWidth)),['0px','1px','1px','1px','1px']);
    for (const width of [1200, 800, 600, 390]) {
      await page.setViewportSize({width,height:800});
      const rows = await page.locator('#voice-page .am-inline-setting').evaluateAll(rows => rows.map(row => {
        const label = row.querySelector('label').getBoundingClientRect();
        const trigger = row.querySelector('.am-select-trigger').getBoundingClientRect();
        const bounds = row.getBoundingClientRect();
        return {
          contained: trigger.left >= bounds.left - 1 && trigger.right <= bounds.right + 1,
          endsAtRight: Math.abs(trigger.right - bounds.right) < 1,
          stacked: label.bottom <= trigger.top,
          width: trigger.width,
        };
      }));
      for (const row of rows) {
        assert.deepEqual(row, {contained:true,endsAtRight:true,stacked:width===390,width:224}, `Voice selector at ${width}px`);
      }
      for (const row of await page.locator('#voice-models > .am-setting-row').all()) {
        assert(await row.evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'Model row at '+width+'px');
      }
      const languageText=page.locator('#voice-language-row .am-select-value');
      assert.equal(await languageText.evaluate(text=>text.scrollWidth<=text.clientWidth+1),true);
    }
    await page.setViewportSize({width:1200,height:800});
    if(shots)await page.locator('#voice-page .am-settings').screenshot({path:path.join(shots,'settings-recognition.png')});
    await page.getByRole('button',{name:'Проверить микрофон'}).click();
    const microphoneCheck=await last();
    assert.equal(microphoneCheck.action,'test-microphone');
    await emit(microphoneCheck.id,'recording','10');
    await page.getByText('Скажите несколько слов').waitFor();
    await page.locator('#voice-mic-time').filter({hasText:/0:\d\d из 0:10/}).waitFor();
    await page.getByRole('button',{name:'Остановить запись'}).click();
    assert.deepEqual(await last(),{...microphoneCheck,action:'stop'});
    const wave=Buffer.alloc(44+32000);
    wave.write('RIFF');wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);
    wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);
    wave.writeUInt32LE(16000,24);wave.writeUInt32LE(32000,28);
    wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);
    wave.write('data',36);wave.writeUInt32LE(32000,40);
    await emit(microphoneCheck.id,'microphone-audio',wave.toString('base64'));
    const playback=page.locator('#voice-mic-audio');
    await playback.waitFor();
    await page.waitForFunction(()=>document.querySelector('#voice-mic-audio').duration===1);
    await emit(microphoneCheck.id,'text','Проверка записи');
    await page.getByText('Проверка записи',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Проверить микрофон'}).click();
    await playback.waitFor({state:'hidden'});
    assert.equal(await playback.getAttribute('src'),null);
    await emit((await last()).id,'microphone-unavailable');
    await page.locator('#voice-mic-status').getByText('Микрофон недоступен.').waitFor();
    for(const [label,option] of [['Режим сочетания','Удерживать во время речи'],['Язык речи','Русский'],['Остановка после тишины','15 секунд']]){
      await page.getByRole('button',{name:label,exact:true}).click();
      await page.getByRole('option',{name:option,exact:true}).click();
    }
    assert.deepEqual(await page.evaluate(()=>['voice-mode','voice-language','voice-silence'].map(id=>localStorage.getItem(id))),['hold','ru','15']);
    await page.setViewportSize({width:600,height:800});
    assert(await page.locator('#voice-page').evaluate(page=>page.scrollWidth<=page.clientWidth));
    await page.setViewportSize({width:1200,height:800});
    await voiceSwitch.click();
    assert.deepEqual(await last(),{action:'set-enabled',enabled:'true'});
    const enabled = {...state,enabled:true};
    await models(enabled);
    assert.equal(await voiceSwitch.getAttribute('aria-checked'),'true');
    assert.equal(await mic.getAttribute('title'),'Загрузите модель распознавания в разделе «Диктовка»');
    const downloadTiny=page.getByRole('button',{name:'Загрузить Whisper Tiny'});
    assert.equal(await downloadTiny.locator('svg path').count(),2);
    assert.equal(await downloadTiny.textContent(),'');
    await downloadTiny.click();
    assert.deepEqual(await last(),{action:'download',model:tiny.id});
    await models({...enabled,models:[{...tiny,state:'downloading',bytesDownloaded:0},base,...additionalModels]});
    const progress = page.getByRole('progressbar',{name:'Загрузка модели Whisper Tiny'});
    assert.match(await progress.textContent(), /Загрузка, 0 из 75\s+МБ \(0\s*%\)/);
    await models({...enabled,models:[{...tiny,state:'downloading',bytesDownloaded:28000000},base,...additionalModels]});
    assert.match(await progress.textContent(), /Загрузка, 28 из 75\s+МБ \(37\s*%\)/);
    assert.equal(await progress.getAttribute('aria-valuenow'),'37');
    const cancelTiny=page.getByRole('button',{name:'Отменить загрузку Whisper Tiny'});
    await page.mouse.move(0,0);
    await cancelTiny.evaluate(button=>button.blur());
    const drop=cancelTiny.locator('svg').first(),cross=cancelTiny.locator('svg').last();
    assert(await drop.isVisible()&&await cross.isHidden());
    assert.equal(await drop.locator('path').first().evaluate(n=>getComputedStyle(n).animationName),'am-update-arrow-drop');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await drop.locator('path').first().evaluate(n=>getComputedStyle(n).animationName),'none');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await cancelTiny.hover();
    assert(await drop.isHidden()&&await cross.isVisible());
    assert.equal(await cross.evaluate(svg=>getComputedStyle(svg).color),await cancelTiny.evaluate(button=>getComputedStyle(button).color));
    await page.locator('.am-button-tooltip:popover-open').filter({hasText:/^Отменить загрузку$/}).waitFor();
    await cancelTiny.click();
    assert.deepEqual(await last(),{action:'cancel-download',model:tiny.id});
    await models({...enabled,models:[{...tiny,state:'error',error:'download-failed'},base,...additionalModels]});
    await page.getByText('Не удалось загрузить модель').waitFor();
    await page.getByRole('button',{name:'Повторить Whisper Tiny'}).click();
    assert.deepEqual(await last(),{action:'download',model:tiny.id});
    const installed = [{...tiny,state:'installed'},{...base,state:'installed'},...additionalModels];
    await models({...enabled,ready:true,selected:tiny.id,models:installed});
    assert.equal(await page.locator('#voice-models').getByText('Загружено',{exact:true}).count(),2);
    assert.equal(await page.getByText('Не загружено',{exact:true}).count(),3);
    const deleteTiny=page.getByRole('button',{name:'Удалить модель Whisper Tiny'});
    assert.equal(await deleteTiny.locator('svg path').getAttribute('d'),
      await page.locator('#archive-clear svg path').getAttribute('d'));
    await deleteTiny.click();
    assert.deepEqual(await last(),{action:'remove-model',model:tiny.id});
    await models({...enabled,ready:true,selected:tiny.id,models:[{...installed[0],removalError:'recording'},...installed.slice(1)]});
    await page.getByText('Завершите запись перед удалением модели').waitFor();
    await deleteTiny.click();
    await models({...enabled,ready:false,selected:null,models:[tiny,...installed.slice(1)]});
    await page.getByRole('button',{name:'Загрузить Whisper Tiny'}).waitFor();
    assert.equal(await deleteTiny.count(),0);
    assert.equal(await mic.isDisabled(),true);
    assert.equal(await mic.getAttribute('title'),'Выберите загруженную модель в разделе «Диктовка»');
    await chooseModel('Whisper Base');
    assert.deepEqual(await last(),{action:'select',model:base.id});
    const whisperReady = {...enabled,ready:true,selected:base.id,models:[tiny,...installed.slice(1)]};
    await models(whisperReady);
    await page.getByText('Vosk Small — русский, компактная модель',{exact:true}).waitFor();
    const largeRow=page.locator('#voice-models .am-setting-row').filter({hasText:'Vosk Large'});
    await largeRow.getByText('Vosk Large — русский, выше точность, больше расход памяти',{exact:true}).waitFor();
    assert.match(await largeRow.textContent(),/1,94\s+ГБ/);
    await page.getByRole('button',{name:'Загрузить Vosk Large'}).click();
    assert.deepEqual(await last(),{action:'download',model:voskLarge.id});
    const installingModels=[...whisperReady.models.slice(0,-1),{...voskLarge,state:'installing'}];
    await models({...whisperReady,models:installingModels});
    await largeRow.getByText('Проверка файлов…',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Отменить загрузку Vosk Large'}).click();
    assert.deepEqual(await last(),{action:'cancel-download',model:voskLarge.id});
    assert.deepEqual(await current.locator('option').allTextContents(),['Whisper Base']);
    const bothInstalled=[tiny,installed[1],small,{...voskSmall,state:'installed'},{...voskLarge,state:'installed'}];
    await models({...whisperReady,models:bothInstalled});
    const rosterGeometry=()=>page.locator('#voice-models > .am-setting-row').evaluateAll(rows=>{
      const top=rows[0].getBoundingClientRect().top;
      const rect=node=>{
        const r=node.getBoundingClientRect();
        return [r.x,r.y-top,r.width,r.height];
      };
      return rows.map(row=>[rect(row),rect(row.children[1]),rect(row.querySelector('button'))]);
    });
    for(const width of [1100,600,390]){
      await page.setViewportSize({width,height:800});
      const before=await rosterGeometry();
      assert(Math.max(...before.map(([box])=>box[3]))-Math.min(...before.map(([box])=>box[3]))<=1,'equal model row heights including dividers');
      await chooseModel('Vosk Small');
      await models({...whisperReady,selected:voskSmall.id,modelLanguage:'ru',models:bothInstalled});
      const selectedRow=page.locator('#voice-models .am-setting-row').filter({hasText:'Vosk Small'});
      await selectedRow.getByText('Загружено',{exact:true}).waitFor();
      assert.equal(await current.inputValue(),voskSmall.id);
      assert.equal(await page.locator('#voice-models input').count(),0);
      assert.deepEqual(await rosterGeometry(),before,'row, size and delete positions after selection at '+width);
      assert(await page.locator('#voice-models').evaluate(list=>list.scrollWidth<=list.clientWidth));
      await chooseModel('Whisper Base');
      await models({...whisperReady,models:bothInstalled});
      assert.deepEqual(await rosterGeometry(),before,'restore Whisper selection at '+width);
    }
    await page.setViewportSize({width:1200,height:800});
    await trigger.press('ArrowDown');
    await menu.getByRole('option',{name:'Vosk Small',exact:true}).focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await last(),{action:'select',model:voskSmall.id});
    const ready={...whisperReady,selected:voskSmall.id,modelLanguage:'ru',models:bothInstalled};
    await models(ready);
    await page.locator('#voice-language-row').waitFor({state:'hidden'});
    await models({...whisperReady,models:bothInstalled});
    await page.locator('#voice-language-row').waitFor();
    assert.equal(await page.locator('#voice-language').inputValue(),'ru');
    await models(ready);
    await voiceSwitch.click();
    assert.deepEqual(await last(),{action:'set-enabled',enabled:'false'});
    await models({...ready,enabled:false,ready:false});
    assert.equal(await current.inputValue(),voskSmall.id);
    assert.equal(await mic.isDisabled(),true);
    await voiceSwitch.click();
    await models(ready);
    await page.locator('#settings-close').click();
    await mic.locator('xpath=self::button[not(@disabled) and not(@aria-disabled="true")]').waitFor();
    await answer.fill('До после');
    await answer.press('Meta+Shift+KeyD');
    const held=await last();
    assert.equal(held.action,'start');
    await emit(held.id,'recording');
    assert.deepEqual(await last(),{...held,action:'stop'});
    await emit(held.id,'empty');
    const field = page.locator('#compose .am-compose-field');
    const fieldAtRest = await field.boundingBox();
    const micPath = mic.locator('svg');
    for (const icon of [micPath, ...['#answer-add','#task-draft-add','#answer-send','#task-draft-send',
      '#shared-note-send','#task-draft .am-dictation-button'].map(selector=>page.locator(selector+' svg'))]) {
      assert.deepEqual(await icon.evaluate(svg=>{
        const {width,height}=getComputedStyle(svg);
        return [width,height];
      }),['18px','18px']);
    }
    if(shots){
      const original=await answer.inputValue();
      await answer.fill('Проверяю значки поля ввода');
      await field.screenshot({path:path.join(shots,'composer-18px.png')});
      await answer.fill(original);
    }
    const idleIcon = await micPath.innerHTML();
    const idleColor = await mic.evaluate(node=>getComputedStyle(node).color);
    await answer.evaluate(input => input.setSelectionRange(3,3));
    await mic.click();
    const first = await last();
    assert.equal(first.action,'start');
    assert.equal(first.language,'ru');
    assert.equal(first.silence,15);
    await emit(first.id,'recording');
    assert.equal(await micPath.innerHTML(),idleIcon);
    assert.equal(await mic.getAttribute('aria-pressed'),'true');
    assert.notEqual(await mic.evaluate(node=>getComputedStyle(node).color),idleColor);
    const recordingStyle = () => mic.evaluate(async node => {
      await new Promise(resolve => requestAnimationFrame(resolve));
      await Promise.all(node.getAnimations().map(animation => animation.finished));
      const style = getComputedStyle(node);
      return {background:style.backgroundColor,color:style.color};
    });
    const originalScheme = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    for (const colorScheme of ['light','dark']) {
      await page.emulateMedia({colorScheme});
      await page.mouse.move(1,1);
      const resting = await recordingStyle();
      await mic.hover();
      const hovered = await recordingStyle();
      assert.notEqual(hovered.background,resting.background);
      assert.equal(hovered.color,resting.color);
      await page.mouse.move(1,1);
      assert.deepEqual(await recordingStyle(),resting);
    }
    await page.emulateMedia({colorScheme:originalScheme});
    assert.deepEqual(await field.boundingBox(),fieldAtRest);
    const meter = field.locator('.am-dictation-meter');
    const latestLevel = () => meter.locator('span').last().evaluate(bar=>bar.style.getPropertyValue('--am-dictation-level'));
    await field.getByRole('status').getByText('Идёт диктовка').waitFor();
    assert.equal(await page.locator('#compose .am-dictation-status').isVisible(),false);
    await emit(first.id,'level','80');
    assert.equal(await latestLevel(),'0.8');
    await emit(first.id,'level','0');
    assert.equal(await latestLevel(),'0');
    await mic.click();
    assert.equal((await last()).action,'stop');
    assert.equal(await mic.getAttribute('aria-pressed'),'false');
    assert.equal(await micPath.innerHTML(),idleIcon);
    assert.deepEqual(await field.boundingBox(),fieldAtRest);
    await field.getByRole('status').getByText('Распознаём речь…').waitFor();
    assert.equal(await meter.isVisible(),false);
    assert.equal(await answer.inputValue(),'До после');
    await emit(first.id,'text','середина');
    assert.equal(await mic.evaluate(node=>getComputedStyle(node).color),idleColor);
    assert.equal(await answer.inputValue(),'До середина после');
    await answer.evaluate(input => input.setSelectionRange(input.value.length,input.value.length));
    await answer.press('!');
    assert.equal(await answer.inputValue(),'До середина после!');

    for (const [event,message] of [
      ['microphone-denied','Разрешите Kotel доступ к микрофону'],
      ['microphone-unavailable','Микрофон недоступен'],
      ['model-not-ready','Выберите загруженную модель в разделе «Диктовка»'],
    ]) {
      await mic.click();
      await emit((await last()).id,event);
      await page.locator('#compose').getByRole('status').getByText(message).waitFor();
      assert.deepEqual(await field.boundingBox(),fieldAtRest);
      assert.equal(await answer.inputValue(),'До середина после!');
    }

    await mic.click();
    await emit((await last()).id,'failed');
    const transcriptionFailure=page.locator('#compose .am-dictation-status');
    await transcriptionFailure.getByText('Не удалось распознать речь',{exact:true}).waitFor();
    await transcriptionFailure.waitFor({state:'hidden',timeout:10000});
    assert.equal(await answer.inputValue(),'До середина после!');

    await mic.click();
    const cancelled = await last();
    await emit(cancelled.id,'recording');
    assert.equal(await latestLevel(),'');
    await field.getByRole('button',{name:'Отменить диктовку'}).click();
    assert.deepEqual(await last(),{...cancelled,action:'cancel'});
    await emit(cancelled.id,'level','100');
    assert.equal(await meter.isVisible(),false);
    await emit(cancelled.id,'text','Не вставлять');
    assert.equal(await answer.inputValue(),'До середина после!');

    await mic.click();
    const interrupted = await last();
    await emit(interrupted.id,'recording');
    await models({...ready,enabled:false,ready:false});
    assert.equal(await mic.isDisabled(),true);
    assert.deepEqual(await last(),{...interrupted,action:'cancel'});
    await emit(interrupted.id,'text','Не вставлять');
    assert.equal(await answer.inputValue(),'До середина после!');
    await models(ready);

    await mic.click();
    const oldChat = await last();
    await page.locator('#task-new').click();
    assert.deepEqual(await last(),{...oldChat,action:'cancel'});
    const draft = page.locator('#task-draft-text');
    await emit(oldChat.id,'text','Чужой черновик');
    assert.equal(await draft.inputValue(),'');
    const draftMic = page.locator('#task-draft .am-dictation-button');
    const draftField = page.locator('#task-draft .am-compose-field');
    const draftAtRest = await draftField.boundingBox();
    await draftMic.click();
    const draftRecording = await last();
    await emit(draftRecording.id,'recording');
    assert.deepEqual(await draftField.boundingBox(),draftAtRest);
    await draftField.getByRole('status').getByText('Идёт диктовка').waitFor();
    assert.equal(await page.locator('#task-draft .am-dictation-status').isVisible(),false);
    await draftMic.click();
    assert.deepEqual(await last(),{...draftRecording,action:'stop'});
    await emit(draftRecording.id,'text','Новая задача');
    assert.equal(await draft.inputValue(),'Новая задача');
    assert.deepEqual(writes.filter(url=>url.startsWith('/api/task-')),[]);
    await page.evaluate(() => sessionStorage.setItem('fixture-no-dictation','true'));
    await page.reload();
    await page.getByText('Сообщение из game').waitFor();
    assert.equal(await page.locator('.am-dictation-button').count(),0);
    assert.equal(await page.locator('[data-tab=voice]').count(),0);
    console.log(JSON.stringify({engine,result:'passed'}));
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error);process.exitCode=1;});

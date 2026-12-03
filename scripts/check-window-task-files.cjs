// File actions with synthetic reply and file content. Does not start a client.
const {strict: assert} = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assets = path.resolve(__dirname, '../internal/localui/assets');
const windowHTML = fs.readFileSync(path.join(assets,'index.html'),'utf8');
const folderTemplate = windowHTML.match(/<template id="closed-folder-icon">[\s\S]*?<\/template>/)[0];
const engine = process.env.BROWSER_ENGINE || 'chromium';
const script = 'public class Fixture {\n  /* start\n  comment */\n  string Label = "<tag>";\n  int Count = 42;\n}\n';
const html = `<!doctype html><style>button { color: rgb(10, 20, 30) }</style>
  <button onclick="this.textContent='Clicked'">Try preview</button>
  <button onclick="location.href='https://preview-fixture.invalid/'">External navigation</button>
  <button onclick="location.href='http://localhost/api/preview-fixture'">Local navigation</button>
  <img src="https://preview-fixture.invalid/image.png">
  <script>
    window.addEventListener('DOMContentLoaded', () => {
      try { parent.document.body.innerHTML = 'Unexpected access'; } catch (error) {
        document.body.dataset.isolated = String(error.name === 'SecurityError');
      }
      fetch('http://localhost/api/preview-fixture').catch(() => {});
    });
  </script>`;

(async () => {
  const browser = await playwright[engine].launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1140,height:760}, colorScheme:'dark'});
    page.setDefaultTimeout(6000);
    const blockedRequests = [];
    await page.context().route(/preview-fixture/, route => {
      blockedRequests.push(route.request().url());
      return route.abort();
    });
    await page.context().route('http://localhost/**', async route => {
      const file = new URL(route.request().url()).pathname;
      if (file === '/api/preview-fixture') return route.fallback();
      if (file === '/html-preview') return route.fulfill({path:path.join(assets, 'html-preview.html'), contentType:'text/html; charset=utf-8',
        headers:{'X-Frame-Options':'SAMEORIGIN', 'Content-Security-Policy':"frame-ancestors 'self'"}});
      if (file === '/') return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8">
        <link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/file-viewer.css">
        <div id="am-concept" class="am-task-sidebar-preview" data-chat-font="inter"><div id="task-layout" class="am-chat-layout am-queue-collapsed"><header class="am-task-toolbar"><h3 class="am-chat-head">Отчёт о проверке</h3><span></span></header><div class="am-chat"><div class="am-chat-body"><div id="report" class="am-thread"></div></div></div></div></div>
        ${folderTemplate}<script src="/i18n.js"></script><script src="/file-viewer.js"></script>`});
      return route.fulfill({path:path.join(assets,file.slice(1))});
    });
    await page.goto('http://localhost/');
    await page.evaluate(({script, html}) => {
      window.fileRequests = [];
      const source = {
        request: async (ref, action) => {
          window.fileRequests.push([ref.path, action]);
          if (action === 'download') return {name:'PLAN.md',data:'IyBQbGFuCg=='};
          if (ref.path === 'Docs/PLAN.md') return {
            path:'/fixture/Docs/PLAN.md', name:'PLAN.md', format:'markdown', can_edit:true, can_reveal:true, can_save:true,
            text:'# Plan\n\n**A marked line** and [More](Sub/More.txt:2)\n\n<script>window.fileInjected=true</script>\n\n| Project | Status |\n| --- | --- |\n| Alpha | Ready |',
          };
          if (ref.path === 'Docs/Sub/More.txt') return {
            path:'/fixture/Docs/Sub/More.txt', name:'More.txt', format:'text', text:'first\nsecond',
          };
          if (ref.path === 'Src/Fixture.cs') return {
            name:'Fixture.cs', format:'text', text:script,
          };
          if (ref.path === 'Docs/Interactive.HTML') return {
            name:'Interactive.HTML', format:'html', text:html,
          };
          throw Error('Unavailable in this fixture');
        },
      };
      const report = document.querySelector('#report');
      report.append(
        window.taskFiles.paragraph(document.createElement('p'), 'See [Roadmap]\n(Docs/PLAN.md#L3).\nFiles: Docs/PLAN.md,\nDocs/Sub/More.txt', source, true),
        window.taskFiles.paragraph(document.createElement('p'), '[Remote](Docs/PLAN.md)', {...source,remote:'Remote fixture',
          request:async (ref, action) => ({...await source.request(ref, action),local_copy:true})}, true),
        window.taskFiles.paragraph(document.createElement('p'), '[Missing](Missing.md)', {...source,remote:'Remote fixture',
          request:async () => { throw Object.assign(Error('Missing'),{fileMissing:true}); }}, true),
        window.taskFiles.paragraph(document.createElement('p'), '[Script](Src/Fixture.cs#L3)', source, true),
        window.taskFiles.paragraph(document.createElement('p'), '[Interactive](Docs/Interactive.HTML)', source, true),
      );
      window.fixturePreviewLink = () => window.taskFiles.paragraph(
        document.createElement('p'), '[Interactive](Docs/Interactive.HTML)', source, true);
    }, {script, html});
    assert.equal(await page.getByRole('button',{name:'Docs/PLAN.md'}).count(),1);
    assert.equal(await page.getByRole('button',{name:'Docs/Sub/More.txt'}).count(),1);
    const roadmap=page.getByRole('button',{name:'Roadmap'});
    await roadmap.hover();
    assert.deepEqual(await roadmap.evaluate(node=>{
      const style=getComputedStyle(node);
      return [style.backgroundColor,style.boxShadow,style.outlineStyle,style.textDecorationStyle];
    }),['rgba(0, 0, 0, 0)','none','none','solid']);
    await roadmap.click();
    const viewer = page.locator('.am-file-viewer');
    const first = page.getByRole('tab',{name:'PLAN.md'});
    await first.waitFor();
    assert.equal(await page.getByRole('dialog').count(),0);
    assert.equal(await page.locator('#report').isVisible(),true);
    const chat = await page.locator('.am-chat').boundingBox();
    const reader = await viewer.boundingBox();
    assert(Math.abs(chat.x + chat.width - reader.x) < 1);
    assert(Math.abs(reader.width / (chat.width + reader.width) - 1 / 3) < .01);
    const fileActions = page.getByRole('button',{name:'Действия с файлом',exact:true});
    const menu = page.getByRole('menu');
    const action = async label => {
      await fileActions.click();
      await menu.getByRole('menuitem',{name:label,exact:true}).click();
    };
    await viewer.getByRole('heading',{name:'Plan',exact:true}).waitFor();
    assert.equal(await viewer.locator('.am-file-target strong').textContent(),'A marked line');
    assert.equal(await viewer.locator('script').count(),0);
    assert.equal(await page.evaluate(() => window.fileInjected),undefined);
    assert.deepEqual(await viewer.getByRole('row').last().getByRole('cell').allTextContents(),['Alpha','Ready']);
    assert.equal(await menu.isVisible(),false);
    await action('Показать исходный текст');
    assert.match(await viewer.locator('pre:visible').textContent(),/^# Plan/);
    await action('Показать Markdown');
    await viewer.getByRole('heading',{name:'Plan',exact:true}).waitFor();
    await fileActions.click();
    await menu.getByRole('menuitem',{name:'Открыть в текстовом редакторе'}).waitFor();
    const reveal=menu.getByRole('menuitem',{name:'Показать в папке'});
    await reveal.waitFor();
    assert(await reveal.locator('svg').evaluate(svg=>svg.isEqualNode(document.getElementById('closed-folder-icon').content.firstElementChild)));
    await fileActions.click();
    const downloadPromise = page.waitForEvent('download');
    await action('Сохранить как…');
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(),'PLAN.md');
    await page.evaluate(() => {
      window.webkit = {messageHandlers:{reportFileSave:{postMessage: payload => {
        window.nativeFileSave = payload;
        window.taskFiles.saved(payload.id, 'saved');
      }}}};
    });
    await action('Сохранить как…');
    await viewer.getByRole('status').getByText('Файл сохранён').waitFor();
    assert.equal(await page.evaluate(() => window.nativeFileSave.name),'PLAN.md');
    assert.equal(await page.evaluate(() => window.nativeFileSave.data),'IyBQbGFuCg==');
    await viewer.getByRole('button',{name:'More'}).click();
    await viewer.locator('pre:visible .am-file-target').waitFor();
    assert.equal(await viewer.locator('pre:visible .am-file-target').textContent(),'second');
    const second = page.getByRole('tab',{name:'More.txt'});
    assert.equal(await second.getAttribute('aria-selected'),'true');
    await first.click();
    await viewer.getByRole('heading',{name:'Plan',exact:true}).waitFor();
    await second.click();
    await viewer.locator('pre:visible .am-file-target').waitFor();
    if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'file-tabs.png')});
    const popupPromise = page.waitForEvent('popup');
    await action('Открыть в отдельном окне');
    const popup = await popupPromise;
    assert.equal(await popup.locator('mark').textContent(),'second');
    await popup.setViewportSize({width:600,height:500});
    assert.equal(await popup.locator('mark').isVisible(),true);
    await popup.close();
    const htmlLink = page.getByRole('button',{name:'Interactive',exact:true});
    const chatPreview = page.locator('#report .am-html-preview');
    assert.equal(await chatPreview.locator('iframe').count(),0);
    await htmlLink.click();
    const chatFrame = chatPreview.frameLocator('iframe').frameLocator('iframe');
    await chatFrame.getByRole('button',{name:'Try preview'}).click();
    await chatFrame.getByRole('button',{name:'Clicked'}).waitFor();
    assert.equal(await page.evaluate(() => window.taskFiles.sameHTMLPreviewContent(
      document.querySelector('#report .am-html-preview').parentElement, window.fixturePreviewLink())), true);
    const htmlPopupPromise = page.waitForEvent('popup');
    await chatPreview.getByRole('button',{name:'Открыть в отдельном окне'}).click();
    const htmlPopup = await htmlPopupPromise;
    htmlPopup.setDefaultTimeout(6000);
    const htmlFrame = htmlPopup.frameLocator('iframe').frameLocator('iframe');
    const tryButton = htmlFrame.getByRole('button',{name:'Try preview'});
    await tryButton.waitFor();
    assert.equal(await tryButton.evaluate(node => getComputedStyle(node).color), 'rgb(10, 20, 30)');
    assert.equal(await htmlFrame.locator('body').getAttribute('data-isolated'), 'true');
    assert.equal(await htmlPopup.evaluate(() => window.opener), null);
    await tryButton.click();
    await htmlFrame.getByRole('button',{name:'Clicked'}).waitFor();
    await htmlFrame.getByRole('button',{name:'External navigation'}).click();
    assert.deepEqual(blockedRequests, []);
    await htmlPopup.close();
    await page.evaluate(() => { window.open = () => null; });
    const openHTMLMenu = () => htmlLink.dispatchEvent('contextmenu', {clientX:400, clientY:200, bubbles:true, cancelable:true});
    await openHTMLMenu();
    await menu.getByRole('menuitem',{name:'Открыть в отдельном окне',exact:true}).click();
    const inlineHtml = viewer.frameLocator('iframe').frameLocator('iframe');
    await inlineHtml.getByRole('button',{name:'Try preview'}).waitFor();
    await page.setViewportSize({width:650,height:640});
    await fileActions.click();
    const htmlActions = page.locator('#am-file-actions');
    await htmlActions.waitFor();
    const captions = await htmlActions.locator('.am-select-value').evaluateAll(labels => labels.map(label => ({
      fits:label.scrollWidth <= label.clientWidth,
      singleLine:getComputedStyle(label).whiteSpace === 'nowrap',
      x:label.getBoundingClientRect().x,
    })));
    assert.equal(captions.length, 4);
    assert(captions.every(caption => caption.fits && caption.singleLine && caption.x === captions[0].x));
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:1140,height:760});
    await inlineHtml.getByRole('button',{name:'Local navigation'}).click();
    assert.deepEqual(blockedRequests, []);
    await action('Показать исходный текст');
    assert.equal(await viewer.locator('pre:visible').textContent(), html);
    await action('Показать HTML');
    await inlineHtml.getByRole('button',{name:'Try preview'}).waitFor();
    await page.getByTitle('Закрыть Interactive.HTML',{exact:true}).click();
    await chatPreview.getByRole('button',{name:'Открыть в панели файлов'}).click();
    await inlineHtml.getByRole('button',{name:'Try preview'}).waitFor();
    await page.getByTitle('Закрыть Interactive.HTML',{exact:true}).click();
    await page.evaluate(() => {
      window.webkit.messageHandlers.reportFileWindow = {postMessage: payload => { window.separatePreview = payload; }};
    });
    await action('Открыть в отдельном окне');
    assert.deepEqual(await page.evaluate(() => window.separatePreview),{name:'More.txt',text:'first\nsecond',line:2});
    await chatPreview.getByRole('button',{name:'Открыть в отдельном окне'}).click();
    assert.deepEqual(await page.evaluate(() => window.separatePreview),{name:'Interactive.HTML',text:html,line:0,format:'html'});
    await page.getByTitle('Закрыть More.txt',{exact:true}).click();
    await page.getByTitle('Закрыть PLAN.md',{exact:true}).click();
    assert.equal(await viewer.isVisible(),false);
    assert.equal(await page.locator('#report').isVisible(),true);
    await page.getByRole('button',{name:'Script',exact:true}).click();
    const sourceCode = viewer.locator('pre:visible');
    await sourceCode.locator('.am-file-target .am-syntax-comment').waitFor();
    assert.equal(await sourceCode.textContent(),script);
    assert.equal(await sourceCode.locator('.am-file-target').textContent(),'  comment */');
    assert.deepEqual(await sourceCode.locator('.am-syntax-name').allTextContents(),['public','class','string','int']);
    assert.equal(await sourceCode.locator('.am-syntax-literal').textContent(),'"<tag>"');
    assert.equal(await sourceCode.locator('.am-syntax-number').textContent(),'42');
    for(const colorScheme of ['dark','light']){
      await page.emulateMedia({colorScheme});
      const colors = await sourceCode.evaluate(node => [
        getComputedStyle(node).color,
        ...['name','literal','number','comment'].map(style => getComputedStyle(node.querySelector('.am-syntax-' + style)).color),
      ]);
      assert.equal(new Set(colors).size,colors.length);
    }
    await page.emulateMedia({colorScheme:'dark'});
    await page.getByTitle('Закрыть Fixture.cs',{exact:true}).click();
    await page.getByRole('button',{name:'Remote',exact:true}).click();
    await viewer.getByRole('status').getByText('Локальная копия проекта').waitFor();
    await viewer.getByRole('heading',{name:'Plan',exact:true}).waitFor();
    await fileActions.click();
    await menu.getByRole('menuitem',{name:'Открыть в текстовом редакторе'}).waitFor();
    await fileActions.click();
    await page.getByRole('button',{name:'Missing',exact:true}).click();
    await viewer.getByText('Файла нет в локальной папке проекта. Он может быть на компьютере «Remote fixture».').waitFor();
    await fileActions.click();
    await menu.getByRole('menuitem',{name:'Копировать путь'}).waitFor();
    assert.equal(await menu.getByRole('menuitem').count(),1);
    assert.equal(await page.locator('#report').isVisible(),true);
    assert.deepEqual(await page.evaluate(() => window.fileRequests),[
      ['Docs/PLAN.md','preview'],['Docs/PLAN.md','download'],['Docs/PLAN.md','download'],['Docs/Sub/More.txt','preview'],
      ['Docs/Interactive.HTML','preview'],['Docs/Interactive.HTML','preview'],['Docs/Interactive.HTML','preview'],
      ['Src/Fixture.cs','preview'],['Docs/PLAN.md','preview'],
    ]);
    console.log('Task file viewer passed ('+engine+')');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});

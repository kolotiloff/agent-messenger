// Playback uses real Web Audio and a native Kotel synthesizer.
const assert = require('node:assert/strict');
const {projects, reply} = require('./check-window-project-split.cjs');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const line = 'Это проверка русской озвучки. Пауза сохраняет место остановки. После продолжения сообщение звучит до конца.';

(async () => {
  const browser = await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
  try {
    const page = await browser.newPage({viewport:{width:1250,height:850},locale:'ru-RU'});
    const address = process.argv[2];
    const origin = new URL(address).origin;
    let synthesis = 0;
    const messageAt = new Date().toISOString();
    await page.addInitScript(() => {
      const NativeAudioContext = window.AudioContext;
      window.AudioContext = class extends NativeAudioContext {
        constructor() {
          super();
          window.speechContext = this;
        }
        createBufferSource() {
          const source = super.createBufferSource();
          window.speechSource = source;
          window.speechSourceCreated = this.currentTime;
          return source;
        }
      };
    });
    await page.route(origin+'/api/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/speech/audio') {
        synthesis++;
        return route.continue();
      }
      if (url.pathname === '/api/speech') return route.continue();
      const data = reply(url, url.searchParams.get('project') || 'game', projects);
      if (url.pathname === '/api/task') Object.assign(data.items[1], {text:line, at:messageAt});
      return route.fulfill({json:data});
    });
    await page.goto(address);
    await page.locator('.am-sidebar-task').filter({hasText:'Экран настроек'}).click();
    const message = page.locator('.am-message-group').filter({hasText:line});
    const button = message.locator('[data-read-message]');
    await message.hover();
    await button.click();
    const denis = page.locator('#speech-models .am-setting-row').filter({hasText:'Denis'});
    await denis.locator('[data-action=download]').click();
    await denis.locator('[data-action=cancel]').waitFor();
    await denis.locator('[data-action=remove]').waitFor({timeout:240000});
    assert.match(await page.locator('#speech-voice').inputValue(), /denis/);
    await page.locator('#settings-close').click();

    await message.hover();
    await button.click();
    await page.waitForFunction(() => window.speechSource?.buffer && window.speechContext.currentTime > window.speechSourceCreated + 0.2,
      null, {timeout:120000});
    const duration = await page.evaluate(() => {
      const {buffer} = window.speechSource;
      return buffer.getChannelData(0).some(sample => Math.abs(sample) > 0.025) ? buffer.duration : 0;
    });
    assert.ok(duration > 2, 'expected a non-silent Russian waveform');
    assert.equal(await button.getAttribute('data-playback'), 'pause');

    await message.hover();
    await button.click();
    await page.waitForFunction(() => window.speechContext.state === 'suspended');
    const atPause = await page.evaluate(() => window.speechContext.currentTime);
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.equal(await page.evaluate(() => window.speechContext.currentTime), atPause);
    assert.equal(await button.getAttribute('data-playback'), 'resume');

    const source = await page.evaluateHandle(() => window.speechSource);
    await message.hover();
    await button.click();
    await page.waitForFunction(position => window.speechContext.currentTime > position + 0.1, atPause);
    assert.equal(await page.evaluate(previous => previous === window.speechSource, source), true);
    assert.equal(synthesis, 1, 'resume must not synthesize again');
    await message.locator('[data-playback=play]').waitFor({state:'attached',timeout:30000});
    await page.locator('#settings-open').click();
    await page.locator('#settings-menu-open').click();
    await page.locator('[data-tab=speech]').click();
    await denis.locator('[data-action=remove]').click();
    await denis.locator('[data-action=download]').waitFor();
    assert.equal(await page.locator('#speech-sample').isDisabled(), true);
    console.log('Downloaded Denis, generated Russian audio, and paused and resumed the same waveform on '+process.platform);
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

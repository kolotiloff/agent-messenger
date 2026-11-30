// Delayed speech responses with the actual settings and desktop player.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {projects, reply} = require('./check-window-project-split.cjs');
const assets = path.resolve(__dirname, '../internal/localui/assets');
const endpoint = 'http://127.0.0.1';
const denis = 'vits-piper-ru_RU-denis-medium-int8';
const lj = 'vits-piper-en_US-ljspeech-medium-int8';
const voices = [
  {id: denis, name: 'Denis', language: 'ru', installed: true},
  {id: lj, name: 'LJ Speech', language: 'en', installed: true},
];

async function setup(browser, native, routeSpeech) {
  const page = await browser.newPage({locale:'ru-RU'});
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => console.error(error));
  if (native) {
    await page.addInitScript(() => {
      window.audioActions = [];
      window.webkit = {messageHandlers:{conversationAudio:{postMessage:action => window.audioActions.push(action)}}};
    });
  } else {
    await page.addInitScript(() => {
      window.played = [];
      window.AudioContext = class {
        async resume() {}
        async close() {}
        async decodeAudioData(buffer) { return new Uint8Array(buffer)[0]; }
        createBufferSource() {
          return {connect(){}, disconnect(){}, stop(){}, start(){ window.played.push(this.buffer); }};
        }
      };
    });
  }
  await page.route(endpoint+'/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/speech')) return routeSpeech(route, url);
    if (url.pathname.startsWith('/api/')) {
      return route.fulfill({json:reply(url, url.searchParams.get('project') || 'game', projects)});
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!['index.html', 'app.js', 'app.css', 'i18n.js', 'file-viewer.js', 'file-viewer.css', 'conversation-speech.js'].includes(name)) {
      return route.fulfill({status:404});
    }
    let body = await fs.readFile(path.join(assets, name), 'utf8');
    if (name === 'index.html') {
      body = body.replace('id="am-concept"', 'id="am-concept" class="am-task-sidebar-preview"');
      if (!native) body = body.replace('<script src="/app.js"', '<script src="/conversation-speech.js" defer></script><script src="/app.js"');
    }
    await route.fulfill({body, contentType:name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html'});
  });
  await page.goto(endpoint+'/#speech-fixture');
  await page.locator('#settings-open').click();
  await page.locator('#settings-menu-open').click();
  await page.locator('[data-tab=speech]').click();
  return page;
}

async function desktop(browser) {
  let selected = denis, networkDown = false, holdAudio, downloading = true;
  const transferID = 'vits-piper-ru_RU-dmitri-medium-int8';
  const selections = [], samples = [];
  let releaseFirst;
  const first = new Promise(resolve => { releaseFirst = resolve; });
  const page = await setup(browser, false, async (route, url) => {
    const body = route.request().postDataJSON();
    if (url.pathname === '/api/speech/audio') {
      samples.push(body);
      const chosen = body.voice || selected;
      if (holdAudio) await holdAudio;
      return route.fulfill({body:Buffer.from([chosen === lj ? 2 : 1])}).catch(() => {});
    }
    if (body?.action === 'select') {
      selections.push(body.id);
      if (selections.length === 1) await first;
      selected = body.id;
    }
    if (body?.action === 'cancel' && body.id === transferID) downloading = false;
    if (networkDown) return route.abort('internetdisconnected');
    return route.fulfill({json:{selected, voices:[
      ...voices, {id:transferID, name:'Dmitri', language:'ru', size:200, transferred:100, downloading},
    ]}});
  });
  try {
    await page.locator('#speech-voice option[value="'+lj+'"]').waitFor({state:'attached'});
    const sample = page.locator('#speech-sample');
    // The first selection remains unacknowledged while the example starts.
    await page.evaluate(lj => {
      const voice = document.getElementById('speech-voice');
      voice.value = lj;
      voice.dispatchEvent(new Event('change'));
      document.getElementById('speech-sample').click();
    }, lj);
    await page.waitForFunction(() => window.played.length === 1);
    assert.equal(selected, denis);
    assert.deepEqual(await page.evaluate(() => window.played), [2], 'play the requested voice before selection is saved');
    assert.equal(samples[0].voice, lj);
    assert.match(samples[0].text, /^This is/);
    const transfer = page.locator('#speech-models .am-setting-row').filter({hasText:'Dmitri'});
    await transfer.locator('[data-action=cancel]').click();
    await transfer.locator('[data-action=download]').waitFor();
    assert.equal(downloading, false, 'cancel can reach the installer while a voice selection is waiting');
    assert.equal(await page.locator('#speech-voice').inputValue(), lj);

    await page.evaluate(([denis, lj]) => {
      const voice = document.getElementById('speech-voice');
      for (const id of [denis, lj]) {
        voice.value = id;
        voice.dispatchEvent(new Event('change'));
      }
    }, [denis, lj]);
    assert.deepEqual(selections, [lj], 'keep in-flight selections in order');
    const saved = page.waitForResponse(response => selections.length === 3 && response.url().endsWith('/api/speech'));
    releaseFirst();
    await saved;
    assert.deepEqual(selections, [lj, denis, lj]);
    assert.equal(await page.locator('#speech-voice').inputValue(), lj);

    // A disconnected selection reconciles to the saved voice. Closing the
    // page while its next example is loading cannot start playback.
    networkDown = true;
    await page.locator('#speech-voice').selectOption(denis, {force:true});
    await page.locator('#speech-download-status').waitFor();
    assert.equal(await page.locator('#speech-voice').inputValue(), lj);
    networkDown = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.locator('#speech-download-status').waitFor({state:'hidden'});
    assert.equal(await page.locator('#speech-voice').inputValue(), denis);
    assert.deepEqual(selections, [lj, denis, lj, denis], 'reconnect reads the result without repeating the selection');
    let releaseAudio;
    holdAudio = new Promise(resolve => { releaseAudio = resolve; });
    const loading = page.waitForRequest(request => request.url().endsWith('/api/speech/audio'));
    await sample.click();
    const sampleRequest = await loading;
    assert.equal(sampleRequest.postDataJSON().voice, denis);
    const aborted = page.waitForEvent('requestfailed', request => request === sampleRequest);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await aborted;
    releaseAudio();
    assert.deepEqual(await page.evaluate(() => window.played), [2]);
  } finally {
    releaseFirst();
    await page.close();
  }
}

async function stalledPlayer(browser) {
  const page = await browser.newPage();
  try {
    await page.addScriptTag({path:path.join(assets, 'conversation-speech.js')});
    const result = await page.evaluate(async ({voices, denis}) => {
      let reads = 0, calls = 0, errors = 0, state, release, expire;
      window.fetch = async path => {
        if (path.endsWith('/audio')) ++calls;
        ++reads;
        return new Promise(resolve => {
          release = () => resolve({ok:true, json:async () => ({voices, selected:denis})});
        });
      };
      window.AudioContext = class {
        resume() { return new Promise(() => {}); }
      };
      const nativeTimeout = window.setTimeout;
      window.setTimeout = (fn, delay) => {
        if (delay === 8000) expire = fn;
        return nativeTimeout(fn, delay);
      };
      const player = window.createDesktopSpeech('fixture', value => { state = value; }, () => {}, () => { ++errors; });
      player.postMessage({action:'state'});
      player.postMessage({action:'state'});
      window.dispatchEvent(new Event('online'));
      release();
      await new Promise(resolve => nativeTimeout(resolve, 0));
      player.postMessage({action:'speak', id:'example', text:'example', voice:denis});
      if (state.playing !== 'example') throw Error('Playback did not start loading');
      expire();
      await new Promise(resolve => nativeTimeout(resolve, 0));
      return {reads, calls, errors, playing:state.playing, playbackError:state.playback_error};
    }, {voices, denis});
    assert.deepEqual(result, {reads:1, calls:0, errors:1, playing:'', playbackError:true});
  } finally {
    await page.close();
  }
}

async function native(browser) {
  const page = await setup(browser, true, route => route.fulfill({status:404}));
  try {
    const mutations = await page.evaluate(({voices, denis}) => {
      const snapshot = {voices, selected:denis, playback_error:true, download_error:true};
      window.kotelConversationAudio(snapshot);
      const observer = new MutationObserver(() => {});
      for (const id of ['speech-sample', 'speech-playback-status', 'speech-download-status']) {
        observer.observe(document.getElementById(id), {childList:true, subtree:true});
      }
      window.kotelConversationAudio(snapshot);
      const count = observer.takeRecords().length;
      observer.disconnect();
      return count;
    }, {voices, denis});
    assert.equal(mutations, 0, 'an unchanged speech snapshot preserves caption text nodes');
    const actions = await page.evaluate(({voices, denis, lj}) => {
      const voice = document.getElementById('speech-voice');
      const choose = id => {
        voice.value = id;
        voice.dispatchEvent(new Event('change'));
      };
      window.kotelConversationAudio({voices, selected:denis, playing:'previous'});
      choose(lj);
      const first = window.audioActions.at(-1);
      choose(denis);
      window.kotelConversationAudio({voices, selected:lj, selection_request:first.request, playing:'previous'});
      document.getElementById('speech-sample').click();
      return window.audioActions;
    }, {voices, denis, lj});
    assert.equal(actions.at(-1).action, 'speak');
    assert.equal(actions.at(-1).voice, denis, 'an older native acknowledgement must not replace the new selection');
    assert.match(actions.at(-1).text, /Так звучит/);
  } finally {
    await page.close();
  }
}

(async () => {
  const engine = process.env.BROWSER_ENGINE || 'chromium';
  const browser = await playwright[engine].launch();
  try {
    await desktop(browser);
    await stalledPlayer(browser);
    await native(browser);
    console.log(engine+' speech races passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);

(async () => {
  const windows = process.platform === 'win32';
  const platform = windows ? 'windows' : 'linux';
  const browser = await chromium.launch({channel: windows ? 'msedge' : 'chrome'});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 820}, colorScheme: 'light'});
    await page.addInitScript(platform => {
      window.amDesktop = platform;
      window.amFrameless = true;
      window.amWindow = () => {};
      window.amTitleBar = () => {};
    }, platform);
    await page.goto('http://127.0.0.1:8173/');
    await page.locator('#boot-cover').waitFor({state: 'hidden'});
    const bar = await page.locator('.am-window-controls').boundingBox();
    assert.equal(bar.y, 0);
    assert.equal(bar.height, 44);
    await page.screenshot({path: platform + '-browser.png'});
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

// Exercise the embedded window against two isolated loopback supervisors.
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
  async function network(label){
    const home=path.join(run,label), root=path.join(home,'data'), checkout=path.join(home,'game');
    await fs.mkdir(checkout,{recursive:true});
    await fs.writeFile(path.join(checkout,'REVISION'),'fixture-r17');
    const env={...process.env,HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:home,XDG_DATA_HOME:home,PATH:'/usr/bin:/bin',
      MESSENGER_TASK_FIXTURE:'team-report',MESSENGER_TASK_LOG:path.join(home,'launches'),MESSENGER_TASK_DIR:home};
    const args=['--root',root];
    const cli=(...tail)=>execute(program,[...args,...tail],{env});
    function start(...tail){
      const child=spawn(program,[...args,...tail],{env,stdio:['ignore','pipe','ignore']});
      children.push(child);return child;
    }
    await cli('project-add','--name','Game','--folder',checkout);
    await cli('agent-set','--provider','claude','--cli',worker,'--profile','messenger-only');
    const supervisor=start('serve','--allow-tasks');
    let up=false;
    for(let i=0;i<100&&!up;i++){
      assert.equal(supervisor.exitCode,null,'isolated supervisor exited');
      try{await cli('server','status');up=true;}catch{await sleep(100);}
    }
    assert(up,'supervisor unavailable');
    const port=await freePort();
    await cli('server','enable','--port',String(port));
    await cli('server','rename','--name',label);
    const ui=start('ui');
    const [url]=await once(ui.stdout,'data');
    const page=await browser.newPage({viewport:{width:1040,height:960},colorScheme:'dark'});
    page.setDefaultTimeout(15000);
    page.on('pageerror',error=>console.error(error.message));
    await page.goto(String(url).trim());
    await page.locator('#settings-open').click();
    await page.locator('#settings-menu-open').click();
    await page.getByRole('button',{name:'Сеть',exact:true}).click();
    await page.locator('#team-tab-shared').click();
    return {page,port,home};
  }
  try{
    const a=await network('Source'), b=await network('Destination');
    await a.page.locator('#team-tab-create').click();
    await a.page.locator('#team-create-form [name=team]').fill('Fixture team');
    await a.page.locator('#team-create-form [name=gateway]').fill('https://127.0.0.1:'+a.port);
    await a.page.locator('#team-create-form button').click();
    await a.page.locator('#team-joined').waitFor();
    await a.page.locator('#team-tab-create').click();
    const invitation=await a.page.locator('#team-share').textContent();
    await b.page.locator('[name=invitation]').fill(invitation);
    await b.page.locator('#team-join-form button').click();
    await b.page.locator('#team-joined').waitFor();
    await b.page.locator('#team-roster').getByText('Source',{exact:true}).first().waitFor();
    await b.page.locator('#team-policy').selectOption('ask');
    await b.page.locator('#team-project').selectOption('Game');
    await Promise.all([b.page.waitForResponse(r=>r.url().endsWith('/api/server-action') && r.request().method()==='POST'),b.page.locator('#team-grant-save').click()]);
    await b.page.locator('#settings-close').click();
    await a.page.locator('#settings-close').click();
    const heading=a.page.locator('#machines .am-team-sidebar-label').filter({hasText:/^Destination$/});
    await heading.waitFor();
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
    assert.deepEqual(rows.slice(-3),['Команда','Destination','Destination']);
    const inset=await menu.evaluate(el=>{
      const pos=selector=>el.querySelector(selector).getBoundingClientRect().left;
      return pos('.am-team-target .am-select-option-label')-pos('.am-select-option .am-select-option-label');
    });
    assert.equal(inset,24);
    await menu.getByRole('option',{name:'Destination / Destination'}).click();
    await a.page.locator('#task-draft-text').fill('You are the coordinator. Check this revision.');
    await a.page.locator('#task-draft-send').click();
    await b.page.locator('#team-request[open]').waitFor({timeout:40000});
    await b.page.locator('#team-request button[value=allow]').click();
    await a.page.getByText('verified fixture-r17; coordinator operation denied',{exact:true}).first().waitFor({timeout:60000});
    assert.equal((await fs.readFile(path.join(b.home,'launches'),'utf8')).trimEnd().split('\n').length,1);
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

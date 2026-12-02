// Opt-in browser prototype. All team actions use fictional, page-local state.
const start = '<h2 id="computer-title" tabindex="-1">Сеть</h2>';
const end = '</div></section>\n<dialog id="stats-dialog"';

function mountTeamPreview(html) {
  if (!html.includes(start) || !html.includes(end)) {
    throw new Error('Network settings insertion point is missing');
  }
  return html.replace(start, start + tabs).replace(end, panel + end);
}

const tabs = `
<style>
#am-concept :is(#team-local,#team-shared) { gap:var(--am-gap-section); }
#am-concept .team-demo-card-title { margin:0; font-size:var(--am-text-m); }
#am-concept .team-demo-list { list-style:none; margin:0; padding:0; }
#am-concept .team-demo-computer {
  display:grid;
  grid-template-columns:auto minmax(0,1fr) auto;
  align-items:center;
  gap:var(--am-gap-control);
  padding-block:var(--am-row-pad-block);
}
#am-concept #team-shared .am-inline-setting > :last-child { width:min(15rem,58%); }
#am-concept #team-policy {
  min-height:var(--am-control-compact);
  padding-inline:var(--am-space-3);
  border:1px solid var(--am-line);
  border-radius:var(--am-radius-s);
  background:var(--am-soft);
  color:var(--am-text);
  font:inherit;
}
</style>
<div class="am-segmented-tabs" role="tablist" aria-label="Сеть и команда" data-team-tabs="scope" data-animated>
  <button id="team-tab-local" type="button" role="tab" aria-controls="team-local" aria-selected="true">Моя сеть</button>
  <button id="team-tab-shared" type="button" role="tab" aria-controls="team-shared" aria-selected="false" tabindex="-1">Команда</button>
</div>
<div id="team-local" class="am-sub" role="tabpanel" aria-labelledby="team-tab-local">
`;

const computerPaths = {
  online: 'M4 3h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM4 14h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2ZM6 7h1M6 18h1',
  offline: 'M6 3h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-6M9 11H4a2 2 0 0 1-2-2V5M19 14h1a2 2 0 0 1 2 2v2M18 22H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h6M6 18h1M2 2l20 20'
};

function computerRow(name, online) {
  return `<li class="team-demo-computer">
    <span class="am-machine-presence" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${computerPaths[online ? 'online' : 'offline']}"/></svg></span>
    <span>${name}</span>
    <span class="am-small am-network-status ${online ? 'am-good' : 'am-muted'}">${online ? 'В сети' : 'Не в сети'}</span>
  </li>`;
}

const panel = String.raw`
  <section class="am-card" aria-labelledby="team-local-roster-title">
    <h3 id="team-local-roster-title" class="am-access-title team-demo-card-title">Компьютеры в сети</h3>
    <ul class="team-demo-list">
      ${computerRow('Мак', true)}
      ${computerRow('ПК-1', true)}
      ${computerRow('Ноут-Linux', true)}
      ${computerRow('ПК-2', true)}
      ${computerRow('Ноут-Windows', false)}
    </ul>
  </section>
</div>
<div id="team-shared" class="am-sub" role="tabpanel" aria-labelledby="team-tab-shared" hidden>
  <section class="am-card" aria-label="Настройки моей сети в команде">
    <label class="am-field am-inline-setting" for="team-local-name">
      <span class="am-access-title">Название сети</span>
      <input id="team-local-name" type="text" maxlength="64" autocomplete="off" value="Мультиплеер">
    </label>
    <label class="am-field am-inline-setting" for="team-policy">
      <span class="am-access-title">Задачи от команды</span>
      <select id="team-policy">
        <option value="deny">Не разрешать</option>
        <option value="ask">Спрашивать каждый раз</option>
        <option value="allow">Всегда разрешать</option>
      </select>
    </label>
  </section>
  <section class="am-card" id="team-demo" aria-label="Подключение команды">
    <div class="am-sub" data-team-view="setup">
      <div class="am-network-mode">
        <span id="team-mode-label" class="am-access-title">Режим подключения</span>
        <div class="am-segmented-tabs" role="tablist" aria-labelledby="team-mode-label" data-team-tabs="setup" data-animated>
          <button id="team-tab-join" type="button" role="tab" aria-controls="team-join" aria-selected="true">Подключение</button>
          <button id="team-tab-create" type="button" role="tab" aria-controls="team-create" aria-selected="false" tabindex="-1">Шлюз</button>
        </div>
      </div>
      <div id="team-join" class="am-sub" role="tabpanel" aria-labelledby="team-tab-join" tabindex="-1">
        <form id="team-join-form" class="am-sub">
          <label class="am-field">Код приглашения
            <textarea name="invitation" rows="3" required autocomplete="off" spellcheck="false" placeholder="https://team.example.com/…"></textarea>
          </label>
          <p class="am-access-title team-demo-card-title" data-team-invite-preview aria-live="polite" hidden></p>
          <p class="am-small am-bad-text" role="alert" hidden></p>
          <div class="am-actions"><button class="am-primary" type="submit">Подключить</button></div>
        </form>
        <div id="team-joined" class="am-member-joined" hidden>
          <dl class="am-check-result">
            <dt>Команда</dt><dd data-team-connected-name></dd>
            <dt>Шлюз</dt><dd data-team-gateway></dd>
            <dt class="am-network-status am-good">Подключено</dt><dd><time data-team-since></time></dd>
          </dl>
          <button type="button" data-team-open="leave">Отключить</button>
        </div>
      </div>
      <div id="team-create" class="am-sub" role="tabpanel" aria-labelledby="team-tab-create" tabindex="-1" hidden>
        <form id="team-create-form" class="am-sub">
          <label class="am-field am-inline-setting">Название команды<input name="team" required maxlength="80" placeholder="Kolotilov Games"></label>
          <label class="am-field am-inline-setting">Адрес сервера команды<input name="gateway" type="url" required placeholder="https://team.example.com"></label>
          <p class="am-small am-muted">Этот адрес будет в ссылке для вступления в команду.</p>
          <div class="am-actions"><button class="am-primary" type="submit">Создать команду</button></div>
        </form>
        <div id="team-gateway-ready" class="am-sub" hidden>
          <div id="team-join-link" class="am-sub" hidden>
            <div>
              <p class="am-access-title team-demo-card-title">Ссылка для вступления в команду</p>
              <div class="am-code-wrap">
                <code id="team-share" class="am-code-block"></code>
                <button class="am-icon-btn am-copy-btn" type="button" data-team-copy aria-label="Скопировать ссылку" title="Скопировать ссылку">
                  <svg class="am-copy-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/></svg>
                  <svg class="am-done-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
                </button>
              </div>
            </div>
            <p class="am-small am-muted">Отправьте эту ссылку тем, кого хотите пригласить в команду.</p>
            <p class="am-small am-muted am-form-status" role="status" data-team-copy-status></p>
          </div>
          <p class="am-small am-muted" id="team-gateway-member">Команда уже подключена через <span data-team-member-gateway></span>.</p>
        </div>
      </div>
    </div>
    <div class="am-sub" data-team-view="leave" hidden>
      <strong>Отключить сеть от команды?</strong>
      <p class="am-small am-muted">Компьютеры останутся в вашей сети.</p>
      <div class="am-actions">
        <button class="am-danger" type="button" data-team-disconnect>Отключить</button>
        <button type="button" data-team-open="setup">Отмена</button>
      </div>
    </div>
  </section>

  <div id="team-connected-settings" class="am-sub" hidden>
    <section class="am-card" aria-labelledby="team-roster-title">
      <h3 class="am-access-title team-demo-card-title" id="team-roster-title">Компьютеры команды</h3>
      <div class="am-sub" id="team-roster">
        <section aria-labelledby="team-peer-title">
          <strong id="team-peer-title" data-team-peer></strong>
          <ul class="team-demo-list">
            ${computerRow('Windows · 4090', true)}
            ${computerRow('Windows · Сборки', false)}
          </ul>
        </section>
        <section aria-labelledby="team-peer-qa-title">
          <strong id="team-peer-qa-title">Тестирование</strong>
          <ul class="team-demo-list">
            ${computerRow('Ноутбук QA', true)}
          </ul>
        </section>
      </div>
      <p class="am-small am-muted" id="team-roster-empty">Компьютеры других сетей появятся здесь, когда эти сети присоединятся к команде.</p>
    </section>
    <p class="am-small am-muted" id="team-request-result" role="status" hidden></p>
  </div>
  <dialog id="team-request" class="am-alert" aria-labelledby="team-request-title">
    <h3 id="team-request-title">Разрешить задачу от команды?</h3>
    <p class="am-muted">Сеть «<span data-team-request-source></span>» хочет запустить задачу на вашем компьютере «Мак».</p>
    <p>Прогнать тесты проекта Unity</p>
    <form class="am-actions am-alert-actions" method="dialog">
      <button value="deny" autofocus>Отклонить</button>
      <button class="am-primary" value="allow">Разрешить</button>
    </form>
  </dialog>
</div>
<script>
(() => {
  const shared = document.querySelector('#team-shared');
  const views = [...shared.querySelectorAll('[data-team-view]')];
  const create = shared.querySelector('#team-create form');
  const join = shared.querySelector('#team-join form');
  const share = shared.querySelector('#team-share');
  const copy = shared.querySelector('[data-team-copy]');
  const copyStatus = shared.querySelector('[data-team-copy-status]');
  const error = join.querySelector('[role=alert]');
  const localName = document.querySelector('#team-local-name');
  const joinTab = shared.querySelector('#team-tab-join');
  const joined = shared.querySelector('#team-joined');
  const gatewayReady = shared.querySelector('#team-gateway-ready');
  const policy = shared.querySelector('#team-policy');
  const request = shared.querySelector('#team-request');
  const requestResult = shared.querySelector('#team-request-result');
  let team;
  function tabset(list) {
    const buttons = [...list.querySelectorAll('[role=tab]')];
    function select(index) {
      list.style.setProperty('--am-selected-segment', index);
      buttons.forEach((button, i) => {
        const active = i === index;
        button.setAttribute('aria-selected', active);
        button.tabIndex = active ? 0 : -1;
        document.getElementById(button.getAttribute('aria-controls')).hidden = !active;
      });
    }
    buttons.forEach((button, index) => {
      button.onclick = () => select(index);
      button.onkeydown = event => {
        const targets = {ArrowLeft: (index + buttons.length - 1) % buttons.length,
          ArrowRight: (index + 1) % buttons.length, Home: 0, End: buttons.length - 1};
        if (!Object.hasOwn(targets, event.key)) return;
        event.preventDefault();
        select(targets[event.key]);
        buttons[targets[event.key]].focus();
      };
    });
  }
  document.querySelectorAll('[data-team-tabs]').forEach(tabset);
  function refreshTeam() {
    shared.querySelector('[data-team-connected-name]').textContent = team.name;
    shared.querySelector('[data-team-gateway]').textContent = new URL(team.gateway).host;
    const since = shared.querySelector('[data-team-since]');
    shared.querySelector('[data-team-member-gateway]').textContent = new URL(team.gateway).host;
    shared.querySelector('#team-join-link').hidden = !team.invitation;
    shared.querySelector('#team-gateway-member').hidden = !!team.invitation;
    share.textContent = team.invitation || '';
    const date = team.since;
    since.dateTime = date.toISOString();
    since.textContent = date.toLocaleDateString('ru-RU',{day:'numeric',month:'long'}) +
      ' ' + date.getFullYear() + ' года, ' + date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
    shared.querySelector('[data-team-peer]').textContent = team.peer;
    shared.querySelector('[data-team-request-source]').textContent = team.peer || 'Сеть коллеги';
    shared.querySelector('#team-roster').hidden = !team.peer;
    shared.querySelector('#team-roster-empty').hidden = !!team.peer;
  }
  function show(name) {
    for (const view of views) view.hidden = view.dataset.teamView !== name;
    shared.querySelector('#team-connected-settings').hidden = !team || name !== 'setup';
    join.hidden = !!team;
    joined.hidden = !team;
    create.hidden = !!team;
    gatewayReady.hidden = !team;
    if (name === 'setup') {
      if (team) refreshTeam();
      joinTab.click();
      joinTab.focus({preventScroll:true});
      return;
    }
    const view = views.find(item => item.dataset.teamView === name);
    view.querySelector('input, button')?.focus({preventScroll:true});
  }
  shared.querySelectorAll('[data-team-open]').forEach(button => {
    button.onclick = () => show(button.dataset.teamOpen);
  });
  create.onsubmit = event => {
    event.preventDefault();
    const gateway = new URL(create.elements.gateway.value);
    if (!['https:', 'http:'].includes(gateway.protocol) || !create.elements.team.value.trim()) {
      create.elements.gateway.setCustomValidity('Введите название команды и адрес HTTP или HTTPS.');
      create.elements.gateway.reportValidity();
      return;
    }
    const name = create.elements.team.value.trim();
    const payload = JSON.stringify([name, localName.value.trim() || 'Моя сеть']);
    const token = btoa(String.fromCharCode(...new TextEncoder().encode(payload)))
      .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
    const invite = new URL('/invite/' + token, gateway);
    team = {name, gateway:gateway.origin, peer:'', since:new Date(), invitation:invite.href};
    copy.removeAttribute('data-copied');
    copyStatus.textContent = '';
    show('setup');
  };
  create.oninput = () => create.elements.gateway.setCustomValidity('');
  function readInvitation() {
    try {
      const url = new URL(join.elements.invitation.value.trim());
      if (!['https:', 'http:'].includes(url.protocol)) return null;
      const token = url.pathname.split('/');
      if (token.length !== 3 || token[1] !== 'invite') return null;
      const bytes = Uint8Array.from(atob(token[2].replaceAll('-','+').replaceAll('_','/')), char => char.charCodeAt(0));
      const [name, network] = JSON.parse(new TextDecoder().decode(bytes));
      if (typeof name === 'string' && name.trim() && typeof network === 'string') {
        return {name, network, gateway:url.origin};
      }
    } catch {}
    return null;
  }
  const invitationPreview = join.querySelector('[data-team-invite-preview]');
  join.oninput = () => {
    error.hidden = true;
    const invite = readInvitation();
    invitationPreview.hidden = !invite;
    invitationPreview.textContent = invite ? 'Подключиться к команде «' + invite.name + '»?' : '';
  };
  join.onsubmit = event => {
    event.preventDefault();
    const invite = readInvitation();
    if (!invite) {
      error.textContent = 'Вставьте полную ссылку из шага «Пригласить сеть».';
      error.hidden = false;
      return;
    }
    team = {name:invite.name, gateway:invite.gateway, peer:invite.network, since:new Date()};
    show('setup');
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(share.textContent);
      copy.setAttribute('data-copied','');
      copyStatus.textContent = 'Ссылка скопирована';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(share);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      copyStatus.textContent = 'Выделенная ссылка готова для копирования';
    }
  };
  shared.querySelector('[data-team-disconnect]').onclick = () => {
    team = undefined;
    create.reset();
    join.reset();
    invitationPreview.hidden = true;
    error.hidden = true;
    share.textContent = '';
    show('setup');
  };
  policy.onchange = () => { requestResult.hidden = true; };
  function outcome(allowed) {
    requestResult.textContent = allowed ? 'Запуск разрешён' : 'Задача отклонена';
    requestResult.hidden = false;
  }
  shared.addEventListener('team-preview-request', () => {
    if (policy.value !== 'ask') { outcome(policy.value === 'allow'); return; }
    request.returnValue = 'deny';
    request.showModal();
  });
  request.onclose = () => outcome(request.returnValue === 'allow');
})();
</script>`;

module.exports = { mountTeamPreview };

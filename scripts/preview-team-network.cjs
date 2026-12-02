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
#am-concept #team-policy {
  width:min(100%,var(--am-settings-select-width));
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
  <h3 class="am-label" id="team-local-list-title">Компьютеры моей сети</h3>
  <section class="am-card" aria-labelledby="team-local-list-title">
    <label class="am-field">Название сети
      <input id="team-local-name" maxlength="80" value="Мультиплеер" aria-describedby="team-name-help">
    </label>
    <p class="am-small am-muted" id="team-name-help">Коллеги увидят это название рядом с вашими компьютерами.</p>
    <dl class="am-check-result">
      <dt>Мак · этот компьютер</dt><dd class="am-network-status am-good">В сети</dd>
      <dt>Windows · Студия</dt><dd class="am-network-status am-good">В сети</dd>
      <dt>Ноутбук Linux</dt><dd class="am-muted">Не в сети</dd>
    </dl>
  </section>
`;

const panel = String.raw`
</div>
<div id="team-shared" class="am-sub" role="tabpanel" aria-labelledby="team-tab-shared" hidden>
  <section class="am-card" id="team-demo" aria-label="Подключение команды">
    <div class="am-sub" data-team-view="setup">
      <div class="am-network-mode">
        <strong id="team-mode-label">Режим подключения</strong>
        <div class="am-segmented-tabs" role="tablist" aria-labelledby="team-mode-label" data-team-tabs="setup" data-animated>
          <button id="team-tab-join" type="button" role="tab" aria-controls="team-join" aria-selected="true">Подключение</button>
          <button id="team-tab-create" type="button" role="tab" aria-controls="team-create" aria-selected="false" tabindex="-1">Создать команду</button>
        </div>
      </div>
      <div id="team-join" role="tabpanel" aria-labelledby="team-tab-join">
        <form class="am-sub">
          <label class="am-field">Приглашение в команду
            <textarea name="invitation" rows="2" required autocomplete="off" spellcheck="false" placeholder="https://team.example.com/…"></textarea>
          </label>
          <p class="am-small am-muted">Сервер вашей сети подключится по адресу из приглашения.</p>
          <p class="am-small am-bad-text" role="alert" hidden></p>
          <div class="am-actions"><button class="am-primary" type="submit">Подключить сеть</button></div>
        </form>
      </div>
      <div id="team-create" role="tabpanel" aria-labelledby="team-tab-create" hidden>
        <form class="am-sub">
          <label class="am-field">Название команды<input name="team" required maxlength="80" placeholder="Kolotilov Games"></label>
          <label class="am-field">Адрес шлюза<input name="gateway" type="url" required placeholder="https://team.example.com"></label>
          <p class="am-small am-muted">Укажите адрес уже запущенного шлюза команды.</p>
          <div class="am-actions"><button class="am-primary" type="submit">Создать</button></div>
        </form>
      </div>
    </div>
    <div class="am-sub" data-team-view="connected" hidden>
      <div class="am-network-mode"><strong data-team-name></strong><span class="am-network-status am-good">Подключено</span></div>
      <dl class="am-check-result">
        <dt>Моя сеть</dt><dd data-team-local></dd>
        <dt>Шлюз команды</dt><dd data-team-gateway></dd>
      </dl>
      <div class="am-actions">
        <button class="am-primary" type="button" data-team-open="invite">Пригласить сеть</button>
        <button type="button" data-team-open="leave">Отключиться от команды</button>
      </div>
    </div>
    <div class="am-sub" data-team-view="invite" hidden>
      <strong>Пригласить сеть</strong>
      <p class="am-small am-muted">Передайте ссылку администратору другой сети Kotel.</p>
      <label class="am-field">Приглашение<input name="share" readonly></label>
      <div class="am-actions">
        <button class="am-primary" type="button" data-team-copy>Скопировать ссылку</button>
        <button type="button" data-team-open="connected">Готово</button>
      </div>
      <p class="am-small am-muted" role="status" data-team-copy-status></p>
    </div>
    <div class="am-sub" data-team-view="leave" hidden>
      <strong>Отключить сеть от команды?</strong>
      <p class="am-small am-muted">Компьютеры останутся в вашей сети.</p>
      <div class="am-actions">
        <button class="am-danger" type="button" data-team-disconnect>Отключить</button>
        <button type="button" data-team-open="connected">Отмена</button>
      </div>
    </div>
  </section>

  <div id="team-connected-settings" class="am-sub" hidden>
    <h3 class="am-label" id="team-roster-title">Компьютеры команды</h3>
    <section class="am-card" aria-labelledby="team-roster-title">
      <div id="team-roster">
        <strong data-team-peer></strong>
        <dl class="am-check-result">
          <dt>Windows · 4090</dt><dd class="am-network-status am-good">В сети</dd>
          <dt>Windows · Сборки</dt><dd class="am-muted">Не в сети</dd>
        </dl>
      </div>
      <p class="am-small am-muted" id="team-roster-empty">Компьютеры появятся, когда другая сеть подключится и откроет к ним доступ.</p>
    </section>
    <h3 class="am-label" id="team-permission-title">Доступ к этому компьютеру</h3>
    <section class="am-card" aria-labelledby="team-permission-title">
      <label class="am-field am-inline-setting">Задачи от команды
        <select id="team-policy">
          <option value="deny">Не разрешать</option>
          <option value="ask">Спрашивать каждый раз</option>
          <option value="allow">Всегда разрешать</option>
        </select>
      </label>
      <p class="am-small am-muted" id="team-policy-note">Коллеги не смогут запускать задачи на этом компьютере.</p>
      <div class="am-actions"><button type="button" id="team-test-request">Показать пример запроса</button></div>
      <p class="am-small am-muted" id="team-request-result" role="status" hidden></p>
    </section>
  </div>
  <p class="am-small am-muted">Демонстрация · настройки сети не меняются</p>
  <dialog id="team-request" class="am-alert" aria-labelledby="team-request-title">
    <h3 id="team-request-title">Разрешить задачу от команды?</h3>
    <p class="am-muted"><span data-team-request-source></span> хочет запустить задачу на компьютере «Мак».</p>
    <p>Прогнать тесты проекта Unity</p>
    <form class="am-actions am-alert-actions" method="dialog">
      <button value="deny" autofocus>Отклонить</button>
      <button class="am-primary" value="allow">Разрешить один раз</button>
    </form>
  </dialog>
</div>
<script>
(() => {
  const shared = document.querySelector('#team-shared');
  const views = [...shared.querySelectorAll('[data-team-view]')];
  const create = shared.querySelector('#team-create form');
  const join = shared.querySelector('#team-join form');
  const share = shared.querySelector('[name=share]');
  const copyStatus = shared.querySelector('[data-team-copy-status]');
  const error = join.querySelector('[role=alert]');
  const localName = document.querySelector('#team-local-name');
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
    shared.querySelector('[data-team-name]').textContent = team.name;
    shared.querySelector('[data-team-gateway]').textContent = team.gateway;
    shared.querySelector('[data-team-local]').textContent = localName.value.trim() || 'Моя сеть';
    shared.querySelector('[data-team-peer]').textContent = team.peer;
    shared.querySelector('[data-team-request-source]').textContent = team.peer || 'Сеть коллеги';
    shared.querySelector('#team-roster').hidden = !team.peer;
    shared.querySelector('#team-roster-empty').hidden = !!team.peer;
  }
  function show(name) {
    for (const view of views) view.hidden = view.dataset.teamView !== name;
    shared.querySelector('#team-connected-settings').hidden = name !== 'connected';
    if (name === 'invite') {
      const invite = new URL('/invite/demo', team.gateway);
      invite.searchParams.set('team', team.name);
      invite.searchParams.set('network', localName.value.trim() || 'Моя сеть');
      share.value = invite.href;
      copyStatus.textContent = '';
    }
    if (name === 'connected') refreshTeam();
    const view = views.find(item => item.dataset.teamView === name);
    view.querySelector('input, button')?.focus({preventScroll:true});
  }
  localName.addEventListener('input', () => { if (team) refreshTeam(); });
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
    team = {name:create.elements.team.value.trim(), gateway:gateway.origin, peer:''};
    show('connected');
  };
  create.oninput = () => create.elements.gateway.setCustomValidity('');
  join.oninput = () => { error.hidden = true; };
  join.onsubmit = event => {
    event.preventDefault();
    let invite;
    try { invite = new URL(join.elements.invitation.value.trim()); } catch {}
    if (!invite || !['https:', 'http:'].includes(invite.protocol) ||
        invite.pathname !== '/invite/demo' || !invite.searchParams.get('team')) {
      error.textContent = 'Вставьте полную ссылку из шага «Пригласить сеть».';
      error.hidden = false;
      return;
    }
    team = {name:invite.searchParams.get('team'), gateway:invite.origin, peer:invite.searchParams.get('network') || ''};
    show('connected');
  };
  shared.querySelector('[data-team-copy]').onclick = async () => {
    try {
      await navigator.clipboard.writeText(share.value);
      copyStatus.textContent = 'Ссылка скопирована';
    } catch {
      share.select();
      copyStatus.textContent = 'Выделенная ссылка готова для копирования';
    }
  };
  shared.querySelector('[data-team-disconnect]').onclick = () => {
    team = undefined;
    create.reset();
    join.reset();
    error.hidden = true;
    share.value = '';
    show('setup');
  };
  const policyNotes = {
    deny:'Коллеги не смогут запускать задачи на этом компьютере.',
    ask:'Перед запуском каждой задачи вы получите запрос.',
    allow:'Задачи разрешённых проектов запускаются без отдельного запроса.'
  };
  policy.onchange = () => {
    shared.querySelector('#team-policy-note').textContent = policyNotes[policy.value];
    requestResult.hidden = true;
  };
  function outcome(allowed) {
    requestResult.textContent = allowed ? 'Демо · запуск разрешён' : 'Демо · задача отклонена';
    requestResult.hidden = false;
  }
  shared.querySelector('#team-test-request').onclick = () => {
    if (policy.value !== 'ask') { outcome(policy.value === 'allow'); return; }
    request.returnValue = 'deny';
    request.showModal();
  };
  request.onclose = () => outcome(request.returnValue === 'allow');
})();
</script>`;

module.exports = { mountTeamPreview };

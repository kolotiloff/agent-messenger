// Demonstration only. The preview server renders this inside the real Network
// settings. All state lives in the page and all addresses are fictional.
module.exports = String.raw`
<h3 id="team-demo-title" class="am-label">Команда</h3>
<section class="am-card" id="team-demo" aria-labelledby="team-demo-title">
  <div class="am-sub" data-team-view="start">
    <strong>Команда не подключена</strong>
    <p class="am-small am-muted">Подключите всю свою сеть к шлюзу команды.</p>
    <div class="am-actions">
      <button class="am-primary" type="button" data-team-open="create">Создать команду</button>
      <button type="button" data-team-open="join">Подключиться к команде</button>
    </div>
  </div>
  <form class="am-sub" data-team-view="create" hidden>
    <strong>Создать команду</strong>
    <p class="am-small am-muted">Укажите адрес запущенного шлюза команды.</p>
    <label class="am-field">Название команды<input name="team" required maxlength="80" placeholder="Kolotilov Games"></label>
    <label class="am-field">Адрес шлюза<input name="gateway" type="url" required placeholder="https://team.example.com"></label>
    <div class="am-actions">
      <button class="am-primary" type="submit">Создать</button>
      <button type="button" data-team-open="start">Назад</button>
    </div>
  </form>
  <form class="am-sub" data-team-view="join" hidden>
    <strong>Подключиться к команде</strong>
    <p class="am-small am-muted">Вставьте приглашение. Сервер вашей сети подключится к шлюзу.</p>
    <label class="am-field">Приглашение в команду<input name="invitation" required autocomplete="off" spellcheck="false" placeholder="https://team.example.com/…"></label>
    <p class="am-small am-bad-text" role="alert" hidden></p>
    <div class="am-actions">
      <button class="am-primary" type="submit">Подключить сеть</button>
      <button type="button" data-team-open="start">Назад</button>
    </div>
  </form>
  <div class="am-sub" data-team-view="connected" hidden>
    <div class="am-network-mode">
      <strong data-team-name></strong>
      <span>Подключено</span>
    </div>
    <dl class="am-check-result">
      <dt>Сеть</dt><dd data-team-local></dd>
      <dt>Шлюз команды</dt><dd data-team-gateway></dd>
    </dl>
    <p class="am-small am-muted">Доступ коллегам к компьютерам пока закрыт.</p>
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
  <p class="am-small am-muted">Демонстрация · настройки сети не меняются</p>
</section>
<script>
(() => {
  const panel = document.querySelector('#team-demo');
  const views = [...panel.querySelectorAll('[data-team-view]')];
  const create = panel.querySelector('[data-team-view=create]');
  const join = panel.querySelector('[data-team-view=join]');
  const share = panel.querySelector('[name=share]');
  const copyStatus = panel.querySelector('[data-team-copy-status]');
  const error = join.querySelector('[role=alert]');
  let team;
  function show(name) {
    for (const view of views) view.hidden = view.dataset.teamView !== name;
    if (name === 'invite') {
      const invite = new URL('/invite/demo', team.gateway);
      invite.searchParams.set('team', team.name);
      share.value = invite.href;
      copyStatus.textContent = '';
    }
    if (name === 'connected') {
      panel.querySelector('[data-team-name]').textContent = team.name;
      panel.querySelector('[data-team-gateway]').textContent = team.gateway;
      panel.querySelector('[data-team-local]').textContent = team.local;
    }
    if (name === 'join') error.hidden = true;
    const view = views.find(item => item.dataset.teamView === name);
    view.querySelector('input, button').focus({preventScroll: true});
  }
  panel.querySelectorAll('[data-team-open]').forEach(button => {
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
    team = {name: create.elements.team.value.trim(), gateway: gateway.origin, local: 'Мультиплеер'};
    show('connected');
  };
  create.oninput = () => create.elements.gateway.setCustomValidity('');
  join.onsubmit = event => {
    event.preventDefault();
    let invite;
    try {
      invite = new URL(join.elements.invitation.value.trim());
    } catch {}
    if (!invite || !['https:', 'http:'].includes(invite.protocol) ||
        invite.pathname !== '/invite/demo' || !invite.searchParams.get('team')) {
      error.textContent = 'Вставьте полную ссылку из шага «Пригласить сеть».';
      error.hidden = false;
      return;
    }
    team = {name: invite.searchParams.get('team'), gateway: invite.origin, local: 'Окружение'};
    show('connected');
  };
  panel.querySelector('[data-team-copy]').onclick = async () => {
    try {
      await navigator.clipboard.writeText(share.value);
      copyStatus.textContent = 'Ссылка скопирована';
    } catch {
      share.select();
      copyStatus.textContent = 'Выделенная ссылка готова для копирования';
    }
  };
  panel.querySelector('[data-team-disconnect]').onclick = () => {
    team = undefined;
    create.reset();
    join.reset();
    share.value = '';
    show('start');
  };
})();
</script>`;

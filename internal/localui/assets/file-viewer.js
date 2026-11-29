'use strict';
window.taskFiles = (() => {
  const make = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const slash = /[\\/]/;
  const markdownLink = /\[([^\]\n]+)\][ \t]*(?:\r?\n[ \t]*)?\((<[^>\n]+>|(?:[^()\n]|\([^()\n]*\))+)\)/g;
  const legacyHeading = /^\s*(?:\*\*)?(?:файлы|files|changed files|modified files)(?:\*\*)?\s*:(?:\*\*)?/i;
  const filename = /(?:\.[\p{L}\p{N}][\p{L}\p{N}_-]{0,19}|^(?:Dockerfile|Makefile|LICENSE|NOTICE|README|CHANGELOG|AGENTS))$/iu;

  function reference(value) {
    const wrapped = value.trim();
    let path = wrapped.startsWith('<') && wrapped.endsWith('>') ? wrapped.slice(1, -1) : wrapped;
    const position = path.match(/(?:#L(\d+)(?:-L\d+)?|:(\d+))$/i);
    if (position) path = path.slice(0, position.index);
    // URLs and arbitrary Markdown fragment links are not project file references.
    if (!path || path.startsWith('//') || /^[a-z][\w+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path)) return null;
    try { path = decodeURIComponent(path); } catch (_) {}
    if (!path || /[\x00-\x1f]/.test(path)) return null;
    const name = path.split(slash).pop();
    if (!filename.test(name)) return null;
    return {path, name, line:Number(position?.[1] || position?.[2]) || 0};
  }

  function fileButton(label, ref, source) {
    if (source.directory && !/^(?:[/\\]|[a-z]:[\\/])/i.test(ref.path)) {
      ref = {...ref, path:source.directory + ref.path};
    }
    const link = make('button', label, 'am-file-link');
    link.type = 'button';
    link.title = ref.path;
    link.addEventListener('click', () => open(ref, source));
    link.addEventListener('contextmenu', event => {
      event.preventDefault();
      showLinkMenu(ref, source, link, event.clientX, event.clientY);
    });
    return link;
  }

  function inline(parent, text, source, styled = false) {
    const pattern = new RegExp('(`[^`\\n]+`)|' + markdownLink.source + (styled ? '|(\\*\\*[^*\\n]+\\*\\*|\\*[^*\\n]+\\*)' : ''), 'g');
    let offset = 0;
    for (const match of text.matchAll(pattern)) {
      const [raw, code, label, uri, emphasis] = match;
      if (offset < match.index) parent.append(text.slice(offset, match.index));
      offset = match.index + raw.length;
      if (code) {
        parent.append(make('code', code.slice(1, -1), 'am-code'));
      } else if (label !== undefined) {
        const ref = reference(uri);
        parent.append(ref ? fileButton(label, ref, source) : document.createTextNode(raw));
      } else if (emphasis) {
        const strong = emphasis.startsWith('**');
        const trim = strong ? 2 : 1;
        parent.append(make(strong ? 'strong' : 'em', emphasis.slice(trim, -trim)));
      }
    }
    if (offset < text.length) parent.append(text.slice(offset));
    return parent;
  }

  function legacyEntries(spans) {
    const paths = spans.filter((part, index) => index % 2 === 0 && part.trim());
    const entries = paths.map(path => {
      const pieces = path.match(/^(\s*(?:[-*]\s+)?)(.+?)(\s*)$/);
      if (!pieces) return null;
      const raw = pieces[2].replace(/^`([^`]+)`$/, '$1');
      const ref = reference(raw);
      if (!ref || !path.includes('/') && !path.includes('\\') && /\s/.test(raw)) return null;
      return {prefix:pieces[1], raw, suffix:pieces[3], ref};
    });
    return entries.length && entries.every(Boolean) ? entries : null;
  }

  function legacyLine(parent, line, source) {
    const spans = line.split(/(,\s*)/);
    const entries = legacyEntries(spans);
    if (!entries) return false;
    let position = 0;
    for (const [index, value] of spans.entries()) {
      if (index % 2 || !value.trim()) { parent.append(value); continue; }
      const item = entries[position++];
      parent.append(item.prefix, fileButton(item.raw, item.ref, source), item.suffix);
    }
    return true;
  }

  function reportFileList(text) {
    const lines = text.split('\n');
    const files = new Map();
    const prose = [];
    let fence = '';
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
      if (marker && (!fence || marker[0] === fence[0] && marker.length >= fence.length)) fence = fence ? '' : marker;
      const heading = !fence && line.match(legacyHeading);
      if (!heading) { prose.push(line); continue; }
      let last = index;
      let part = line.slice(heading[0].length);
      if (!part.trim() && last + 1 < lines.length) part = lines[++last];
      const entries = legacyEntries(part.split(/(,\s*)/));
      if (!entries) { prose.push(line); continue; }
      while (part.trimEnd().endsWith(',') || /^\s*[-*]\s+/.test(lines[last+1] || '')) {
        const next = lines[last+1] || '';
        const more = legacyEntries(next.split(/(,\s*)/));
        if (!more) break;
        entries.push(...more);
        last++;
        part = next;
      }
      for (const entry of entries) files.set(entry.ref.path, entry);
      index = last;
    }
    return {text:prose.join('\n'), files};
  }

  function paragraph(parent, text, source, report) {
    let listing = false;
    // Keep a hard break in prose while accepting a wrapped file reference.
    const joined=text.replace(markdownLink,(raw,label,path)=>reference(path)?'['+label+']('+path+')':raw);
    joined.split('\n').forEach((line, index) => {
      if (index) parent.append('\n');
      const heading = report ? line.match(legacyHeading) : null;
      if (heading) { parent.append(heading[0]); line = line.slice(heading[0].length); listing = true; }
      if (listing && (!line.trim() || legacyLine(parent, line, source))) return;
      listing = false;
      inline(parent, line, source);
    });
    return parent;
  }

  function markdown(parent, text, source, line) {
    const lines = text.split(/\r?\n/);
    let target = null;
    for (let index = 0; index < lines.length;) {
      const start = index;
      const row = lines[index++];
      if (!row.trim()) continue;
      let node;
      const fence = row.match(/^\s*(`{3,}|~{3,})/);
      const heading = row.match(/^(#{1,6})\s+(.+)$/);
      const list = row.match(/^\s*(?:([-+*])|(\d+)[.)])\s+(.+)$/);
      const table = row.includes('|') && /^\s*\|?\s*:?-{3,}:?(?:\s*\|\s*:?-{3,}:?)+\s*\|?\s*$/.test(lines[index] || '');
      if (fence) {
        const contents = [];
        while (index < lines.length && !lines[index].trimStart().startsWith(fence[1])) contents.push(lines[index++]);
        if (index < lines.length) index++;
        node = make('pre', contents.join('\n'), 'am-code-block');
      } else if (heading) {
        node = inline(make('h' + heading[1].length), heading[2], source, true);
      } else if (table) {
        node = make('table', undefined, 'am-file-table');
        const addRow = (section, value, tag) => {
          const tr = make('tr');
          for (const cell of value.trim().replace(/^\||\|$/g, '').split('|')) {
            tr.append(inline(make(tag), cell.trim(), source, true));
          }
          section.append(tr);
          return tr;
        };
        const head = make('thead'), rows = make('tbody');
        addRow(head, row, 'th');
        index++;
        while (index < lines.length && lines[index].trim() && lines[index].includes('|')) {
          const tr = addRow(rows, lines[index++], 'td');
          if (index === line) target = tr;
        }
        node.append(head, rows);
      } else if (list) {
        const ordered = !!list[2];
        const marker = ordered ? /^\s*\d+[.)]\s+(.+)$/ : /^\s*[-+*]\s+(.+)$/;
        node = make(ordered ? 'ol' : 'ul');
        if (ordered) node.start = Number(list[2]);
        node.append(inline(make('li'), list[3], source, true));
        while (index < lines.length && marker.test(lines[index])) {
          const value = lines[index++].match(marker)[1];
          const li = inline(make('li'), value, source, true);
          if (index === line) target = li;
          node.append(li);
        }
      } else if (row.startsWith('> ')) {
        node = inline(make('blockquote'), row.slice(2), source, true);
      } else {
        node = inline(make('p'), row, source, true);
        while (index < lines.length && lines[index].trim() && !/^\s*(?:#{1,6}\s|`{3,}|~{3,}|>\s|[-+*]\s|\d+[.)]\s)/.test(lines[index])) {
          node.append(' ');
          inline(node, lines[index++], source, true);
        }
      }
      parent.append(node);
      if (!target && line > start && line <= index) target = node;
    }
    return target;
  }

  function plain(parent, text, targetLine) {
    const pre = make('pre', undefined, 'am-file-plain');
    let target = null;
    if (targetLine > 0) {
      const lines = text.split('\n');
      if (targetLine <= lines.length) {
        target = make('span', lines[targetLine - 1]);
        pre.append(lines.slice(0, targetLine - 1).join('\n') + (targetLine > 1 ? '\n' : ''), target,
          targetLine < lines.length ? '\n' + lines.slice(targetLine).join('\n') : '');
      }
    }
    if (!target) pre.textContent = text;
    parent.append(pre);
    return target;
  }

  let layout, panel, header, tabs, body, status, actions, actionButton, expandButton, linkMenu;
  const documents = [];
  const nativeSaves = new Map();
  let active, dockAnchor, covered, dragged;

  function setup() {
    layout = document.getElementById('task-layout') || document.getElementById('am-concept');
    panel = make('section', undefined, 'am-file-viewer');
    panel.hidden = true;
    panel.setAttribute('aria-label', tr('Содержимое файла'));
    tabs = make('div', undefined, 'am-pane-strip am-file-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', tr('Открытые файлы'));
    tabs.hidden = true;
    header = make('div', undefined, 'am-pane-header am-file-header');
    actionButton = make('button', '⋯', 'am-icon-btn am-chrome-icon am-file-menu-button');
    actionButton.type = 'button';
    actionButton.title = tr('Действия с файлом');
    actionButton.setAttribute('aria-label', actionButton.title);
    actionButton.setAttribute('aria-expanded', 'false');
    actionButton.setAttribute('aria-haspopup', 'menu');
    actionButton.setAttribute('popovertarget', 'am-file-actions');
    actionButton.hidden = true;
    expandButton = make('button', undefined, 'am-icon-btn am-chrome-icon');
    expandButton.type = 'button';
    expandButton.onclick = () => dock(dockAnchor ? null : window.messengerFileTab?.());
    updateDockButton();
    header.append(tabs, expandButton, actionButton);
    actions = make('div', undefined, 'am-select-menu am-context-menu am-file-actions');
    actions.id = 'am-file-actions';
    actions.setAttribute('role', 'menu');
    actions.setAttribute('popover', 'auto');
    document.getElementById('am-concept').append(actions);
    actions.addEventListener('beforetoggle', event => {
      const open = event.newState === 'open';
      actionButton.setAttribute('aria-expanded', String(open));
      if (open) requestAnimationFrame(() => {
        if (!actions.matches(':popover-open')) return;
        const anchor = actionButton.getBoundingClientRect();
        actions.style.left = Math.max(0, anchor.right - actions.offsetWidth) + 'px';
        actions.style.top = anchor.bottom + 'px';
        actions.firstElementChild?.focus({preventScroll:true});
      });
    });
    actions.addEventListener('keydown', event => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      const items = [...actions.querySelectorAll('button:enabled')];
      const at = items.indexOf(document.activeElement);
      items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    });
    status = make('p', undefined, 'am-file-status am-muted');
    status.setAttribute('role', 'status');
    body = make('div', undefined, 'am-dialog-body am-file-content');
    body.id = 'am-file-content';
    body.tabIndex = 0;
    body.setAttribute('role', 'tabpanel');
    panel.append(header, body);
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape' && dockAnchor) {
        event.preventDefault();
        dock(null);
      }
    });
    layout.addEventListener('dragover', event => {
      if (!dragged) return;
      const anchor = window.messengerFileTab?.(event.target);
      if (!anchor) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      anchor.classList.add('am-pane-drop');
    });
    layout.addEventListener('dragleave', event => {
      const target = event.target.closest('.am-pane-drop');
      if (target && !target.contains(event.relatedTarget)) target.classList.remove('am-pane-drop');
    });
    layout.addEventListener('drop', event => {
      if (!dragged) return;
      const anchor = window.messengerFileTab?.(event.target);
      if (!anchor) return;
      event.preventDefault();
      show(dragged);
      dock(anchor);
      anchor.classList.remove('am-pane-drop');
      dragged = null;
    });
    layout.append(panel);
  }

  function updateDockButton() {
    const label = tr(dockAnchor ? 'Вернуть файл в правую колонку' : 'Открыть файл вкладкой чата');
    expandButton.title = label;
    expandButton.setAttribute('aria-label', label);
    expandButton.innerHTML = dockAnchor
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6m0-6-6 6M10 20H4v-6m0 6 6-6"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zm0 5h16M9 5v5"/></svg>';
  }

  function dock(anchor) {
    if (!anchor && !dockAnchor) return;
    dockAnchor = anchor || null;
    if (!active && !dockAnchor && documents.length) show(documents.at(-1));
    syncDock();
    active?.button.focus({preventScroll:true});
  }

  function syncDock() {
    if (!panel) return;
    const content = dockAnchor && window.messengerFileContent?.(dockAnchor);
    if (!content) dockAnchor = null;
    if (covered && covered !== content) covered.removeAttribute('data-covered-by-file');
    covered = content || null;
    if (covered) {
      if (dockAnchor.nextElementSibling !== header) dockAnchor.after(header);
      if (covered.nextElementSibling !== panel) covered.after(panel);
      covered.toggleAttribute('data-covered-by-file', !!active);
    } else {
      if (header.parentElement !== panel) panel.prepend(header);
      if (panel.parentElement !== layout) layout.append(panel);
    }
    header.toggleAttribute('data-docked', !!dockAnchor);
    header.hidden = !documents.length;
    panel.hidden = !active;
    actionButton.hidden = !active;
    tabs.hidden = !documents.length;
    layout.toggleAttribute('data-file-active', !!active && !dockAnchor);
    updateDockButton();
  }

  function showChat(anchor) {
    if (!active || anchor !== dockAnchor) return;
    active.scroll = body.scrollTop;
    active.tab.removeAttribute('data-active');
    active.button.setAttribute('aria-selected', 'false');
    active = null;
    if (actions.matches(':popover-open')) actions.hidePopover();
    syncDock();
  }

  function closeTab(doc) {
    const index = documents.indexOf(doc);
    documents.splice(index, 1);
    doc.tab.remove();
    tabs.hidden = !documents.length;
    if (doc !== active) return;
    const next = documents[index] || documents[index - 1];
    if (next) { show(next); next.button.focus(); return; }
    active = null;
    dockAnchor = null;
    if (actions.matches(':popover-open')) actions.hidePopover();
    syncDock();
    body.replaceChildren();
    actions.replaceChildren();
    const opener = doc.opener?.isConnected ? doc.opener : layout.querySelector('[role=tab][aria-selected=true], #thread');
    opener?.focus({preventScroll:true});
  }

  function addTab(ref, source, key) {
    const tab = make('div', undefined, 'am-pane-tab');
    tab.setAttribute('role', 'presentation');
    const button = make('button', ref.name, 'am-quiet-button');
    button.type = 'button';
    button.id = 'am-file-tab-' + crypto.randomUUID();
    button.title = ref.path;
    button.setAttribute('aria-selected', 'false');
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', body.id);
    const close = make('button', undefined, 'am-icon-btn am-close-x');
    close.type = 'button';
    close.setAttribute('aria-label', tr('Закрыть'));
    close.title = tr('Закрыть') + ' ' + ref.name;
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    const doc = {ref, source, key, tab, button, opener:document.activeElement, scroll:0};
    tab.draggable = true;
    tab.ondragstart = event => {
      dragged = doc;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', doc.ref.name);
    };
    tab.ondragend = () => {
      dragged = null;
      layout.querySelectorAll('.am-pane-drop').forEach(node => node.classList.remove('am-pane-drop'));
    };
    button.onclick = () => show(doc);
    button.onkeydown = event => {
      if (event.key === 'Delete') { event.preventDefault(); closeTab(doc); return; }
      const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!offset) return;
      event.preventDefault();
      const next = documents[(documents.indexOf(doc) + offset + documents.length) % documents.length];
      show(next);
      next.button.focus();
    };
    close.onclick = () => closeTab(doc);
    tab.append(button, close);
    tabs.append(tab);
    documents.push(doc);
    return doc;
  }

  function showLinkMenu(ref, source, target, x, y) {
    if (!linkMenu) {
      linkMenu = make('div', undefined, 'am-select-menu am-context-menu');
      linkMenu.setAttribute('popover', 'auto');
      linkMenu.setAttribute('role', 'menu');
      document.getElementById('am-concept').append(linkMenu);
    }
    if (linkMenu.matches(':popover-open')) linkMenu.hidePopover();
    const item = (label, run) => {
      const button = make('button', tr(label), 'am-select-option');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.onclick = () => { linkMenu.hidePopover(); target.focus(); run(); };
      return button;
    };
    linkMenu.replaceChildren(
      item('Открыть файл', () => open(ref, source)),
      item('Открыть в отдельном окне', () => open(ref, source, true)),
      item('Копировать путь', () => { void navigator.clipboard.writeText(ref.path).catch(() => {}); }),
    );
    linkMenu.showPopover();
    linkMenu.style.left = Math.max(0, Math.min(x, innerWidth - linkMenu.offsetWidth)) + 'px';
    linkMenu.style.top = Math.max(0, Math.min(y, innerHeight - linkMenu.offsetHeight)) + 'px';
    linkMenu.firstElementChild.focus({preventScroll:true});
  }

  const actionIcons = {
    source:'m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18',
    copyPath:'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
    window:'M14 4h6v6M20 4l-9 9M11 5H5v14h14v-6',
    copy:'M8 8h12v12H8zM16 8V4H4v12h4',
    download:'M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4',
    edit:'M4 20l5-1 11-11-4-4L5 15zM13 7l4 4',
    folder:'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  };

  function action(label, icon, listener) {
    const button = make('button', tr(label), 'am-select-option');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', actionIcons[icon]);
    svg.append(path);
    button.prepend(svg);
    button.addEventListener('click', () => {
      actions.hidePopover();
      actionButton.focus({preventScroll:true});
      listener();
    });
    actions.append(button);
    return button;
  }
  function setStatus(doc, message) {
    doc.message = message;
    if (active === doc) status.textContent = message;
  }
  function copy(doc, value) {
    return async () => {
      try { await navigator.clipboard.writeText(value); setStatus(doc, tr('Скопировано')); }
      catch (_) { setStatus(doc, tr('Не удалось скопировать')); }
    };
  }
  const nativeWindow = location.pathname === '/task-pane' ? window.parent : window;

  function save(doc, data, name) {
    const handler = nativeWindow.webkit?.messageHandlers?.reportFileSave;
    if (handler) {
      const id = crypto.randomUUID();
      nativeSaves.set(id, doc);
      handler.postMessage({id, name, data:data || ''});
      return;
    }
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(data || ''), ch => ch.charCodeAt(0))], {type:'application/octet-stream'}));
    const a = make('a'); a.download = name; a.href = url;
    panel.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function saved(id, result) {
    const doc = nativeSaves.get(id);
    nativeSaves.delete(id);
    if (!doc || result === 'cancelled') return;
    setStatus(doc, tr(result === 'saved' ? 'Файл сохранён' : 'Не удалось сохранить файл'));
  }

  async function open(ref, source, separate = false, opener) {
    if (location.pathname === '/task-pane' && window.parent !== window) {
      return window.parent.taskFiles.open(ref, source, separate, window.frameElement);
    }
    if (separate) {
      const popup = nativeWindow.webkit?.messageHandlers?.reportFileWindow ? undefined : createPreviewWindow();
      let shown = false;
      try {
        if (popup !== null) {
          const file = await source.request(ref, 'preview');
          if (file.format && !popup?.closed) { openSeparate({ref, file}, popup); shown = true; return; }
          return openTab(ref, source, opener, file);
        }
      } catch (error) {
        return openTab(ref, source, opener, undefined, error);
      } finally {
        // A populated preview must stay open after the file request returns.
        if (popup && !shown) popup.close();
      }
    }
    return openTab(ref, source, opener);
  }

  async function openTab(ref, source, opener, loaded, failure) {
    if (!panel) setup();
    const key = JSON.stringify([source.scope, source.remote, ref.path]);
    const existing = documents.find(doc => doc.key === key);
    const doc = existing || addTab(ref, source, key);
    if (opener) doc.opener = opener;
    if (ref.line && ref.line !== doc.ref.line) {
      doc.ref = ref;
      doc.scroll = 0;
    }
    if (!existing) doc.message = tr('Открываем файл…');
    show(doc);
    doc.button.focus({preventScroll:true});
    if (existing) return;
    try {
      if (failure) throw failure;
      doc.file = loaded || await source.request(ref, 'preview');
      doc.message = !doc.file.format ? tr(doc.file.can_save ? 'Этот формат нельзя прочитать в окне.' : 'Файл слишком большой для просмотра.') : '';
    } catch (error) {
      doc.message = source.remote && error.fileMissing
        ? tr('Файла нет в локальной папке проекта. Он может быть на компьютере «{computer}».').replace('{computer}', () => source.remote)
        : error.message;
    }
    if (doc === active) render(doc, true);
  }

  function show(doc) {
    if (active && active !== doc) active.scroll = body.scrollTop;
    active = doc;
    syncDock();
    for (const item of documents) {
      item.tab.toggleAttribute('data-active', item === doc);
      item.button.setAttribute('aria-selected', String(item === doc));
    }
    body.setAttribute('aria-labelledby', doc.button.id);
    render(doc, !doc.scroll);
  }

  function createPreviewWindow() {
    const popup = window.open('', '_blank', 'popup,resizable,width=860,height=680');
    if (popup) popup.opener = null;
    return popup;
  }

  function openSeparate(doc, previewWindow) {
    const {file, ref} = doc;
    const handler = nativeWindow.webkit?.messageHandlers?.reportFileWindow;
    if (handler) {
      handler.postMessage({name:file.name || ref.name, text:file.text || '', line:ref.line});
      return;
    }
    const popup = previewWindow === undefined ? createPreviewWindow() : previewWindow;
    if (!popup) { setStatus(doc, tr('Не удалось открыть отдельное окно')); return; }
    const preview = popup.document;
    preview.title = file.name || ref.name;
    const theme = getComputedStyle(document.getElementById('am-concept'));
    preview.documentElement.style.colorScheme = theme.colorScheme;
    const pre = preview.createElement('pre');
    pre.style.whiteSpace = 'pre-wrap';
    pre.style.overflowWrap = 'anywhere';
    pre.style.fontFamily = theme.getPropertyValue('--am-mono');
    pre.style.fontSize = theme.getPropertyValue('--am-text-m');
    pre.style.lineHeight = '1.5';
    pre.style.margin = theme.getPropertyValue('--am-space-6');
    const text = file.text || '';
    const lines = ref.line ? text.split('\n') : [];
    const target = ref.line <= lines.length ? lines[ref.line - 1] : undefined;
    if (target !== undefined) {
      const marker = preview.createElement('mark');
      marker.textContent = target;
      pre.append(lines.slice(0,ref.line - 1).join('\n') + (ref.line > 1 ? '\n' : ''), marker, '\n' + lines.slice(ref.line).join('\n'));
      preview.body.append(pre);
      marker.scrollIntoView({block:'center'});
    } else {
      pre.textContent = text;
      preview.body.append(pre);
    }
  }

  function render(doc, revealLine) {
    const {ref, source, file} = doc;
    const path = file?.path || ref.path;
    doc.button.title = path;
    status.textContent = doc.message || (file?.local_copy ? tr('Локальная копия проекта') : '');
    body.replaceChildren(status);
    actions.replaceChildren();
    action('Копировать путь', 'copyPath', copy(doc, path));
    if (!file) return;
    if (file.format === 'markdown') {
      action(doc.raw ? 'Показать Markdown' : 'Показать исходный текст', 'source', () => {
        doc.raw = !doc.raw;
        doc.scroll = 0;
        render(doc, true);
      });
    }
    if (file.format) {
      action('Открыть в отдельном окне', 'window', () => openSeparate(doc));
      action('Копировать содержимое файла', 'copy', copy(doc, file.text || ''));
    }
    const run = (verb, label, icon, then) => {
      const button = action(label, icon, async () => {
        button.disabled = true;
        try {
          const result = await source.request(ref, verb);
          then?.(result);
        } catch (error) { setStatus(doc, error.message); }
        finally { button.disabled = false; }
      });
    };
    if (file.can_save) run('download', 'Сохранить как…', 'download', value => save(doc, value.data, value.name));
    if (file.can_edit) run('edit', 'Открыть в текстовом редакторе', 'edit');
    if (file.can_reveal) run('reveal', 'Показать в папке', 'folder');
    const directory = ref.path.slice(0, Math.max(ref.path.lastIndexOf('/'), ref.path.lastIndexOf('\\')) + 1);
    const target = file.format === 'markdown' && !doc.raw ? markdown(body, file.text || '', {...source, directory}, ref.line)
      : file.format ? plain(body, file.text || '', ref.line) : null;
    if (target) target.classList.add('am-file-target');
    body.scrollTop = doc.scroll;
    if (target && revealLine) body.scrollTop = target.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight / 2;
  }
  function link(label, path, source) {
    const name = path.split(slash).pop();
    return name ? fileButton(label, reference(path) || {path, name, line:0}, source) : document.createTextNode(label);
  }
  return {paragraph, link, open, showChat, syncDock, saved, reportFileList};
})();

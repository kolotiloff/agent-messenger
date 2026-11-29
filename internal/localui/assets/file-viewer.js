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
  const pictureName = /\.(?:jpe?g|png|gif|webp)$/i;
  const htmlName = /\.html?$/i;
  const htmlPreviewKeys = new WeakMap();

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
    link.addEventListener('contextmenu', event => {
      event.preventDefault();
      showLinkMenu(ref, source, link, event.clientX, event.clientY);
    });
    if (htmlName.test(ref.name)) return htmlPreviewControls(link, ref, () => source.request(ref, 'preview'), ref.path,
      () => open(ref, source, false, undefined, true));
    link.addEventListener('click', () => open(ref, source));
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
        node = make('div', undefined, 'am-file-table-scroll');
        const table = make('table', undefined, 'am-file-table');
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
        table.append(head, rows);
        node.append(table);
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

  const codeKeywords = /\b(?:abstract|as|async|await|base|bool|boolean|break|byte|case|catch|char|class|const|continue|def|defer|default|del|do|double|dynamic|else|elseif|enum|except|export|extends|extern|false|final|finally|float|for|foreach|from|func|function|global|go|if|implements|import|in|int|interface|internal|is|let|long|namespace|new|nil|None|null|override|package|param|pass|private|protected|public|raise|readonly|ref|return|sealed|select|short|static|string|struct|super|switch|this|throw|throws|trait|true|try|type|typeof|undefined|unsafe|using|var|virtual|void|when|where|while|with|yield)\b/;
  const slashComments = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/;
  const hashComments = /#[^\n]*/;
  const codeSyntax = [
    {files:/\.(?:cs|js|jsx|mjs|cjs|ts|tsx|go|c|h|cc|cpp|hpp|java|kt|swift|rs)$/, comments:slashComments, strings:/@"(?:""|[^"])*"|\x60(?:\\[\s\S]|[^\\\x60])*\x60/},
    {files:/\.(?:py|pyw)$/, comments:hashComments, strings:/"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)/},
    {files:/\.(?:sh|bash|zsh)$/, comments:hashComments, variables:/\$\{[^}\n]*\}|\$[\w?#!@*]+/},
    {files:/\.(?:ps1|psm1|psd1)$/, comments:/<#[\s\S]*?(?:#>|$)|#[^\n]*/, variables:/\$\{[^}\n]*\}|\$[\w:]+/, strings:/"(?:\x60[\s\S]|[^"\x60])*"|'(?:''|[^'])*'/, ignoreCase:true},
    {files:/\.jsonc?$/, comments:slashComments, keywords:/\b(?:true|false|null)\b/},
  ];
  const codeString = /"(?:\\[^\n]|[^"\\\n])*"|'(?:\\[^\n]|[^'\\\n])*'/;
  const codeNumber = /\b(?:0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)\b/;

  function appendCode(text, name, append) {
    const syntax = codeSyntax.find(item => item.files.test(name.toLowerCase()));
    if (!syntax) { append(text, 0); return; }
    const rules = [
      ['comment', syntax.comments], ['literal', syntax.strings], ['literal', codeString],
      ['variable', syntax.variables], ['number', codeNumber], ['name', syntax.keywords || codeKeywords],
    ].filter(([,pattern]) => pattern);
    const tokens = new RegExp(rules.map(([,pattern]) => '(' + pattern.source + ')').join('|'), syntax.ignoreCase ? 'gi' : 'g');
    let offset = 0;
    for (const match of text.matchAll(tokens)) {
      if (offset < match.index) append(text.slice(offset, match.index), offset);
      const index = match.slice(1).findIndex(value => value !== undefined);
      append(match[0], match.index, rules[index][0]);
      offset = match.index + match[0].length;
    }
    if (offset < text.length) append(text.slice(offset), offset);
  }

  function plain(parent, text, targetLine, name) {
    const pre = make('pre', undefined, 'am-file-plain');
    let start, end, target;
    if (targetLine > 0) {
      const lines = text.split('\n');
      if (targetLine <= lines.length) {
        start = lines.slice(0, targetLine - 1).reduce((length, line) => length + line.length + 1, 0);
        end = start + lines[targetLine - 1].length;
        target = make('span');
      }
    }
    const append = (node, value, style) => {
      if (value) node.append(style ? make('span', value, 'am-syntax-' + style) : value);
    };
    appendCode(text, name, (value, offset, style) => {
      if (!target || offset + value.length <= start) { append(pre, value, style); return; }
      if (offset >= end) {
        if (!target.parentNode) pre.append(target);
        append(pre, value, style);
        return;
      }
      const from = Math.max(0, start - offset), to = end - offset;
      append(pre, value.slice(0, from), style);
      if (!target.parentNode) pre.append(target);
      append(target, value.slice(from, to), style);
      append(pre, value.slice(to), style);
    });
    if (target && !target.parentNode) pre.append(target);
    parent.append(pre);
    return target;
  }

  let layout, reader, actions, linkMenu, dragged, menuButton;
  const groups = new Set();
  const documents = [];
  const nativeSaves = new Map();

  function moveMenuFocus(event) {
    const direction = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!direction) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll('button:enabled')];
    const at = items.indexOf(document.activeElement);
    items[(at + direction + items.length) % items.length]?.focus();
  }

  function setup() {
    layout = document.getElementById('task-layout') || document.getElementById('am-concept');
    actions = make('div', undefined, 'am-select-menu am-context-menu am-file-actions');
    actions.id = 'am-file-actions';
    actions.setAttribute('role', 'menu');
    actions.setAttribute('popover', 'auto');
    document.getElementById('am-concept').append(actions);
    actions.addEventListener('beforetoggle', event => {
      const open = event.newState === 'open';
      menuButton?.setAttribute('aria-expanded', String(open));
      if (open) requestAnimationFrame(() => {
        if (!actions.matches(':popover-open') || !menuButton) return;
        const anchor = menuButton.getBoundingClientRect();
        actions.style.left = Math.max(0, anchor.right - actions.offsetWidth) + 'px';
        actions.style.top = anchor.bottom + 'px';
        actions.firstElementChild?.focus({preventScroll:true});
      });
    });
    actions.addEventListener('keydown', moveMenuFocus);
    reader = createGroup();
    reader.panel.prepend(reader.header);
    layout.append(reader.panel);
  }

  function createGroup(anchor, cell) {
    const panel = make('section', undefined, 'am-file-viewer');
    panel.setAttribute('aria-label', tr('Содержимое файла'));
    const tabs = make('div', undefined, 'am-pane-strip am-file-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', tr('Открытые файлы'));
    const header = make('div', undefined, 'am-pane-header am-file-header');
    const group = {anchor, cell, header, panel, tabs, files:[], active:null};
    const actionButton = make('button', '⋯', 'am-icon-btn am-chrome-icon am-file-menu-button');
    actionButton.type = 'button';
    actionButton.title = tr('Действия с файлом');
    actionButton.setAttribute('aria-label', actionButton.title);
    actionButton.setAttribute('aria-expanded', 'false');
    actionButton.setAttribute('aria-haspopup', 'menu');
    actionButton.setAttribute('popovertarget', actions.id);
    actionButton.onclick = () => {
      if (actions.matches(':popover-open') && menuButton !== actionButton) actions.hidePopover();
      menuButton = actionButton;
      renderActions(group.active);
    };
    const expandButton = window.messengerPaneExpandButton?.(() => {
      if (!group.active || header.hidden) return null;
      return cell || (anchor ? anchor.closest('.am-pane-cell') || layout.querySelector(':scope > .am-chat') : panel);
    });
    group.actionButton = actionButton;
    header.append(tabs);
    if (expandButton) header.append(expandButton);
    header.append(actionButton);
    groups.add(group);
    return group;
  }

  function syncGroup(group) {
    const {anchor, cell, header, panel, active, files} = group;
    const content = anchor && window.messengerFileContent?.(anchor);
    if (group.covered && group.covered !== content) group.covered.removeAttribute('data-covered-by-file');
    group.covered = content || null;
    if (anchor && !content) {
      if (!anchor.isConnected) for (const doc of [...files]) move(doc, reader);
      else { header.hidden = true; panel.hidden = true; }
      return;
    }
    if (content) {
      if (anchor.nextElementSibling !== header) anchor.after(header);
      if (content.nextElementSibling !== panel) content.after(panel);
      content.toggleAttribute('data-covered-by-file', !!active);
      window.messengerFileSelection?.(anchor, !!active);
    }
    header.toggleAttribute('data-docked', !!anchor);
    header.hidden = !files.length;
    panel.hidden = !active;
    group.actionButton.hidden = !active;
    if (group === reader) layout.toggleAttribute('data-file-active', !!active);
    if (!files.length && group !== reader) {
      header.remove();
      panel.remove();
      groups.delete(group);
      if (cell) window.messengerCloseFilePane?.(cell);
    }
  }

  function syncDock() {
    for (const group of [...groups]) syncGroup(group);
  }

  function setActive(group, doc) {
    group.active = doc;
    for (const file of group.files) {
      file.tab.toggleAttribute('data-active', file === doc);
      file.button.setAttribute('aria-selected', String(file === doc));
      file.body.hidden = file !== doc;
    }
    if (actions.matches(':popover-open')) actions.hidePopover();
    syncGroup(group);
    window.messengerSyncPaneExpansion?.();
  }

  function restoreReader() {
    for (const group of [...groups]) {
      if (group.cell) for (const doc of [...group.files]) move(doc, reader);
    }
  }

  function showChat(anchor) {
    const group = [...groups].find(item => item.anchor === anchor);
    if (group?.active) setActive(group, null);
  }

  function detach(doc) {
    const group = doc.group;
    const index = group.files.indexOf(doc);
    group.files.splice(index, 1);
    doc.tab.remove();
    doc.body.remove();
    return group.active === doc ? group.files[index] || group.files[index - 1] || null : group.active;
  }

  function move(doc, group) {
    if (doc.group !== group) {
      const scroll = doc.body.scrollTop;
      const previous = doc.group;
      const next = previous && detach(doc);
      group.files.push(doc);
      doc.group = group;
      group.tabs.append(doc.tab);
      group.panel.append(doc.body);
      setActive(group, doc);
      // Closing the empty source can synchronously lay out all file groups.
      // The destination must already contain the file when that happens.
      if (previous) setActive(previous, next);
      doc.body.scrollTop = scroll;
    } else setActive(group, doc);
    doc.button.focus({preventScroll:true});
  }

  function dropOnTab(doc, anchor) {
    const group = [...groups].find(item => item.anchor === anchor) || createGroup(anchor);
    move(doc, group);
  }

  function dropInPane(doc, cell, header) {
    const group = createGroup(null, cell);
    header.append(group.header);
    cell.append(group.panel);
    move(doc, group);
  }

  function closeTab(doc) {
    documents.splice(documents.indexOf(doc), 1);
    const group = doc.group;
    const wasActive = group.active === doc;
    const next = detach(doc);
    setActive(group, next);
    if (!wasActive) return;
    const opener = doc.opener?.isConnected ? doc.opener : layout.querySelector('[role=tab][aria-selected=true], #thread');
    (next?.button || opener)?.focus({preventScroll:true});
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
    const body = make('div', undefined, 'am-dialog-body am-file-content');
    body.id = 'am-file-content-' + crypto.randomUUID();
    body.tabIndex = 0;
    body.setAttribute('role', 'tabpanel');
    body.setAttribute('aria-labelledby', button.id);
    button.setAttribute('aria-controls', body.id);
    const status = make('p', undefined, 'am-file-status am-muted');
    status.setAttribute('role', 'status');
    const close = make('button', undefined, 'am-icon-btn am-close-x');
    close.type = 'button';
    close.setAttribute('aria-label', tr('Закрыть'));
    close.title = tr('Закрыть') + ' ' + ref.name;
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    const doc = {ref, source, key, tab, button, body, status, opener:document.activeElement};
    tab.draggable = true;
    tab.ondragstart = event => {
      dragged = doc;
      layout.classList.add('am-pane-dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', doc.ref.name);
    };
    tab.ondragend = finishDrag;
    button.onclick = () => setActive(doc.group, doc);
    button.onkeydown = event => {
      if (event.key === 'Delete') { event.preventDefault(); closeTab(doc); return; }
      const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!offset) return;
      event.preventDefault();
      const {group} = doc;
      const next = group.files[(group.files.indexOf(doc) + offset + group.files.length) % group.files.length];
      setActive(group, next);
      next.button.focus();
    };
    close.onclick = () => closeTab(doc);
    tab.append(button, close);
    documents.push(doc);
    return doc;
  }

  function finishDrag() {
    if (!dragged) return;
    dragged = null;
    layout.classList.remove('am-pane-dragging');
    window.messengerFinishFileDrag?.();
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
      ...(source ? [
        item('Открыть файл', () => open(ref, source, false, undefined, htmlName.test(ref.name))),
        item('Открыть в отдельном окне', () => open(ref, source, true)),
      ] : []),
      item('Копировать путь', () => { void navigator.clipboard.writeText(ref.path).catch(() => {}); }),
    );
    linkMenu.showPopover();
    linkMenu.style.left = Math.max(0, Math.min(x, innerWidth - linkMenu.offsetWidth)) + 'px';
    linkMenu.style.top = Math.max(0, Math.min(y, innerHeight - linkMenu.offsetHeight)) + 'px';
    linkMenu.firstElementChild.focus({preventScroll:true});
  }

  const actionIcons = {
    more:'M5 12h.01M12 12h.01M19 12h.01',
    source:'m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18',
    copyPath:'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
    window:'M14 4h6v6M20 4l-9 9M11 5H5v14h14v-6',
    copy:'M8 8h12v12H8zM16 8V4H4v12h4',
    download:'M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4',
    edit:'M4 20l5-1 11-11-4-4L5 15zM13 7l4 4',
    folder:'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  };

  function actionGlyph(icon) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', actionIcons[icon]);
    svg.append(path);
    return svg;
  }
  function action(label, icon, listener) {
    const button = make('button', undefined, 'am-select-option');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    const caption = make('span', tr(label), 'am-select-value');
    caption.title = caption.textContent;
    button.append(actionGlyph(icon), caption);
    button.addEventListener('click', () => {
      actions.hidePopover();
      menuButton?.focus({preventScroll:true});
      listener();
    });
    actions.append(button);
    return button;
  }
  function setStatus(doc, message) {
    doc.message = message;
    doc.status.textContent = message;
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
    doc.group.panel.append(a);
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

  function showPicture(file, ref) {
    const bytes = Uint8Array.from(atob(file.data), ch => ch.charCodeAt(0));
    const blob = new Blob([bytes], {type:file.media_type});
    window.messengerOpenPicture([{name:file.name || ref.name, blob}], 0);
  }

  async function open(ref, source, separate = false, opener, showHTML = false) {
    if (location.pathname === '/task-pane' && window.parent !== window) {
      return window.parent.taskFiles.open(ref, source, separate, window.frameElement, showHTML);
    }
    if (pictureName.test(ref.name)) {
      let file;
      try {
        file = await source.request(ref, 'preview');
        if (file.format === 'image') { showPicture(file, ref); return; }
      } catch (error) {
        return openTab(ref, source, opener, undefined, error);
      }
      return openTab(ref, source, opener, file);
    }
    if (separate) {
      const popup = nativeWindow.webkit?.messageHandlers?.reportFileWindow ? undefined : createPreviewWindow();
      let shown = false;
      try {
        if (popup !== null || htmlName.test(ref.name)) {
          const file = await source.request(ref, 'preview');
          if (file.format === 'image') { showPicture(file, ref); return; }
          if (file.format && popup !== null && !popup?.closed) {
            openSeparate({ref, file}, popup);
            shown = true;
            return;
          }
          return openTab(ref, source, opener, file, undefined, file.format === 'html');
        }
      } catch (error) {
        return openTab(ref, source, opener, undefined, error);
      } finally {
        // A populated preview must stay open after the file request returns.
        if (popup && !shown) popup.close();
      }
    }
    return openTab(ref, source, opener, undefined, undefined, showHTML);
  }

  async function openTab(ref, source, opener, loaded, failure, htmlPreview = false) {
    if (!reader) setup();
    const key = JSON.stringify([source.scope, source.remote, ref.path]);
    const existing = documents.find(doc => doc.key === key);
    const doc = existing || addTab(ref, source, key);
    if (htmlPreview) doc.htmlPreview = true;
    if (opener) doc.opener = opener;
    if (ref.line && ref.line !== doc.ref.line) {
      doc.ref = ref;
      doc.body.scrollTop = 0;
    }
    if (!existing) doc.message = tr('Открываем файл…');
    move(doc, doc.group || reader);
    if (existing) { render(doc, !!ref.line); return; }
    render(doc, false);
    try {
      if (failure) throw failure;
      doc.file = loaded || await source.request(ref, 'preview');
      if (!documents.includes(doc)) return;
      if (doc.file.format === 'image') {
        showPicture(doc.file, ref);
        closeTab(doc);
        return;
      }
      doc.message = !doc.file.format ? tr(doc.file.can_save ? 'Этот формат нельзя прочитать в окне.' : 'Файл слишком большой для просмотра.') : '';
    } catch (error) {
      doc.message = source.remote && error.fileMissing
        ? tr('Файла нет в локальной папке проекта. Он может быть на компьютере «{computer}».').replace('{computer}', () => source.remote)
        : error.message;
    }
    render(doc, true);
  }

  function createPreviewWindow() {
    const popup = window.open('', '_blank', 'popup,resizable,width=860,height=680');
    if (popup) popup.opener = null;
    return popup;
  }

  function htmlPreviewFrame(preview, name, text, measure = false) {
    // The trusted shell has its own resource policy. Only its opaque, sandboxed
    // child receives project HTML, and the child cannot access the shell.
    const frame = preview.createElement('iframe');
    frame.title = name;
    frame.src = '/html-preview';
    frame.addEventListener('load', () => {
      const content = frame.contentDocument?.querySelector('iframe');
      if (content) {
        content.title = name;
        if (measure) {
          const shell = frame.contentWindow;
          shell.addEventListener('message', event => {
            const height = event.data?.kotelPreviewHeight;
            if (event.source !== content.contentWindow || !Number.isFinite(height) || height <= 0) return;
            frame.style.blockSize = `clamp(var(--am-control), ${Math.ceil(Math.min(1024, height))}px, 32rem)`;
          });
          // The opaque document can report its size without access to Kotel.
          const observer = `<script>addEventListener('DOMContentLoaded', () => {
            const body = document.body;
            if (!body) return;
            const resize = () => parent.postMessage({kotelPreviewHeight:
              body.offsetTop + Math.max(body.offsetHeight, body.scrollHeight) + (parseFloat(getComputedStyle(body).marginBottom) || 0)}, '*');
            new ResizeObserver(resize).observe(body);
            addEventListener('load', resize);
            resize();
          }, {once:true});</script>`;
          const doctype = text.match(/^\s*<!doctype[^>]*>/i)?.[0] || '';
          content.srcdoc = doctype + observer + text.slice(doctype.length);
          return;
        }
        content.srcdoc = text;
      }
    });
    return frame;
  }

  function htmlPreviewControls(trigger, ref, load, key, openInReader) {
    const wrapper = make('span', undefined, 'am-html-preview');
    const panel = make('span', undefined, 'am-html-preview-panel');
    const actions = make('span', undefined, 'am-html-preview-actions');
    const expand = make('button', tr('Открыть в отдельном окне'));
    const status = make('span');
    status.setAttribute('role', 'status');
    expand.type = 'button';
    expand.disabled = true;
    if (openInReader) {
      const readerButton = make('button', tr('Открыть в панели файлов'));
      readerButton.type = 'button';
      readerButton.addEventListener('click', openInReader);
      actions.append(readerButton);
    }
    actions.append(expand);
    panel.append(actions, status);
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    wrapper.append(trigger, panel);
    htmlPreviewKeys.set(wrapper, key);
    let file;
    expand.addEventListener('click', () => openSeparate({ref, file, status}));
    trigger.addEventListener('click', async () => {
      panel.hidden = !panel.hidden;
      trigger.setAttribute('aria-expanded', String(!panel.hidden));
      if (panel.hidden || file || status.textContent === tr('Открываем файл…')) return;
      status.textContent = tr('Открываем файл…');
      try {
        const loaded = await load();
        if (loaded.format !== 'html') {
          status.textContent = tr('Этот формат нельзя прочитать в окне.');
          return;
        }
        file = loaded;
        panel.append(htmlPreviewFrame(document, file.name || ref.name, file.html || file.text || ''));
        status.textContent = '';
        expand.disabled = false;
      } catch (error) {
        status.textContent = error.message;
      }
    });
    return wrapper;
  }

  const htmlMenuTriggers = new WeakMap();
  let openHTMLMenu;
  function positionHTMLMenu(menu) {
    window.messengerPositionPopover(menu, htmlMenuTriggers.get(menu), null, true);
  }

  window.addEventListener('resize', () => {
    if (openHTMLMenu?.matches(':popover-open')) positionHTMLMenu(openHTMLMenu);
  });
  function followHTMLMenuScroll(event) {
    const menu = openHTMLMenu;
    if (!menu) return;
    if (!menu.isConnected) {
      openHTMLMenu = null;
    } else if (!menu.contains(event.target) && menu.matches(':popover-open')) {
      if (event.type === 'wheel') menu.hidePopover();
      else positionHTMLMenu(menu);
    }
  }
  document.addEventListener('scroll', followHTMLMenuScroll, true);
  document.addEventListener('wheel', followHTMLMenuScroll, {capture:true, passive:true});

  function htmlSnippet(text) {
    const title = document.createElement('textarea');
    title.innerHTML = text.match(/<title\b[^>]*>([^<]*)<\/title\s*>/i)?.[1] || '';
    const ref = {name:title.value.trim().replace(/\s+/g, ' ').slice(0, 120) || 'HTML', line:0};
    const card = make('section', undefined, 'am-html-preview am-html-snippet');
    const header = make('header', undefined, 'am-html-snippet-header');
    const controls = make('div', undefined, 'am-html-snippet-controls');
    const iconButton = (label, icon) => {
      const button = make('button', undefined, 'am-icon-btn am-chrome-icon');
      button.type = 'button';
      button.title = tr(label);
      button.setAttribute('aria-label', button.title);
      button.append(actionGlyph(icon));
      return button;
    };
    const toggle = iconButton('Показать код', 'source');
    toggle.setAttribute('aria-pressed', 'false');
    const more = iconButton('Действия с HTML', 'more');
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    const menu = make('div', undefined, 'am-select-menu am-context-menu am-html-snippet-menu');
    menu.setAttribute('popover', 'auto');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', more.title);
    htmlMenuTriggers.set(menu, more);
    more.popoverTargetElement = menu;
    const status = make('div', undefined, 'am-muted am-html-snippet-status');
    status.setAttribute('role', 'status');
    const doc = {ref, file:{format:'html', text}, status};
    const menuAction = (label, icon, handler) => {
      const button = make('button', undefined, 'am-select-option');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      const caption = make('span', tr(label), 'am-select-value');
      caption.title = caption.textContent;
      button.append(actionGlyph(icon), caption);
      button.addEventListener('click', () => {
        menu.hidePopover();
        more.focus({preventScroll:true});
        handler();
      });
      menu.append(button);
    };
    menuAction('Скопировать HTML', 'copy', copy(doc, text));
    menuAction('Открыть в отдельном окне', 'window', () => openSeparate(doc));
    let menuVersion = 0;
    menu.addEventListener('beforetoggle', event => {
      const version = ++menuVersion;
      const open = event.newState === 'open';
      more.setAttribute('aria-expanded', String(open));
      if (open) {
        openHTMLMenu = menu;
        requestAnimationFrame(() => {
          if (version !== menuVersion || !menu.matches(':popover-open')) return;
          positionHTMLMenu(menu);
          menu.firstElementChild.focus({preventScroll:true});
        });
      } else if (openHTMLMenu === menu) {
        openHTMLMenu = null;
      }
    });
    // WebKit moves focus out on mouse-down even when the click targets a menu
    // button. Let the native popover dismiss outside clicks and track Tab here.
    menu.addEventListener('keydown', event => {
      if (event.key === 'Tab') {
        const version = menuVersion;
        requestAnimationFrame(() => {
          if (version === menuVersion && (!document.hasFocus() || !menu.contains(document.activeElement))) {
            menu.hidePopover();
          }
        });
        return;
      }
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault();
        menu.hidePopover();
        more.focus({preventScroll:true});
        return;
      }
      moveMenuFocus(event);
    });
    const frame = htmlPreviewFrame(document, ref.name, text, true);
    frame.loading = 'lazy';
    const source = make('pre', undefined, 'am-code-block');
    source.append(make('code', text));
    source.hidden = true;
    toggle.addEventListener('click', () => {
      const show = source.hidden;
      source.hidden = !show;
      frame.hidden = show;
      toggle.title = tr(show ? 'Показать предпросмотр' : 'Показать код');
      toggle.setAttribute('aria-label', toggle.title);
      toggle.setAttribute('aria-pressed', String(show));
    });
    controls.append(toggle, more, menu);
    header.append(make('span', ref.name), controls);
    card.append(header, frame, source, status);
    htmlPreviewKeys.set(card, text);
    return card;
  }

  function sameHTMLPreviewContent(previous, next) {
    const previews = node => node.matches('.am-html-preview') ? [node] : [...node.querySelectorAll('.am-html-preview')];
    const current = previews(previous), upcoming = previews(next);
    if (!current.length || current.length !== upcoming.length ||
        current.some((node, index) => htmlPreviewKeys.get(node) !== htmlPreviewKeys.get(upcoming[index]))) return false;
    const normalized = node => {
      const copy = node.cloneNode(true);
      for (const preview of previews(copy)) {
        if (preview.classList.contains('am-html-snippet')) { preview.replaceChildren(); continue; }
        preview.firstElementChild.removeAttribute('aria-expanded');
        preview.lastElementChild.remove();
      }
      return copy;
    };
    return normalized(previous).isEqualNode(normalized(next));
  }

  function openSeparate(doc, previewWindow) {
    if (location.pathname === '/task-pane' && window.parent !== window) {
      return window.parent.taskFiles.openSeparate(doc, previewWindow);
    }
    const {file, ref} = doc;
    const handler = nativeWindow.webkit?.messageHandlers?.reportFileWindow;
    if (handler) {
      const payload = {name:file.name || ref.name, text:file.text || '', line:ref.line};
      if (file.format === 'html') {
        payload.format = 'html';
        payload.text = file.html || payload.text;
      }
      handler.postMessage(payload);
      return;
    }
    const popup = previewWindow === undefined ? createPreviewWindow() : previewWindow;
    if (!popup) { setStatus(doc, tr('Не удалось открыть отдельное окно')); return; }
    const preview = popup.document;
    preview.title = file.name || ref.name;
    if (file.format === 'html') {
      const frame = htmlPreviewFrame(preview, preview.title, file.html || file.text || '');
      frame.style.cssText = 'position:fixed; inset:0; width:100%; height:100%; border:0';
      preview.body.replaceChildren(frame);
      return;
    }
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

  function renderActions(doc) {
    const {ref, source, file} = doc;
    const path = file?.path || ref.path;
    actions.replaceChildren();
    if (doc.group !== reader) action('Переместить в правую колонку', 'window', () => move(doc, reader));
    action('Копировать путь', 'copyPath', copy(doc, path));
    if (!file) return;
    if (file.format === 'markdown') {
      action(doc.raw ? 'Показать Markdown' : 'Показать исходный текст', 'source', () => {
        doc.raw = !doc.raw;
        doc.body.scrollTop = 0;
        render(doc, true);
      });
    }
    if (file.format === 'html') {
      action(doc.htmlPreview ? 'Показать исходный текст' : 'Показать HTML', 'source', () => {
        doc.htmlPreview = !doc.htmlPreview;
        render(doc, true);
        renderActions(doc);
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
  }

  function render(doc, revealLine) {
    const {ref, source, file, body, status} = doc;
    const scroll = body.scrollTop;
    doc.button.title = file?.path || ref.path;
    status.textContent = doc.message || (file?.local_copy ? tr('Локальная копия проекта') : '');
    if (file?.format === 'html' && doc.htmlPreview) {
      if (!doc.htmlFrame) {
        doc.htmlFrame = htmlPreviewFrame(document, file.name || ref.name, file.html || file.text || '');
        doc.htmlFrame.className = 'am-file-html-preview';
      }
      if (doc.htmlFrame.parentElement !== body) body.replaceChildren(status, doc.htmlFrame);
      return;
    }
    body.replaceChildren(status);
    if (!file) return;
    const directory = ref.path.slice(0, Math.max(ref.path.lastIndexOf('/'), ref.path.lastIndexOf('\\')) + 1);
    const target = file.format === 'markdown' && !doc.raw ? markdown(body, file.text || '', {...source, directory}, ref.line)
      : file.format ? plain(body, file.text || '', ref.line, file.name || ref.name) : null;
    if (target) target.classList.add('am-file-target');
    body.scrollTop = scroll;
    if (target && revealLine) body.scrollTop = target.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight / 2;
  }
  function link(label, path, source) {
    const name = path.split(slash).pop();
    return name ? fileButton(label, reference(path) || {path, name, line:0}, source) : document.createTextNode(label);
  }
  function pathMenu(event, target) {
    event.preventDefault();
    showLinkMenu({path:target.title}, null, target, event.clientX, event.clientY);
  }
  return {paragraph, link, pathMenu, open, openSeparate, htmlSnippet, sameHTMLPreviewContent, showChat, syncDock, saved, reportFileList, dropInPane, dropOnTab, finishDrag, restoreReader, dragged:() => dragged};
})();

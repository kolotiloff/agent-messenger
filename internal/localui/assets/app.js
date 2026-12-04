'use strict';
(() => {
  const root = document.getElementById('am-concept');
  const paneLocation=location.pathname==='/task-pane'?new URLSearchParams(location.search):null;
  const paneHost=paneLocation&&window.parent!==window?window.parent:null;
  const detachedChat=!!paneLocation&&!paneHost;
  if(paneLocation)root.classList.add('am-embedded-chat');
  // Post native actions from the main document. Native origins and frame guards stay in force.
  const nativeHandlers=(paneHost||window).webkit?.messageHandlers;
  const hasDesktopSpeech=!!(paneHost||window).createDesktopSpeech;
  let embeddedChatVisible=false;
  const taskSidebarPreview=root.classList.contains('am-task-sidebar-preview');
  // The Mac app and the Windows window draw their own frame and title (D-054).
  if(window.amTransparentWindow)document.body.classList.add('am-transparent-window');
  if(window.webkit?.messageHandlers?.updates||window.amDesktop)document.body.classList.add('am-native');
  const $ = id => root.querySelector('#' + id);
  const tooltip=document.createElement('div');
  tooltip.className='am-button-tooltip';
  tooltip.setAttribute('popover','manual');
  tooltip.setAttribute('aria-hidden','true');
  root.append(tooltip);
  let tooltipAnchor,tooltipTitle,tooltipTimer,lastTooltipAt=-Infinity;
  function activityTooltipCaption(anchor){
    if(anchor?.matches('.am-turn-phase'))return anchor;
    return anchor?.matches('.am-action-label,.am-tool-group-label')
      ?anchor.querySelector('.am-activity-caption'):null;
  }
  function tooltipContent(anchor,caption){
    const title=anchor?.dataset.tooltip??anchor?.getAttribute('title');
    if(caption&&caption.scrollWidth>caption.clientWidth)
      return title?caption.textContent+'\n'+title:caption.textContent;
    return title;
  }
  const tooltipObserver=new MutationObserver(()=>{
    if(!tooltipAnchor?.isConnected||!tooltipAnchor.getClientRects().length||tooltipAnchor.matches('[aria-haspopup][aria-expanded="true"]')){
      hideTooltip();return;
    }
    const caption=activityTooltipCaption(tooltipAnchor);
    const title=tooltipContent(tooltipAnchor,caption);
    if(title===''&&!caption)return;
    tooltipTitle=title;
    if(!title){hideTooltip();return;}
    if(!tooltipAnchor.hasAttribute('data-tooltip'))tooltipAnchor.setAttribute('title','');
    if(tooltip.matches(':popover-open'))showTooltip();
  });
  function hideTooltip(){
    clearTimeout(tooltipTimer);
    tooltipObserver.disconnect();
    if(tooltipAnchor?.getAttribute('title')===''&&tooltipTitle!=null)tooltipAnchor.setAttribute('title',tooltipTitle);
    tooltipAnchor=null;
    tooltipTitle=null;
    if(!tooltip.matches(':popover-open'))return;
    tooltip.hidePopover();
    lastTooltipAt=performance.now();
  }
  function showTooltip(){
    if(!tooltipAnchor?.isConnected||!tooltipAnchor.getClientRects().length||tooltipAnchor.matches('[aria-haspopup][aria-expanded="true"]')){
      hideTooltip();return;
    }
    tooltip.textContent=tooltipTitle;
    if(!tooltip.matches(':popover-open'))tooltip.showPopover();
    const anchor=tooltipAnchor.getBoundingClientRect(),tip=tooltip.getBoundingClientRect();
    const gap=parseFloat(getComputedStyle(tooltip).paddingInlineStart);
    const left=anchor.left+(anchor.width-tip.width)/2;
    tooltip.style.left=Math.max(gap,Math.min(left,innerWidth-tip.width-gap))+'px';
    const top=anchor.top>=tip.height+2*gap?anchor.top-tip.height-gap:anchor.bottom+gap;
    tooltip.style.top=Math.max(gap,Math.min(top,innerHeight-tip.height-gap))+'px';
  }
  function queueTooltip(target,immediate){
    const anchor=target.closest('[data-tooltip],[title]');
    if(anchor===tooltipAnchor){
      if(immediate&&anchor){clearTimeout(tooltipTimer);showTooltip();}
      return;
    }
    hideTooltip();
    const caption=activityTooltipCaption(anchor);
    const title=tooltipContent(anchor,caption);
    if(!title||anchor.matches('iframe,[aria-haspopup][aria-expanded="true"]'))return;
    tooltipAnchor=anchor;
    tooltipTitle=title;
    if(anchor.matches('button,[role=button],[role=tab]')&&!anchor.hasAttribute('aria-label')&&
       !anchor.hasAttribute('aria-labelledby')&&!anchor.textContent.trim()){
      anchor.setAttribute('aria-label',tooltipTitle);
    }
    // An empty title suppresses the system tooltip, including inherited titles.
    if(!anchor.hasAttribute('data-tooltip'))anchor.setAttribute('title','');
    tooltipObserver.observe(anchor,{attributes:true,attributeFilter:['data-tooltip','title','hidden','aria-expanded'],
      childList:caption===anchor});
    if(caption&&caption!==anchor)tooltipObserver.observe(caption,{childList:true});
    for(let parent=anchor.parentElement;parent;parent=parent.parentElement){
      tooltipObserver.observe(parent,{childList:true});
    }
    if(immediate||performance.now()-lastTooltipAt<500)showTooltip();
    else tooltipTimer=setTimeout(showTooltip,250);
  }
  root.addEventListener('pointerover',event=>{
    if(event.pointerType==='mouse')queueTooltip(event.target,false);
  });
  root.addEventListener('pointerout',event=>{
    if(tooltipAnchor?.contains(event.target)&&!tooltipAnchor.contains(event.relatedTarget)&&!tooltipAnchor.matches(':focus-visible')){
      hideTooltip();
    }
  });
  root.addEventListener('focusin',event=>{
    const target=event.target;
    if(target.matches(':focus-visible'))setTimeout(()=>{
      if(document.activeElement===target&&target.matches(':focus-visible'))queueTooltip(target,true);
    },0);
  });
  root.addEventListener('focusout',event=>{
    if(tooltipAnchor?.contains(event.target))hideTooltip();
  });
  root.addEventListener('pointerdown',hideTooltip,true);
  document.addEventListener('keydown',event=>{if(event.key==='Escape')hideTooltip();},true);
  root.addEventListener('scroll',hideTooltip,true);
  window.addEventListener('resize',hideTooltip);
  window.addEventListener('blur',hideTooltip);
  $('task-stop').title=tr('Остановить задачу')+' (Esc)';
  const selectViews = new Map();
  window.messengerDismissSelects=(target=null)=>{
    const invoker=target?.closest('[popovertarget],[aria-controls]');
    for(const menu of root.querySelectorAll('.am-select-menu[popover="auto"]:popover-open')){
      if(menu.contains(target)||invoker?.getAttribute('popovertarget')===menu.id||invoker?.getAttribute('aria-controls')===menu.id)continue;
      menu.hidePopover();
    }
  };
  document.addEventListener('pointerdown',event=>{
    window.messengerDismissSelects(event.target);
    if(paneHost)paneHost.messengerDismissSelects?.();
    else forEachPaneWindow(child=>child.messengerDismissSelects?.());
  },true);
  const computerFilterIcon=['M3 5h9m4 0h5M14 2v6M3 12h3m4 0h11M8 9v6M3 19h10m4 0h4M15 16v6'];
  function syncSelects(){selectViews.forEach(view=>view.sync());}
  // Keep the existing select as the source of truth for delivery guards. The
  // visible list is a top-layer popover, so neither pane clips it or grows.
  function positionPopover(menu,trigger,minWidth,alignEnd=false,preferAbove=false){
    const rect=trigger.getBoundingClientRect(),gap=6,margin=8;
    const availableWidth=innerWidth-2*margin;
    menu.style.maxHeight='none';
    let contentWidth=0;
    if(menu.classList.contains('am-value-menu')){
      menu.style.width='max-content';
      contentWidth=Math.ceil(menu.getBoundingClientRect().width);
    }
    menu.style.width=minWidth==null?'':Math.min(availableWidth,Math.max(rect.width,minWidth,contentWidth))+'px';
    const below=innerHeight-rect.bottom-gap-margin,above=rect.top-gap-margin;
    const upwards=(preferAbove||below<Math.min(300,menu.scrollHeight))&&above>below;
    const maxHeight=menu.classList.contains('am-searchable-select')?460:360;
    menu.style.maxHeight=Math.max(0,Math.min(maxHeight,upwards?above:below))+'px';
    if(contentWidth){
      const scrollBox=menu.querySelector('.am-draft-model-options')||menu;
      const style=getComputedStyle(scrollBox);
      const scrollbar=scrollBox.offsetWidth-scrollBox.clientWidth-parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth);
      if(scrollbar>0)menu.style.width=Math.min(availableWidth,Math.max(rect.width,minWidth,contentWidth+scrollbar))+'px';
    }
    const width=menu.getBoundingClientRect().width,left=alignEnd?rect.right-width:rect.left;
    menu.style.left=Math.max(margin,Math.min(left,innerWidth-width-margin))+'px';
    menu.style.top=upwards?'auto':rect.bottom+gap+'px';
    menu.style.bottom=upwards?innerHeight-rect.top+gap+'px':'auto';
    if(contentWidth){
      for(const label of menu.querySelectorAll('.am-select-option-label')){
        if(label.scrollWidth>label.clientWidth)label.title=label.parentElement.dataset.searchLabelFull;
        else label.removeAttribute('title');
      }
    }
  }
  window.messengerPositionPopover=positionPopover;
  function enhanceSelect(select, searchable=false, iconPaths=null, anchor=null) {
    const trigger=document.createElement('button');trigger.type='button';trigger.className='am-select-trigger';
    const label=select.labels[0]?.textContent||tr(select.getAttribute('aria-label')||'')||tr('Выбор');
    trigger.setAttribute('aria-label',label);trigger.setAttribute('aria-haspopup',searchable?'dialog':'listbox');trigger.setAttribute('aria-expanded','false');
    const value=document.createElement('span');value.className='am-select-value';
    const chevron=document.createElement('span');chevron.className='am-select-chevron';chevron.setAttribute('aria-hidden','true');trigger.append(value,chevron);
    if(iconPaths){
      trigger.classList.add('am-sidebar-picker','am-icon-btn','am-chrome-icon');
      trigger.replaceChildren(svgIcon(iconPaths));
    }
    const menu=document.createElement('div');menu.id=select.id+'-menu';menu.className='am-select-menu am-value-menu';menu.setAttribute('popover','auto');menu.setAttribute('role',searchable?'dialog':'listbox');menu.setAttribute('aria-label',label);menu.tabIndex=-1;
    let search,empty;
    const list=searchable?el('div',undefined,'am-draft-model-options'):menu;
    const grouped=['task-draft-model','answer-model'].includes(select.id);
    const groups=new Map();
    if(searchable){
      menu.classList.add('am-searchable-select');
      const field=el('div',undefined,'am-field am-model-search');
      const searchLabel=tr('Поиск моделей');
      search=el('input');search.type='search';search.placeholder=searchLabel;search.setAttribute('aria-label',searchLabel);
      field.append(svgIcon(['M17 17l4 4M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z']),search);
      list.setAttribute('role','listbox');list.setAttribute('aria-label',label);
      empty=el('p',tr('Модели не найдены'),'am-select-empty am-muted');empty.setAttribute('role','status');
      menu.append(field,list,empty);
      search.addEventListener('input',()=>{
        const query=search.value.trim().toLocaleLowerCase();
        for(const row of options)row.hidden=!row.dataset.searchLabel.includes(query);
        for(const group of groups.values())group.hidden=!group.querySelector('[role=option]:not([hidden])');
        empty.hidden=options.some(row=>!row.hidden);
        list.scrollTop=0;
      });
    }
    // A modal dialog makes outside nodes inert, even top-layer popovers.
    // Keep its menus inside the dialog so pointer and keyboard input reach them.
    // The native light-dismiss algorithm must recognize a second click on its invoker.
    trigger.setAttribute('popovertarget',menu.id);
    trigger.setAttribute('aria-controls',menu.id);select.after(trigger);(select.closest('dialog,[popover]')||root).append(menu);select.hidden=true;
    select.labels[0]?.addEventListener('click',event=>{event.preventDefault();trigger.focus();});
    let options=[],displayedValue,displayedLabel;
    const isOpen=()=>menu.matches(':popover-open');
    function close(restore=false){if(isOpen())menu.hidePopover();trigger.setAttribute('aria-expanded','false');if(restore)trigger.focus();}
    function renderLabel(node,option,provider=''){
      const fullLabel=option?.textContent||tr('Нет данных');
      const prefix=provider?names[provider]+' ':'';
      const label=prefix&&fullLabel.startsWith(prefix)?fullLabel.slice(prefix.length):fullLabel;
      const effort=searchable&&option?.value.match(/\[effort=([a-z]+)\]$/)?.[1];
      node.textContent=label;
      if(effort&&label.toLowerCase().endsWith(' '+effort)){
        node.textContent=label.slice(0,-effort.length);
        node.append(el('span',label.slice(-effort.length),'am-muted'));
      }
    }
    function sync(){
      const option=select.selectedOptions[0];
      const currentValue=option?.value,currentLabel=option?.textContent||tr('Нет данных');
      if(displayedValue!==currentValue||displayedLabel!==currentLabel){
        displayedValue=currentValue;displayedLabel=currentLabel;
        if(option?.dataset.caption){
          value.title=currentLabel;
          trigger.setAttribute('aria-description',currentLabel);
        }else{
          value.removeAttribute('title');
          trigger.removeAttribute('aria-description');
        }
        const provider=grouped&&names[currentValue?.split(':',1)[0]];
        if(provider&&currentLabel.startsWith(provider+' ')){
          value.replaceChildren(el('span',provider,'am-model-trigger-provider'),
            el('span',currentLabel.slice(provider.length),'am-muted'));
        }else if(option?.dataset.caption){
          value.textContent=option.dataset.caption;
        }else renderLabel(value,option);
      }
      if(iconPaths){
        trigger.title=label+': '+value.textContent;
        trigger.setAttribute('aria-label',trigger.title);
        trigger.classList.toggle('am-filter-active',select.id!=='sidebar-group'&&select.selectedIndex>0);
        if(select.id==='agent-filter'){
          const chosen=$('archive-agent-name');
          chosen.hidden=!select.value;
          chosen.textContent=select.value?value.textContent:'';
        }
      }
      trigger.disabled=select.disabled;
      if(select.disabled)close();
    }
    function choose(index){if(select.disabled||select.options[index]?.disabled)return;select.selectedIndex=index;sync();close(true);select.dispatchEvent(new Event('change',{bubbles:true}));}
    function open(keyboard,allowed){
      if(select.disabled||isOpen())return;list.replaceChildren();options=[];groups.clear();
      const indexes=Array.from(select.options,(_,index)=>index).filter(index=>!allowed||allowed.has(select.options[index].value));
      if(grouped){
        const order=Object.keys(names);
        const rank=index=>order.indexOf(select.options[index].value.split(':',1)[0]);
        indexes.sort((left,right)=>rank(left)-rank(right));
      }
      let teamMenuStarted=false;
      indexes.forEach(index=>{
        const option=select.options[index];
        const row=document.createElement('div');row.className='am-select-option';row.setAttribute('role','option');row.setAttribute('aria-selected',String(option.selected));row.tabIndex=-1;
        const provider=grouped?option.value.split(':',1)[0]:'';
        let section=list;
        if(select.id==='task-draft-computer'&&option.dataset.network){
          if(!teamMenuStarted){list.append(el('div',tr('Команда','team'),'am-team-menu-title am-muted'));teamMenuStarted=true;}
          list.append(el('div',option.dataset.network,'am-team-menu-network am-muted'));
          row.classList.add('am-team-target');
          row.setAttribute('aria-label',option.dataset.network+' / '+option.textContent);
        }
        if(provider&&names[provider]){
          section=groups.get(provider);
          if(!section){
            section=el('div',undefined,'am-model-group');section.setAttribute('role','group');
            const header=el('div',undefined,'am-model-group-title');header.id=menu.id+'-'+provider;
            header.append(providerIcon(provider),names[provider]);
            section.setAttribute('aria-labelledby',header.id);section.append(header);
            groups.set(provider,section);list.append(section);
          }
          row.setAttribute('aria-label',option.textContent);
        }
        row.dataset.searchLabel=option.textContent.toLocaleLowerCase();
        row.dataset.searchLabelFull=option.textContent;
        const text=el('span',undefined,'am-select-option-label');renderLabel(text,option,provider);
        if(option.dataset.provider)row.append(providerIcon(option.dataset.provider));
        const check=document.createElement('span');check.className='am-select-check';check.setAttribute('aria-hidden','true');if(option.selected)check.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3.2L13 4.5"/></svg>';row.append(text,check);
        if(option.disabled)row.setAttribute('aria-disabled','true');
        row.addEventListener('click',()=>choose(index));section.append(row);row.dataset.index=String(index);options.push(row);
      });
      if(search){search.value='';empty.hidden=options.length>0;}
      menu.showPopover();trigger.setAttribute('aria-expanded','true');
      positionPopover(menu,anchor||trigger,searchable?276:220,searchable||!!iconPaths);
      if(search){list.scrollTop=0;search.focus({preventScroll:true});}
      else{
        const row=options[select.selectedIndex]||options[0];row?.scrollIntoView({block:'nearest'});
        if(keyboard)row?.focus({preventScroll:true});else menu.focus({preventScroll:true});
      }
    }
    trigger.addEventListener('click',event=>{event.preventDefault();if(isOpen())close();else open();});
    trigger.addEventListener('keydown',event=>{if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();open(true);if(search)return;if(event.key==='Home')options[0]?.focus();if(event.key==='End')options.at(-1)?.focus();}});
    menu.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();close(true);return;}
      if(event.key==='Tab'){close(true);return;}
      const fromSearch=event.target===search;
      if(fromSearch&&!['ArrowDown','ArrowUp','Enter'].includes(event.key))return;
      const visible=search?options.filter(row=>!row.hidden):options;
      const index=visible.indexOf(document.activeElement);let next=index;
      if(fromSearch&&event.key==='ArrowUp')next=visible.length-1;
      else if(index<0&&(event.key==='ArrowDown'||event.key==='ArrowUp'))next=search?0:Math.max(0,select.selectedIndex);
      else if(event.key==='ArrowDown')next=Math.min(visible.length-1,index+1);
      else if(event.key==='ArrowUp')next=Math.max(0,index-1);
      else if(event.key==='Home')next=0;
      else if(event.key==='End')next=visible.length-1;
      else if(event.key==='Enter'||event.key===' '){
        event.preventDefault();
        const choice=visible[index]||(fromSearch&&visible.length===1?visible[0]:null);
        if(choice)choose(Number(choice.dataset.index));
        return;
      }else return;
      event.preventDefault();visible[next]?.focus();
    });
    menu.addEventListener('toggle',()=>trigger.setAttribute('aria-expanded',String(isOpen())));
    new MutationObserver(()=>{close();sync();}).observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
    window.addEventListener('resize',()=>{
      if(grouped){if(isOpen())positionPopover(menu,trigger,276,true);}
      else close();
    });
    select.addEventListener('change',sync);
    selectViews.set(select.id,{sync,trigger,open});sync();
    return trigger;
  }
  const providerPaths = {"claude":["m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z"],"cursor":["M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23"],"codex":["M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"]};
  // One-color Antigravity mark from Google's press assets.
  providerPaths.antigravity=['M144.248 149.062C151.748 154.688 162.998 150.938 152.685 140.625C121.748 110.625 128.31 28.125 89.8727 28.125C51.4352 28.125 57.9977 110.625 27.0602 140.625C15.8102 151.875 27.9977 154.688 35.4977 149.062C64.5602 129.375 62.6852 94.6875 89.8727 94.6875C117.06 94.6875 115.185 129.375 144.248 149.062Z'];
  // Fonts place their capitals differently inside the line box, so a fixed
  // top padding centres control text in one font and not in another. Measure
  // the font in use and set the padding that puts the capitals in the middle.
  function controlTextOffset(style,lineHeight){
    try{
      const size=parseFloat(style.fontSize);
      const probe=document.createElement('div');
      probe.style.cssText='position:absolute;visibility:hidden;white-space:nowrap';
      probe.style.font=style.fontWeight+' '+style.fontSize+'/'+lineHeight+' '+style.fontFamily;
      probe.append('Н',Object.assign(document.createElement('span'),{style:'display:inline-block;width:0;height:0'}));
      root.append(probe);
      const bounds=probe.getBoundingClientRect();
      const baseline=probe.lastChild.getBoundingClientRect().top-bounds.top;
      probe.remove();
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
      const cap=ctx.measureText('Н').actualBoundingBoxAscent;
      if(!(cap>0&&baseline>0&&size>0))return;
      return bounds.height/2-(baseline-cap/2);
    }catch{}
  }
  function centreControlText(){
    const offset=controlTextOffset(getComputedStyle(root),1.35);
    if(offset!=null)root.style.setProperty('--am-text-nudge',Math.round(Math.min(6,Math.max(0,2*offset))*2)/2+'px');
  }
  function centreReplyLabels(){
    const footer=$('answer-context');
    const style=getComputedStyle(footer);
    const offset=controlTextOffset(style,style.lineHeight);
    if(offset!=null)footer.style.setProperty('--am-reply-label-offset',offset+'px');
  }
  function applyTheme(theme, persist=false) {
    if(!['system','light','dark'].includes(theme))theme='system';
    document.documentElement.dataset.theme=theme;$('theme-select').value=theme;syncSelects();
    // The Windows window colours its title bar like the page.
    if(window.amTitleBar){const dark=theme==='dark'||(theme==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);try{window.amTitleBar(dark);}catch(_){}}
    forEachPaneWindow(child=>child.messengerPaneAppearance?.(theme,root.dataset.chatFont));
    if(persist) {
      if(window.webkit?.messageHandlers?.appearance)window.webkit.messageHandlers.appearance.postMessage(theme);
      else try {localStorage.setItem('messenger-theme',theme);} catch(_) {}
    }
  }
  function applyChatFont(persist=false){
    const select=$('chat-font-select');
    if(!select.value)select.value='inter';
    root.dataset.chatFont=select.value;
    centreReplyLabels();
    forEachPaneWindow(child=>child.messengerPaneAppearance?.(document.documentElement.dataset.theme,select.value));
    document.fonts?.ready.then(centreReplyLabels);
    if(persist){
      if(window.webkit?.messageHandlers?.chatFont)window.webkit.messageHandlers.chatFont.postMessage(select.value);
      else remember('messenger-chat-font',select.value);
    }
  }
  // Task window (D-024, D-026, T-029). The window observes tasks; the owner
  // talks to the coordinator in the Claude app. Its only actions are creating
  // a project, changing the project folder, connecting an agent program and
  // answering a worker's question to the owner.
  const names={claude:'Claude Code',codex:'Codex',cursor:'Grok Build',antigravity:'Google Antigravity'};
  const antigravityName='Google Antigravity';
  const shortNames={claude:'Claude',codex:'Codex',cursor:'Grok Build',antigravity:'Google Antigravity'};
  function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
  function providerIcon(provider){
    const wrap=el('span',undefined,'am-provider-icon');wrap.setAttribute('aria-hidden','true');
    if(!providerPaths[provider]){wrap.textContent=provider==='owner'?tr('Я'):'→';return wrap;}
    wrap.dataset.provider=provider;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',provider==='antigravity'?'20 20 140 140':'0 0 24 24');svg.setAttribute('focusable','false');
    for(const d of providerPaths[provider]){const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',d);svg.append(path);}wrap.append(svg);return wrap;
  }
  let token=location.hash.slice(1)||root.dataset.previewToken||'';
  try{if(token)sessionStorage.setItem('messenger-ui-token',token);else token=sessionStorage.getItem('messenger-ui-token')||'';}catch(_){}
  if(location.hash)history.replaceState(null,'',location.pathname+location.search);
  const nativePreferences=new Set(['kotel-task-panes','kotel-active-pane','kotel-pane-layout','messenger-notice-dismissal','kotel-conversation-audio']);
  function remember(key,value){
    try{localStorage.setItem(key,value);}catch(_){}
    if(nativePreferences.has(key)&&window.messengerPreferences&&window.messengerPreferences[key]!==value){
      window.messengerPreferences[key]=value;
      window.webkit?.messageHandlers?.windowPreference?.postMessage({key,value});
    }
  }
  function recall(key){if(nativePreferences.has(key)&&window.messengerPreferences?.[key]!=null)return window.messengerPreferences[key];try{return localStorage.getItem(key)||'';}catch(_){return '';}}
  let view=null,project=paneLocation?.get('project')||recall('messenger-project'),selectedTask=paneLocation?.get('task')||'',selectedShared=null,feed=null,feedSignature='',viewSignature='';
  // T-133: the task shown last, and whether the feed should go to its end on
  // the next render (a new task opened, or the owner just wrote).
  let feedShown='',feedPinned=true,feedCount=0,feedNeedsPosition=false,feedInitialTop=null;
  const recentTaskFeeds=new Map();
  let sharedChat=null;
  let online=false,offlineReason='',discovery=[],tab='tasks',refreshing=false,answering='';
  const agentChecks=new Map(),checking=new Set(),rowNote=new Map();let autoChecked=false,discoveryLoaded=false;
  let clientInfo=null,clientInfoAt=0,restart={busy:false,ask:null,error:'',wait:false},autoRestarted=false,restartWaitDetails=false;
  // The start screen covers the window until the client first answers, for
  // at most bootLimit; then the usual notices take over (T-079).
  let booting=true;const bootLimit=20000;setTimeout(()=>{booting=false;renderBoot();},bootLimit);
  function renderBoot(){
    const updating=restart.busy&&!restart.ask&&!restart.wait;
    $('boot-cover').hidden=!(booting||updating);
    $('boot-text').textContent=updating?tr('Устанавливаем обновление…'):tr('Запуск…');
  }
  // The window can be newer than the client still running in the background
  // (after an update). Say how to restart it; nothing is restarted by itself.
  // Values in a copied command are quoted for the shell it is pasted into:
  // single quotes on macOS and Linux (an inner ' becomes '\''), double
  // quotes on Windows, where a path cannot contain ".
  function shellQuote(value){
    value=String(value);
    if(window.amDesktop==='windows'||/Windows/.test(navigator.userAgent))return '"'+value+'"';
    return "'"+value.replace(/'/g,"'\\''")+"'";
  }
  function shutdownCommand(){return view?.messenger&&view?.data_root?shellQuote(view.messenger)+' --root '+shellQuote(view.data_root)+' shutdown':'';}
  function outdatedMessage(){
    if(Date.now()-clientInfoAt>3000)loadClientInfo();
    if(clientInfo?.restart)return Error(tr('В фоне старая версия Kotel.'));
    const e=Error(tr('В фоне старая версия клиента, перезапустите его'));
    e.hint=tr('Закройте Kotel, выполните скопированную команду в Терминале и откройте Kotel снова.');
    e.command=shutdownCommand();
    return e;
  }
  // An error of the owner's action stays visible until it is closed or
  // the next action succeeds; the 2 s refresh does not hide it.
  let actionError=null;
  function showError(error){actionError=error?{text:error.message,command:error.command||'',hint:error.hint||''}:null;renderToasts();}
  // Use the chat footer for conversation actions and the floating notification
  // layer elsewhere. Agent setup keeps its own action feedback in the dialog.
  function renderToasts(){
    const box=$('toasts');
    if($('agent-setup').open)$('agent-setup').querySelector('.am-dialog-body').prepend(box);
    else if(tab==='tasks')root.querySelector('.am-chat-footer').prepend(box);
    else $('notices').append(box);
    box.replaceChildren();
    const taskNotice=taskEditNotices.find(edit=>edit.state!=='pending')||taskEditNotices[0];
    box.hidden=!actionError&&!taskNotice;
    if(taskNotice){
      const text=taskNotice.state==='committed'?tr('Изменение задачи подтверждено')
        :taskNotice.state==='pending'?taskEditPendingMessage()
        :taskNotice.reason||tr('Действие не подтверждено. Проверьте состояние и повторите.');
      const chip=el('div',undefined,'am-toast');
      chip.setAttribute('role','status');
      chip.title=taskNotice.title;
      chip.append(el('span',statusCaption(text),'am-toast-text'));
      if(taskNotice.state!=='pending')chip.append(toastClose(()=>dismissTaskEditNotice(taskNotice),taskEditAcknowledging));
      box.append(chip);
    }
    if(!actionError)return;
    const chip=el('div',undefined,'am-toast');chip.append(el('span',statusCaption(actionError.text),'am-toast-text'));if(actionError.hint)chip.title=actionError.hint;
    if(actionError.command){
      const command=actionError.command,copy=el('button',tr('Скопировать команду'));copy.type='button';copy.title=command;
      copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(command);copy.textContent=tr('Скопировано');}catch(_){copy.textContent=tr('Не удалось скопировать');}setTimeout(()=>copy.textContent=tr('Скопировать команду'),2000);});
      chip.append(copy);
    }
    chip.append(toastClose(()=>showError(null)));
    box.append(chip);
  }
  function statusCaption(text){
    return text.trimEnd().replace(/([^.…])\.$/,'$1');
  }
  function toastClose(dismiss,disabled=false){
    const close=el('button','×','am-toast-close');close.type='button';close.disabled=disabled;
    close.setAttribute('aria-label',tr('Закрыть'));close.addEventListener('click',dismiss);
    return close;
  }
  async function api(path,timeout=4500,signal){
    if(!token)throw Error(tr('Откройте приватную ссылку, которую выдала команда ui.'));
    const response=await fetch(path,{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:signal||AbortSignal.timeout(timeout)});
    if(!response.ok){
      if(response.status===401)throw Error(tr('Ссылка доступа устарела. Откройте окно заново.'));
      const body=await response.text().catch(()=>'');
      if(body.startsWith('client_outdated'))throw outdatedMessage();
      if(body.startsWith('client_rejected'))throw Error(tr('Клиент Kotel отклонил запрос окна. Подробности: messenger doctor.'));
      throw Error(tr('Клиент Kotel не запущен или не отвечает. Данные не обновляются.'));
    }
    return response.json();
  }
  async function postAPI(path,body,timeout=6000,keepalive=false){
    let response;
    // No answer means the result is unknown, not that nothing happened.
    try{response=await fetch(path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(timeout),keepalive});}
    catch(_){const error=Error(tr('Ответ не получен, результат неизвестен. Проверьте состояние, прежде чем повторять.'));error.state='unconfirmed';throw error;}
    let result={};try{result=await response.json()||{};}catch(_){}
    if(response.ok&&result.ok===true)return result;
    if(result.state==='client_outdated'){const error=outdatedMessage();error.state='client_outdated';throw error;}
    if(result.state==='agent_client_outdated'){
      throw Error(tr('Фоновый клиент Kotel этой версии не поддерживает Antigravity. Откройте новую сборку Kotel, чтобы обновить фоновый клиент.'));
    }
    if(path==='/api/task-metadata-submit'&&result.state!=='rejected'&&response.status!==400){const error=Error(tr('Ответ не получен, результат неизвестен. Проверьте состояние, прежде чем повторять.'));error.state='unconfirmed';throw error;}
    if(path==='/api/task-start'&&result.detail?.endsWith('update the selected computer to start a coordinator chat there')){
      throw Error(tr('Обновите Kotel на выбранном компьютере, чтобы запустить там чат координатора.'));
    }
    if(path==='/api/task-note-delete'||path==='/api/task-note-steer'){
      if(result.state==='unconfirmed'){const error=Error(tr('Ответ не получен, результат неизвестен. Проверьте состояние, прежде чем повторять.'));error.state='unconfirmed';throw error;}
      if(result.state==='rejected'&&result.detail?.startsWith('rejected: '))throw Error(tr(result.detail.slice('rejected: '.length)));
    }
    if(result.detail){const error=Error(result.detail);error.command=result.command;error.hint=result.hint;throw error;}
    if(response.status===400)throw Error(tr('Проверьте введённые данные.'));
    throw Error(tr('Действие не подтверждено. Проверьте состояние и повторите.'));
  }
  function minutes(from,to,now=Date.now()){
    const a=Date.parse(from),b=to?Date.parse(to):now;
    if(isNaN(a)||isNaN(b))return '';
    const m=Math.max(1,Math.round((b-a)/60000));
    if(m<60)return m+tr(' мин');
    const h=Math.floor(m/60);return h+tr(' ч')+(m%60?' '+m%60+tr(' мин'):'');
  }
  function elapsedLabel(from,prefix='',cls=''){
    const label=el('span',prefix+minutes(from),cls);
    label.dataset.elapsedFrom=from;
    label.dataset.elapsedPrefix=prefix;
    return label;
  }
  const taskStart=t=>t.started_at||t.created_at;
  const waitingForStartTime=t=>!t.started_at&&t.state==='running'&&(t.worker_observed||t.remote?.worker==='running');
  // T-058: what a task spent, as its agent reported it. Claude reports a
  // price; Codex and Cursor only tokens.
  function tokensText(n){
    if(n>=1e6)return (n/1e6).toLocaleString(amLocale,{maximumFractionDigits:1})+tr(' млн');
    if(n>=1e3)return Math.round(n/1e3).toLocaleString(amLocale)+tr(' тыс.');
    return String(n);
  }
  // Tokens only: the agents' price is their own estimate and the owner works
  // on subscription limits, so no dollars are shown (D-074).
  function usageShort(u){
    if(!u)return '';
    return tokensText(u.input_tokens+u.output_tokens)+tr(' токенов');
  }
  function usageLong(u){
    if(!u)return '';
    let s=tr('Потрачено токенов: ')+u.input_tokens.toLocaleString(amLocale)+tr(' на входе');
    if(u.cached_tokens)s+=tr(' (из них ')+u.cached_tokens.toLocaleString(amLocale)+tr(' из кэша)');
    return s+', '+u.output_tokens.toLocaleString(amLocale)+tr(' на выходе');
  }
  function clock(at){const d=new Date(at);return isNaN(d.getTime())?'':d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});}
  const activeStates=['running','waiting_owner','waiting_coordinator'];
  // Relative dates print the time when recent, or whenever an event ended.
  function sameDay(a,b){return a.toDateString()===b.toDateString();}
  function longDay(d){return d.toLocaleDateString(amLocale,d.getFullYear()===new Date().getFullYear()?{day:'numeric',month:'long'}:{day:'numeric',month:'long',year:'numeric'});}
  function relativeWhen(at,includeClock,archive=false){
    const d=new Date(at);if(!at||isNaN(d.getTime()))return '';
    const today=new Date(),yesterday=new Date();yesterday.setDate(today.getDate()-1);
    const separator=archive?tr(' в '):' ';
    const nearby=sameDay(d,today)?tr('сегодня '):sameDay(d,yesterday)?tr('вчера '):'';
    if(nearby)return (archive?capital(nearby.trim())+separator:nearby)+clock(at);
    const date=d.toLocaleDateString(amLocale,d.getFullYear()===today.getFullYear()?{day:'numeric',month:'short'}:{day:'numeric',month:'short',year:'numeric'});
    return date+(includeClock?separator+clock(at):'');
  }
  function appendTaskWhen(agent,t,archive=false){
    const ended=finishedStates.includes(t.state)||(!activeStates.includes(t.state)&&!!t.finished_at);
    const at=ended?t.finished_at:taskStart(t),label=relativeWhen(at,ended,archive);
    if(!label)return;
    const time=el('time',label,'am-task-when');
    time.dateTime=at;
    if(!archive)time.title=taskWhenTitle(t);
    agent.append(time);
  }
  function appendEventTime(line,at,remote){
    const label=relativeWhen(at,true);
    if(!label)return;
    const time=el('time',label);
    time.dateTime=at;
    if(remote)time.title=tr('Время события на этом компьютере');
    // T-276: the owner prefers a comma to a dot between words.
    line.append(', ',time);
  }
  function taskWhenTitle(t){
    const d=new Date(t.created_at);if(isNaN(d.getTime()))return '';
    const lines=[tr('Создана ')+longDay(d)+tr(' в ')+clock(t.created_at)];
    if(t.started_at&&t.started_at!==t.created_at){
      const start=new Date(t.started_at);
      if(!isNaN(start.getTime()))lines.push(tr('Начата ')+longDay(start)+tr(' в ')+clock(t.started_at));
    }
    const e=new Date(t.finished_at||'');
    if(t.finished_at&&!isNaN(e.getTime())){
      const verb={failed:tr('Завершилась ошибкой'),interrupted:tr('Прервана'),blocked:tr('Заблокирована'),cancelled:tr('Отменена')}[t.state]||tr('Завершена');
      lines.push(verb+' '+(sameDay(d,e)?'':longDay(e)+' ')+tr('в ')+clock(t.finished_at));
      lines.push(tr('Всего ')+minutes(t.created_at,t.finished_at));
    }
    return lines.join('\n');
  }
  // T-034: why a run failed, as the provider reported it. Nothing is retried.
  function resetText(at){
    const d=new Date(at);if(isNaN(d.getTime()))return '';
    const day=x=>x.getFullYear()+'-'+x.getMonth()+'-'+x.getDate(),today=new Date(),tomorrow=new Date();tomorrow.setDate(today.getDate()+1);
    if(day(d)===day(today))return tr('в ')+clock(at);
    if(day(d)===day(tomorrow))return tr('завтра в ')+clock(at);
    return d.toLocaleDateString([], {day:'numeric',month:'long'})+tr(' в ')+clock(at);
  }
  function failureStatus(t){
    switch(t.failure_reason){
      case 'usage_limit':{const r=t.failure_reset?resetText(t.failure_reset):'';return [r?tr('Лимит, сброс ')+r:tr('Лимит исчерпан'),'am-status-bad'];}
      case 'rate_limit':return [tr('Слишком много запросов'),'am-status-bad'];
      case 'overload':return [tr('Сервис перегружен'),'am-status-bad'];
      case 'sign_in':return [tr('Нужен вход в аккаунт'),'am-status-bad'];
    }
    return null;
  }
  // The status with its trailing comma: the comma stays at the end of the line
  // and keeps the muted colour, the token count wraps to the next line.
  function statusLabel(text,cls,from){return from?elapsedLabel(from,tr('Работает '),cls):el('span',text,cls);}
  function statusPiece(text,comma,from){
    const piece=el('span',from?undefined:text);
    if(from)piece.append(statusLabel(text,'',from));
    if(comma)piece.append(el('span',',','am-task-comma'));
    return piece;
  }
  function taskStatus(t){
    const end=t.finished_at||t.updated_at,from=taskStart(t);
    // T-126: an open task on a computer this one lost contact with.
    if(t.remote?.lost&&!t.remote.from&&activeStates.includes(t.state))
      return [tr('Связь потеряна'),'am-muted',t.remote.last_seen?'«'+t.remote.name+tr('» не на связи с ')+stamp(t.remote.last_seen):'«'+t.remote.name+tr('» больше нет в сети')];
    if(activeStates.includes(t.state)&&stopProgress(t)){
      if(t.remote?.silent)return [tr('Остановка не подтверждена'),'am-status-wait'];
      return [tr('Остановка запрошена'),'am-status-wait'];
    }
    // T-137: sent to another computer that has not said it took the task.
    // It may run there with its replies lost, so neither «Работает» nor
    // «not accepted»: say what is known.
    if(t.remote?.unaccepted&&!t.remote.from&&t.state==='running'){
      if(Date.now()-Date.parse(t.created_at)<5*60*1000)return [tr('Ожидает принятия'),'am-status-wait'];
      return [tr('Приём не подтверждён'),'am-status-bad',tr('Приём не подтверждён. Задача может выполняться на удалённом компьютере, даже если ответы не доходят. Автоматической повторной отправки не будет.')];
    }
    switch(t.state){
      case 'running':
        if(t.pending_launch)return t.waits_for_lock?[tr('Ожидает ресурс'),'am-status-wait',t.waits_for_lock]:[tr('Ждёт запуска'),'am-status-wait'];
        return waitingForStartTime(t)?[tr('Работает'),'am-status-run']:[tr('Работает ')+minutes(from),'am-status-run','',from];
      case 'waiting_owner':return [tr('Ждёт вашего ответа'),'am-status-wait'];
      case 'waiting_coordinator':return [tr('Ждёт ответа координатора'),'am-status-wait'];
      case 'done':return [tr('Работал ')+minutes(from,end),'am-muted'];
      case 'failed':return failureStatus(t)||[tr('Ошибка через ')+minutes(from,end),'am-status-bad'];
      case 'interrupted':return [tr('Прервана через ')+minutes(from,end),'am-status-bad',connectionTimestamp(end)];
      case 'blocked':return [tr('Заблокирована через ')+minutes(from,end),'am-status-bad'];
      case 'cancelled':return [tr('Отменена'),'am-muted'];
    }
    return [t.state,'am-muted'];
  }
  // T-131: another computer's task is known only from that computer's
  // reports. While it is out of contact, show the connection status
  // because an open task's last state is stale.
  function sharedStatus(t,p){
    if(sharedLost(t,p)){
      const since=p.age>=0?stamp(new Date(Date.now()-p.age*1000).toISOString()):'';
      return [tr('Связь потеряна'),'am-muted',since?'«'+p.name+tr('» не на связи с ')+since:'«'+p.name+tr('» больше нет в сети')];
    }
    return taskStatus(sharedDisplayTask(t));
  }
  // T-131: a task leaves the list only when it no longer runs; a running
  // one is stopped first. Another computer's task can also go when that
  // computer is out of contact, since its last state is stale.
  const finishedStates=['done','failed','cancelled'];
  const isArchiveTask=task=>!!task&&(task.archived||finishedStates.includes(task.state)&&!task.keep_open);
  function sharedLost(t,p){return activeStates.includes(t.state)&&!peerFresh(p)&&!sharedWorkerRunning(t);}
  function sharedWorkerRunning(t){
    if(t.state!=='running'||!t.runs_on_peer)return false;
    const executor=server?.peers?.find(p=>p.id===t.runs_on_peer);
    return !!executor&&peerFresh(executor)&&!!executor.workers?.runs?.some(r=>r.task===t.id);
  }
  function sharedDisplayTask(t){
    return sharedWorkerRunning(t)?{...t,pending_launch:false,worker_observed:true}:t;
  }
  const taskPanes=new Map(),filePanes=new Map(),taskWindows=new Map();
  const workspacePane=id=>taskPanes.get(id)||filePanes.get(id);
  const workspacePanes=()=>[...taskPanes.values(),...filePanes.values()];
  const savePaneTree=()=>remember('kotel-pane-layout',JSON.stringify(trimPaneTree(paneTree,new Set(taskPanes.keys()))));
  const restartOutcome='the client restarted during this run; the outcome is unknown and nothing is retried';
  const restartLabel=()=>tr('Клиент перезапустился во время работы; результат неизвестен');
  let paneBoard=null,paneStrip=null,paneToolbar=null,paneGrid=null,paneActive=null,paneDragging=null;
  const isCoordinatorChat=t=>t.chat_coordinator;
  let taskWorkspaceCleared=false;
  const narrowPaneLayout=matchMedia('(max-width:780px)');
  let paneTree=null,paneLegacy='',paneDropPreview=null;
  let expandedPane=null,mainPaneExpand=null;
  function paneExpandButton(target){
    const button=el('button',undefined,'am-icon-btn am-chrome-icon am-pane-expand');
    button.type='button';
    button.hidden=true;
    button.paneTarget=target;
    button.onclick=()=>{
      const pane=target();
      expandedPane=expandedPane===pane?null:pane;
      syncPaneExpansion();
    };
    return button;
  }
  function syncPaneExpansion(){
    if(!mainPaneExpand)return;
    const layout=$('task-layout');
    const reader=layout.querySelector(':scope > .am-file-viewer:not([hidden])');
    const primary=paneBoard?null:layout.querySelector(':scope > .am-chat');
    const cells=workspacePanes().filter(pane=>!pane.cell.hidden);
    const panes=[primary,reader,...cells.map(pane=>pane.cell)].filter(Boolean);
    const split=panes.length>1;
    if(expandedPane&&(!panes.includes(expandedPane)||!split))expandedPane=null;
    const expandedCell=cells.find(pane=>pane.cell===expandedPane);
    const mode=expandedPane===null?'':expandedPane===reader?'reader':
      expandedCell&&!expandedCell.header.hidden?'tile':'chat';
    if(layout.getAttribute('data-pane-expanded')!==(mode||null)){
      if(mode)layout.setAttribute('data-pane-expanded',mode);
      else layout.removeAttribute('data-pane-expanded');
    }
    for(const {cell} of workspacePanes())cell.toggleAttribute('data-expanded-pane',cell===expandedPane);
    const mainHasHeader=paneBoard?!!paneActive&&paneActive.header.hidden:!draftOpen;
    for(const button of layout.querySelectorAll('.am-pane-expand')){
      const pane=button.paneTarget();
      const expanded=!!pane&&pane===expandedPane;
      const covered=!button.closest('.am-file-header')&&
        (button.parentElement.querySelector(':scope > .am-file-header[data-docked]:not([hidden])')||
          (button===mainPaneExpand&&pane?.querySelector('[data-covered-by-file]')));
      const hidden=!split||!panes.includes(pane)||!!covered||(button===mainPaneExpand&&!mainHasHeader);
      if(button.hidden!==hidden)button.hidden=hidden;
      const label=expanded?tr('Восстановить раскладку'):tr('Развернуть панель');
      if(button.title!==label){
        button.title=label;
        button.setAttribute('aria-label',label);
        button.replaceChildren(svgIcon([expanded?'M4 20l6-6m-6 0h6v6M20 4l-6 6m6 0h-6V4':'M14 4h6v6m0-6-6 6M10 20H4v-6m0 6 6-6']));
      }
    }
  }
  const openPanes=()=>[...taskPanes.values()].filter(pane=>pane.placement!=='parked');
  function savePanes(){
    remember('kotel-task-panes',JSON.stringify(openPanes().map(({id,project,title,placement})=>({id,project,title,placement}))));
    remember('kotel-active-pane',paneActive?.id||'');
  }
  function preservePaneFocus(move){
    const focused=document.activeElement;
    const selection=focused instanceof HTMLTextAreaElement?[focused.selectionStart,focused.selectionEnd,focused.selectionDirection]:null;
    move();
    if(focused?.isConnected&&focused!==document.body&&document.activeElement!==focused){
      focused.focus({preventScroll:true});
      if(selection)focused.setSelectionRange(...selection);
    }
  }
  function clearTaskWorkspace(){
    taskWorkspaceCleared=true;
    selectedTask='';selectedShared=null;feed=null;topTaskScope='';
    renderThread();renderTaskList();startWindowWatch();
  }
  function focusEmptyWorkspace(){
    if(draftOpen)$('task-draft-text').focus({preventScroll:true});
    else $('thread').focus({preventScroll:true});
  }
  function closePane(pane){
    const before=openPanes(),index=before.indexOf(pane);
    const primary=$('task-primary-pane');
    const hadFocus=pane.tab.contains(document.activeElement)||pane.cell.contains(document.activeElement);
    const closedDraft=draftOpen&&pane===paneActive;
    if(closedDraft)closeTaskDraft();
    if(pane.header.contains(paneStrip))placePaneCaption([]);
    pane.chat.contentWindow?.messengerCancelDictation?.();
    taskPanes.delete(pane.id);
    paneTree=trimPaneTree(paneTree,new Set([...taskPanes.keys(),...filePanes.keys()]));
    savePaneTree();
    if(primary.parentNode===pane.cell)paneGrid.append(primary);
    pane.tab.remove();pane.cell.remove();
    if(paneActive===pane)paneActive=before[index+1]||before[index-1]||null;
    if(before.length===1&&paneBoard){
      primary.hidden=false;
      primary.removeAttribute('role');primary.removeAttribute('aria-labelledby');
      $('task-head').hidden=false;paneToolbar.remove();
      preservePaneFocus(()=>paneBoard.replaceWith(primary));
      taskPanes.clear();
      window.taskFiles.restoreReader();
      filePanes.clear();
      paneBoard=paneStrip=paneToolbar=paneGrid=null;
      clearTaskWorkspace();
    }else if(closedDraft)renderThread();
    syncTaskPanes();renderMachines();
    if(hadFocus){
      if(paneActive)paneActive.label.focus({preventScroll:true});
      else focusEmptyWorkspace();
    }
    savePanes();
  }
  function paneVisibility(pane,visible){
    if(visible&&!pane.chat.hasAttribute('src')){
      pane.chat.src='/task-pane?'+new URLSearchParams({task:pane.id,project:pane.project});
    }
    const revealed=visible&&pane.chat.hidden;
    pane.chat.hidden=!visible;
    pane.chat.contentWindow?.messengerPaneVisible?.(visible&&tab==='tasks'&&!document.hidden);
    if(revealed)pane.chat.contentWindow?.messengerPositionNewFeed?.();
  }
  function trimPaneTree(tree,ids){
    if(typeof tree==='string')return ids.delete(tree)?tree:null;
    if(!tree||!['x','y'].includes(tree.axis)||!Array.isArray(tree.children))return null;
    return paneGroup(tree.axis,tree.children.map(child=>trimPaneTree(child,ids)).filter(Boolean));
  }
  function paneGroup(axis,children){
    return children.length>1?{axis,children}:children[0]||null;
  }
  function mapPaneTree(tree,target,replacement){
    if(typeof tree==='string')return tree===target?replacement:tree;
    return paneGroup(tree.axis,tree.children.map(child=>mapPaneTree(child,target,replacement)));
  }
  function applyPaneTree(visible){
    if(!visible.length)return;
    const remaining=new Set(visible);
    let tree=trimPaneTree(paneTree,remaining);
    if(paneLegacy&&visible.length>1){
      const rows=[];
      for(let i=0;i<visible.length;i+=2)rows.push(paneGroup('x',visible.slice(i,i+2)));
      tree=paneLegacy==='grid'?paneGroup('y',rows):paneGroup(paneLegacy==='stack'?'y':'x',visible);
      paneLegacy='';
    }else if(remaining.size){
      tree=paneGroup('x',[tree,...remaining].filter(Boolean));
    }
    if(visible.length>1&&JSON.stringify(tree)!==JSON.stringify(paneTree)){
      paneTree=tree;
      savePaneTree();
    }
    const positions=[];
    function place(node,left,top,right,bottom){
      if(typeof node==='string'){positions.push({node,left,top,right,bottom});return;}
      const {axis,children}=node;
      const cuts=Array.from({length:children.length+1},(_,i)=>
        axis==='x'?left+(right-left)*i/children.length:top+(bottom-top)*i/children.length);
      children.forEach((child,i)=>{
        if(axis==='x')place(child,cuts[i],top,cuts[i+1],bottom);
        else place(child,left,cuts[i],right,cuts[i+1]);
      });
    }
    place(tree,0,0,1,1);
    const edges=(start,end)=>[...new Set(positions.flatMap(position=>[position[start],position[end]]))].sort((a,b)=>a-b);
    const xs=edges('left','right'),ys=edges('top','bottom');
    const tracks=stops=>stops.slice(1).map((stop,i)=>`minmax(0,${stop-stops[i]}fr)`).join(' ');
    paneGrid.style.gridTemplateColumns=tracks(xs);
    paneGrid.style.gridTemplateRows=tracks(ys);
    for(const [i,{node,left,top,right,bottom}] of positions.entries()){
      const cell=workspacePane(node).cell;
      cell.style.setProperty('--pane-row',String(i+1));
      cell.style.gridArea=[ys.indexOf(top)+1,xs.indexOf(left)+1,ys.indexOf(bottom)+1,xs.indexOf(right)+1].join(' / ');
    }
    return positions;
  }
  function placePaneCaption(positions){
    const layout=$('task-layout');
    const top=positions.length<=1?[]:narrowPaneLayout.matches?positions.slice(0,1):positions.filter(position=>position.top===0);
    const first=workspacePane(top[0]?.node)?.header;
    const last=workspacePane(top.at(-1)?.node)?.header;
    const destination=last||paneToolbar;
    layout.toggleAttribute('data-split-caption',!!last);
    paneToolbar.hidden=!!last||(draftOpen&&!paneActive);
    for(const {header} of workspacePanes()){
      header.toggleAttribute('data-caption',top.some(position=>workspacePane(position.node).header===header));
      header.toggleAttribute('data-caption-start',header===first);
      header.toggleAttribute('data-caption-end',header===last);
    }
    if(paneStrip.parentElement!==destination)destination.append(paneStrip);
    paneStrip.setAttribute('role',last?'presentation':'tablist');
  }
  narrowPaneLayout.addEventListener('change',syncTaskPanes);
  if(!paneHost)window.messengerPanePresented=(frame,presented)=>{
    frame.toggleAttribute('data-chat-presented',presented);
  };
  if(!paneHost)window.messengerPaneTitle=(frame,title)=>{
    const pane=taskPanes.get(frame.closest('.am-pane-cell')?.dataset.taskPane);
    if(!pane||pane.chat!==frame)return;
    pane.title=title;
    if(!draftOpen||pane!==paneActive)setTaskTabTitle(pane,title);
    savePanes();
  };
  function forEachPaneWindow(action){
    for(const pane of taskPanes.values()){
      if(pane.chat.hasAttribute('src'))action(pane.chat.contentWindow);
    }
  }
  function syncTaskPanes(){
    if(!paneBoard){window.taskFiles.syncDock();syncPaneExpansion();return;}
    const primary=$('task-primary-pane');
    const current=taskPanes.get(selectedTask);
    const usePrimary=!!current&&current.project===project;
    const primaryPane=draftOpen?paneActive:usePrimary&&(current===paneActive||current.placement==='alongside')?current:null;
    primary.hidden=!!paneActive&&!primaryPane;
    if(primaryPane){
      primary.setAttribute('role','tabpanel');
      primary.setAttribute('aria-labelledby',primaryPane.label.id);
    }
    if(!primaryPane){primary.removeAttribute('role');primary.removeAttribute('aria-labelledby');}
    $('task-head').hidden=!!paneActive||!draftOpen;
    const shown=pane=>!!paneActive&&(pane===paneActive||pane.placement==='alongside');
    const ordered=[...taskPanes.values()];
    const visibleIDs=[...ordered.filter(shown),...filePanes.values()].map(pane=>pane.id),visible=visibleIDs.length;
    const primaryParent=primaryPane?.cell||paneGrid;
    preservePaneFocus(()=>{
      if(primary.parentNode!==primaryParent)primaryParent.append(primary);
      let nextTab=null;
      for(const pane of ordered.slice().reverse()){
        const active=pane===paneActive,showing=shown(pane);
        const full=primaryParent===pane.cell;
        const localTab=visible>1&&showing;
        pane.cell.hidden=!showing;
        pane.node.hidden=!showing||full;
        paneVisibility(pane,showing&&!full);
        pane.header.hidden=!localTab;
        if(localTab){
          if(pane.tab.parentNode!==pane.header)pane.header.append(pane.tab);
        }else if(pane.placement==='parked'){
          pane.tab.remove();
        }else{
          if(pane.tab.parentNode!==paneStrip||pane.tab.nextElementSibling!==nextTab)paneStrip.insertBefore(pane.tab,nextTab);
          nextTab=pane.tab;
        }
        pane.tab.toggleAttribute('data-active',active);
        setTaskTabTitle(pane,draftOpen&&active?tr('Новая задача'):pane.title);
        pane.label.setAttribute('aria-controls',full?primary.id:pane.node.id);
        pane.label.setAttribute('aria-selected',String(active||localTab));
        pane.label.tabIndex=active||visible>1?0:-1;
        pane.close.tabIndex=pane.label.tabIndex;
      }
      paneStrip.hidden=!nextTab;
    });
    const positions=visible?applyPaneTree(visibleIDs):[];
    if(!visible){paneGrid.style.gridTemplateColumns='';paneGrid.style.gridTemplateRows='';}
    preservePaneFocus(()=>placePaneCaption(positions));
    paneBoard.toggleAttribute('data-single',visible<=1);
    window.taskFiles.syncDock();
    syncPaneExpansion();
  }
  function activatePane(pane){
    if(paneActive&&paneActive!==pane&&!paneActive.cell.hidden){
      if(!pane.cell.hidden)paneActive.placement='alongside';
      else if(pane.placement==='tab'&&paneActive.placement!=='parked'){
        // A background tab takes over the focused slot in an existing split.
        paneActive.placement='tab';
        if(paneTree){
          paneTree=mapPaneTree(paneTree,paneActive.id,pane.id);
          savePaneTree();
        }
      }
    }
    if(selectedShared){selectedShared=null;closeSharedChat();setChatOpening();}
    paneActive=pane;
    window.taskFiles.showChat(pane.tab);
    taskWorkspaceCleared=false;
    if(draftOpen){closeTaskDraft();renderThread();}
    syncTaskPanes();renderMachines();
    if(!$('task-panel').hidden)renderTaskList();
    savePanes();
  }
  function switchActivePane(task,name){
    if(focusTaskWindow(task.id))return;
    const pane=taskPanes.get(task.id);
    if(pane&&!pane.cell.hidden){activatePane(pane);return;}
    replacePaneTask(paneActive,task,name);
  }
  function replacePaneTask(previous,task,name){
    let layout=null;
    if(previous){
      // Keep the displaced document for its draft without adding a tab.
      previous.placement='parked';
      const visible=new Set(workspacePanes().filter(item=>!item.cell.hidden).map(item=>item.id));
      const tree=trimPaneTree(paneTree,visible);
      if(tree)layout=mapPaneTree(tree,previous.id,task.id);
    }
    openTaskPane(task,name,'tab',false,layout);
    if(previous)reorderPane(taskPanes.get(task.id),previous);
  }
  function reorderPane(pane,target){
    const ordered=[...taskPanes.values()];
    const from=ordered.indexOf(pane),to=ordered.indexOf(target);
    if(from<0||to<0||from===to)return;
    ordered.splice(from,1);ordered.splice(to,0,pane);
    taskPanes.clear();
    ordered.forEach(item=>taskPanes.set(item.id,item));
    syncTaskPanes();
    savePanes();
  }
  function createTaskTab(title,controls){
    const tab=el('div',undefined,'am-pane-tab');
    const label=el('button',undefined,'am-quiet-button');
    const close=el('button',undefined,'am-icon-btn am-close-x');
    label.type=close.type='button';
    label.setAttribute('role','tab');label.setAttribute('aria-controls',controls);
    tab.setAttribute('role','presentation');
    close.append(svgIcon(closeIconPaths));
    tab.append(label,close);
    const result={tab,label,close};
    setTaskTabTitle(result,title);
    return result;
  }
  function setTaskTabTitle({label,close},title){
    if(label.title===title&&label.textContent===title)return;
    label.textContent=label.title=title;
    close.setAttribute('aria-label',tr('Закрыть вкладку')+' '+title);
  }
  let primaryTab=null;
  function showPrimaryTaskTab(task,draggable){
    const head=$('task-head');
    if(!primaryTab){
      const strip=el('div',undefined,'am-pane-strip');
      strip.setAttribute('role','tablist');strip.setAttribute('aria-label',tr('Вкладки задач'));
      primaryTab={...createTaskTab(task.title,'thread'),strip};
      const {tab,label,close}=primaryTab;
      tab.setAttribute('data-active','');label.setAttribute('aria-selected','true');
      strip.append(tab);
      const dismiss=()=>{clearTaskWorkspace();renderMachines();focusEmptyWorkspace();};
      label.onclick=()=>{window.taskFiles.showChat(tab);$('thread').focus({preventScroll:true});};
      close.onclick=dismiss;
      label.onkeydown=event=>{
        if(event.key==='Delete'){event.preventDefault();dismiss();}
      };
      tab.ondragend=finishPaneDrag;
    }
    setTaskTabTitle(primaryTab,task.title);
    primaryTab.tab.draggable=draggable;
    primaryTab.tab.ondragstart=draggable?event=>startPaneDrag(event,task,project,true):null;
    if(primaryTab.strip.parentNode!==head)head.replaceChildren(primaryTab.strip);
  }
  if(!paneHost){
    window.messengerPaneExpandButton=paneExpandButton;
    window.messengerSyncPaneExpansion=syncPaneExpansion;
    window.messengerFileTab=target=>{
      if(!target)return paneActive?.tab||(primaryTab?.tab.isConnected?primaryTab.tab:null);
      const tab=target.closest('.am-pane-tab');
      if(tab&&!tab.closest('.am-file-header')&&window.messengerFileContent(tab))return tab;
      const cell=target.closest('.am-pane-header')?.closest('.am-pane-cell');
      if(cell)return taskPanes.get(cell.dataset.taskPane)?.tab;
      if(target.closest('.am-task-toolbar')&&!target.closest('.am-file-header,#list-toggle'))return window.messengerFileTab();
    };
    window.messengerFileSelection=(anchor,fileSelected)=>{
      const pane=[...taskPanes.values()].find(item=>item.tab===anchor);
      const active=!fileSelected&&(!pane||pane===paneActive);
      anchor.toggleAttribute('data-active',active);
      anchor.querySelector('[role=tab]').setAttribute('aria-selected',String(!fileSelected&&(!pane||active||!pane.header.hidden)));
    };
    window.messengerCloseFilePane=cell=>{
      const id=cell.dataset.taskPane;
      if(!filePanes.delete(id))return;
      cell.remove();
      syncTaskPanes();
    };
    window.messengerFileContent=anchor=>{
      if(!anchor.isConnected)return null;
      if(anchor===primaryTab?.tab)return $('task-layout').querySelector('.am-chat > .am-chat-body');
      const pane=[...taskPanes.values()].find(item=>item.tab===anchor);
      if(!pane||pane.cell.hidden)return null;
      return [...pane.cell.children].find(child=>child.matches('.am-chat,.am-pane-conversation')&&!child.hidden);
    };
  }
  function openTaskPane(task,name,placement='tab',restore=false,layout=null,target=''){
    if(!paneBoard){
      primaryTab?.strip.remove();
      paneBoard=el('div',undefined,'am-pane-board');
      paneGrid=el('div',undefined,'am-pane-grid');
      paneStrip=el('div',undefined,'am-pane-strip');
      paneStrip.setAttribute('role','tablist');paneStrip.setAttribute('aria-label',tr('Вкладки задач'));
      paneToolbar=el('div',undefined,'am-pane-toolbar');
      paneToolbar.append(paneStrip);paneBoard.append(paneGrid);
      $('task-head').after(paneToolbar);
      const primary=$('task-layout').querySelector('.am-chat');
      primary.id='task-primary-pane';
      preservePaneFocus(()=>{primary.replaceWith(paneBoard);paneGrid.append(primary);});
      const saved=recall('kotel-pane-layout');
      paneLegacy=['columns','stack','grid'].includes(saved)?saved:'';
      try{paneTree=paneLegacy?null:JSON.parse(saved||'null');}catch(_){paneTree=null;}
      const current=selectedTaskRow();
      if(!restore&&current&&current.id!==task.id)openTaskPane(current,project,placement,true);
    }
    if(layout){
      paneTree=layout;
      paneLegacy='';
      savePaneTree();
    }
    if(placement==='alongside'&&!restore){
      const reference=taskPanes.get(target)||paneActive;
      if(reference)reference.placement='alongside';
      if(!layout&&!paneLegacy&&reference&&reference.id!==task.id){
        const shown=new Set(workspacePanes().filter(pane=>!pane.cell.hidden&&pane.id!==task.id).map(pane=>pane.id));
        shown.add(reference.id);
        const existing=trimPaneTree(paneTree,shown);
        const current=paneGroup('x',[existing,...shown].filter(Boolean));
        paneTree=mapPaneTree(current,reference.id,paneGroup('x',[reference.id,task.id]));
        savePaneTree();
      }
    }
    if(taskPanes.has(task.id)){
      const pane=taskPanes.get(task.id);
      pane.placement=placement;activatePane(pane);return;
    }
    const cell=el('div',undefined,'am-pane-cell'),header=el('div',undefined,'am-pane-header');
    const node=el('section',undefined,'am-pane-conversation');
    const chat=el('iframe',undefined,'am-pane-chat');chat.title=task.title;
    const uid=crypto.randomUUID();
    node.id='kotel-pane-'+uid;node.setAttribute('role','tabpanel');
    header.setAttribute('role','tablist');header.setAttribute('aria-label',tr('Вкладки задач'));
    const {tab:tabNode,label,close}=createTaskTab(task.title,node.id);
    label.id='kotel-tab-'+uid;
    node.setAttribute('aria-labelledby',label.id);
    tabNode.draggable=true;
    const pane={id:task.id,project:name,title:task.title,placement,cell,header,node,chat,tab:tabNode,label,close};
    header.append(paneExpandButton(()=>cell));
    cell.dataset.taskPane=task.id;
    chat.addEventListener('load',()=>{
      const child=chat.contentWindow;
      if(child?.messengerPaneAppearance){
        child.messengerPaneAppearance(document.documentElement.dataset.theme,root.dataset.chatFont);
        chat.dataset.ready='';
      }
      paneVisibility(pane,!cell.hidden&&!node.hidden);
    });
    label.onclick=()=>{
      if(draftOpen&&pane===paneActive)$('task-draft-text').focus({preventScroll:true});
      else activatePane(pane);
    };
    close.onclick=()=>closePane(pane);
    label.onkeydown=event=>{
      const ordered=openPanes(),index=ordered.indexOf(pane);
      if(event.key==='Delete'){event.preventDefault();closePane(pane);return;}
      const direction=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
      const next=direction?ordered[(index+direction+ordered.length)%ordered.length]:
        event.key==='Home'?ordered[0]:event.key==='End'?ordered.at(-1):null;
      if(!next)return;
      event.preventDefault();
      if(event.altKey&&direction)reorderPane(pane,ordered[index+direction]);
      else{
        activatePane(next);next.label.focus({preventScroll:true});
        next.label.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    };
    tabNode.ondragstart=event=>startPaneDrag(event,pane,pane.project,true);
    const canReorder=()=>paneDragging?.fromTab&&tabNode.parentNode===paneStrip&&
      pane!==paneActive&&paneDragging.task.id!==pane.id;
    tabNode.ondragover=event=>{
      if(!canReorder())return;
      event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';
      paneDropPreview.hidden=true;
      tabNode.classList.add('am-pane-drop');
    };
    tabNode.ondragleave=()=>tabNode.classList.remove('am-pane-drop');
    tabNode.ondrop=event=>{
      if(canReorder()){
        event.preventDefault();event.stopPropagation();
        const source=taskPanes.get(paneDragging.task.id);
        reorderPane(source,pane);
        finishPaneDrag();
      }
    };
    tabNode.ondragend=finishPaneDrag;
    node.append(activityLoader('am-pane-loading am-pane-frame-loading',tr('Загрузка…')),chat);
    header.hidden=true;cell.hidden=true;node.hidden=true;cell.append(header,node);
    if(placement!=='parked')paneStrip.append(tabNode);
    paneGrid.append(cell);taskPanes.set(task.id,pane);
    if(!restore)activatePane(pane);
    return pane;
  }
  function startPaneDrag(event,task,name,fromTab=false){
    if(taskWindow(task.id)){event.preventDefault();return;}
    paneDragging={task,project:name,fromTab};
    $('task-layout').classList.add('am-pane-dragging');
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData('text/plain',task.id);
  }
  function finishPaneDrag(){
    if(!paneDragging)return;
    paneDragging=null;
    if(paneDropPreview)paneDropPreview.hidden=true;
    const layout=$('task-layout');
    layout.classList.remove('am-pane-dragging');
    layout.querySelectorAll('.am-pane-drop').forEach(node=>node.classList.remove('am-pane-drop'));
    renderMachines();
  }
  function installPaneDropTargets(){
    const layout=$('task-layout');
    paneDropPreview=el('div',undefined,'am-pane-preview');
    paneDropPreview.hidden=true;paneDropPreview.setAttribute('aria-hidden','true');
    layout.append(paneDropPreview);
    function dropEdge(event,file){
      if((!paneDragging&&!file)||draftOpen||expandedPane)return;
      const onToolbar=event.target.closest('.am-task-toolbar')&&!event.target.closest('#list-toggle');
      const cell=event.target.closest('.am-pane-cell')||(onToolbar&&!paneActive?.cell.hidden?paneActive?.cell:null);
      const chat=cell||event.target.closest('.am-chat')||(onToolbar?layout.querySelector('.am-chat'):null);
      const id=cell?.dataset.taskPane||selectedTask;
      if(!chat||!id||id===paneDragging?.task.id||cell===file?.group.cell||(!cell&&(selectedShared||!selectedTaskRow())))return;
      const body=chat.getBoundingClientRect();
      const header=cell?.querySelector('.am-pane-header:not([hidden])')||layout.querySelector('.am-task-toolbar');
      const top=header.getBoundingClientRect().top;
      const rect=new DOMRect(body.left,top,body.width,body.bottom-top);
      const x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;
      if(x<0||x>=1||y<0||y>=1)return;
      const onHeader=onToolbar||event.target.closest('.am-pane-header');
      let edge=x<0.5?'left':'right';
      if(!onHeader&&x>=0.25&&x<0.75){
        if(y<0.25)edge='top';
        else if(y>=0.75)edge='bottom';
      }
      return {edge,id,rect};
    }
    function fileTabTarget(event){
      const tab=event.target.closest('.am-pane-tab');
      return tab&&window.messengerFileContent?.(tab)?tab:null;
    }
    window.messengerFinishFileDrag=()=>{
      paneDropPreview.hidden=true;
      layout.querySelectorAll('.am-pane-drop').forEach(node=>node.classList.remove('am-pane-drop'));
    };
    function splitWorkspace(id,edge,added){
      const keep=new Set(workspacePanes().filter(pane=>!pane.cell.hidden&&pane.id!==added).map(pane=>pane.id));
      keep.add(id);
      const existing=trimPaneTree(paneTree,keep);
      const base=paneGroup('x',[existing,...keep].filter(Boolean));
      const split=paneGroup(edge==='left'||edge==='right'?'x':'y',
        edge==='left'||edge==='top'?[added,id]:[id,added]);
      return mapPaneTree(base,id,split);
    }
    layout.addEventListener('dragover',event=>{
      const file=window.taskFiles.dragged();
      if(!paneDragging&&!file)return;
      if(file)window.messengerFinishFileDrag();
      const anchor=file&&fileTabTarget(event);
      const drop=!anchor&&dropEdge(event,file);
      paneDropPreview.hidden=!drop;
      if(!drop&&!anchor)return;
      event.preventDefault();event.dataTransfer.dropEffect='move';
      if(anchor){anchor.classList.add('am-pane-drop');return;}
      const {rect,edge}=drop,bounds=layout.getBoundingClientRect();
      const inline=edge==='left'||edge==='right';
      const width=inline?rect.width/2:rect.width,height=inline?rect.height:rect.height/2;
      paneDropPreview.style.left=rect.left-bounds.left+(edge==='right'?width:0)+'px';
      paneDropPreview.style.top=rect.top-bounds.top+(edge==='bottom'?height:0)+'px';
      paneDropPreview.style.width=width+'px';paneDropPreview.style.height=height+'px';
    });
    layout.addEventListener('dragleave',event=>{
      if(window.taskFiles.dragged()&&!layout.contains(event.relatedTarget))window.messengerFinishFileDrag();
      if(paneDragging&&!layout.contains(event.relatedTarget))paneDropPreview.hidden=true;
    });
    layout.addEventListener('drop',event=>{
      const file=window.taskFiles.dragged();
      if(!paneDragging&&!file)return;
      const anchor=file&&fileTabTarget(event);
      const drop=!anchor&&dropEdge(event,file);
      if(file){
        window.taskFiles.finishDrag();
        if(anchor){event.preventDefault();window.taskFiles.dropOnTab(file,anchor);return;}
        if(!drop)return;
        event.preventDefault();
        if(!paneBoard)openTaskPane(selectedTaskRow(),project);
        const {id,edge}=drop;
        const fileId='file-'+crypto.randomUUID();
        paneTree=splitWorkspace(id,edge,fileId);
        const cell=el('div',undefined,'am-pane-cell'),header=el('div',undefined,'am-pane-header');
        cell.dataset.taskPane=fileId;
        cell.append(header);
        filePanes.set(fileId,{id:fileId,cell,header});
        paneGrid.append(cell);
        window.taskFiles.dropInPane(file,cell,header);
        syncTaskPanes();
        return;
      }
      const {task,project:name}=paneDragging;
      finishPaneDrag();
      if(!drop)return;
      event.preventDefault();
      const {id,edge}=drop;
      openTaskPane(task,name,'alongside',false,splitWorkspace(id,edge,task.id),id);
    });
  }
  function taskWindow(id){
    const opened=taskWindows.get(id);
    if(opened?.closed){taskWindows.delete(id);return null;}
    return opened;
  }
  function focusTaskWindow(id){
    const opened=taskWindow(id);
    if(!opened)return false;
    if(opened===true)nativeHandlers.taskWindow.postMessage({action:'focus',id});
    else opened.focus();
    return true;
  }
  function taskIsOpen(id){
    const pane=taskPanes.get(id);
    return !!taskWindow(id)||(pane&&pane.placement!=='parked')||(!paneBoard&&!draftOpen&&!selectedShared&&selectedTask===id);
  }
  function openTaskWindow(task,name){
    if(taskIsOpen(task.id))return;
    const {id,title}=task;
    if(nativeHandlers?.taskWindow){
      taskWindows.set(id,true);
      nativeHandlers.taskWindow.postMessage({action:'open',id,project:name,title});
      return;
    }
    const query=new URLSearchParams({task:id,project:name});
    const opened=window.open('/task-pane?'+query+(token?'#'+token:''),'_blank','popup,resizable,width=860,height=720');
    if(opened)taskWindows.set(id,opened);
    else showError(Error(tr('Не удалось открыть отдельное окно')));
  }
  window.messengerTaskWindowClosed=(id,failed)=>{
    taskWindows.delete(id);
    if(failed)showError(Error(tr('Не удалось открыть отдельное окно')));
  };
  function taskMenu(event,t,p,name,inArchive=false){
    event.preventDefault();
    // Unchanged rows keep their listeners across refreshes. The underlying
    // stop request can advance even when its short label stays the same.
    if(!p){
      const current=taskRows(taskListView(name)).find(task=>task.id===t.id);
      if(!current)return;
      t=current;
    }
    if(p){
      const snapshot=taskListView(name)?.shared?.find(peer=>peer.peer===p.peer);
      const current=snapshot?.tasks.find(task=>task.id===t.id);
      if(!current)return;
      p=snapshot;t=current;
    }
    const target=taskEditTarget(t,p,name);
    const entries=[];
    if(target||(!p&&!t.remote?.from)){
      entries.push({text:tr('Переименовать задачу'),pick:()=>renameTask(t,target)});
    }
    if(!p&&canStopTask(t)){
      const progress=stopProgress(t);
      if(progress){
        popMenu(event.clientX,event.clientY,[],{task:t.id,text:stopMessage(progress)});
        return;
      }
      entries.push({text:tr('Остановить задачу'),pick:()=>stopTask(t,name)});
    }
    const interrupted=t.state==='blocked'||t.state==='interrupted';
    if(!p&&(interrupted||taskUnreachable(t))){
      entries.push({text:tr('Закрыть задачу'),pick:()=>closeHere(t,name)});
    }
    if(p&&interrupted){
      entries.push({text:tr('Скрыть на этом компьютере'),pick:()=>askRemoveTask(t,p,name)});
    }
    if((target||(!p&&!t.remote?.from))&&finishedStates.includes(t.state)&&(!target||target.finishedAt)){
      if(t.archived){
        entries.push({text:tr('Восстановить из архива'),pick:()=>changeTaskArchive(t,name,'restore',target)});
        if(!target&&inArchive)entries.push({text:tr('Убрать из архива навсегда'),pick:()=>{
          askConfirm(tr('Убрать задачу из архива?'),tr('Карточка исчезнет из списков после синхронизации. Переписка, файлы и статистика сохранятся.'),tr('Убрать из архива'),()=>changeTaskArchive(t,name,'remove'));
        }});
      }else entries.push({text:tr('Отправить в архив'),pick:()=>changeTaskArchive(t,name,'archive',target)});
    }else if(!t.archived&&(finishedStates.includes(t.state)||(p&&!interrupted&&sharedLost(t,p)))){
      entries.push({text:tr('Удалить из списка'),pick:()=>askRemoveTask(t,p,name)});
    }
    if(taskSidebarPreview&&!p&&!taskIsOpen(t.id)){
      if(entries.length)entries.push({separator:true});
      entries.push({text:tr('Открыть во вкладке'),pick:()=>{if(!taskIsOpen(t.id))openTaskPane(t,name);}},
        {text:tr('Открыть рядом'),pick:()=>{if(!taskIsOpen(t.id))openTaskPane(t,name,'alongside');}},
        {text:tr('Открыть в окне'),pick:()=>openTaskWindow(t,name)});
    }
    popMenu(event.clientX,event.clientY,entries);
  }
  let taskEditNotices=[],taskEditRead=null,taskEditAcknowledging=false,taskEditRetryAt=0;
  const taskEditsSubmitting=new Map();
  const taskEditPendingMessage=()=>tr('Ожидаем подтверждения изменения от компьютера-источника');

  function taskEditTarget(task,peer,name){
    if(peer)return task.edit?{peer:peer.peer,task:task.id,edit:task.edit,finishedAt:task.finished_at}:null;
    const mirror=taskListView(name)?.mirror_edits?.[task.id];
    return mirror?{peer:mirror.peer,task:mirror.task,edit:mirror.edit,finishedAt:mirror.finished_at}:null;
  }

  async function submitRemoteTaskEdit(target,change){
    if(paneHost)return paneHost.messengerSubmitRemoteTaskEdit(target,change);
    const {peer,task}=target;
    if([...taskEditsSubmitting.values(),...taskEditNotices].some(edit=>edit.peer===peer&&edit.task===task&&edit.state==='pending')){
      throw Error(taskEditPendingMessage());
    }
    const id=crypto.randomUUID(), submission={peer,task,state:'pending'};
    taskEditsSubmitting.set(id,submission);
    try{
      await postAPI('/api/task-metadata-submit',{id,peer,task,...change});
      submission.recheckAt=Date.now();
    }catch(error){
      if(error.state!=='unconfirmed'){
        taskEditsSubmitting.delete(id);
        throw error;
      }
      showError(error);
      submission.error=actionError;
      // A timed-out POST may still reach the client. Keep checking its receipt
      // without issuing another POST, even if an early snapshot has no row.
      submission.recheckAt=Date.now()+15000;
    }finally{
      if(taskEditRead)await taskEditRead;
      void readTaskEditNotices();
    }
  }
  if(!paneHost)window.messengerSubmitRemoteTaskEdit=submitRemoteTaskEdit;

  function readTaskEditNotices(){
    if(taskEditRead||taskEditAcknowledging||document.hidden||Date.now()<taskEditRetryAt)return;
    taskEditRead=syncTaskEditNotices().finally(()=>{taskEditRead=null;});
  }

  async function syncTaskEditNotices(){
    try{
      const {result}=await postAPI('/api/task-metadata-notices',{});
      if(!Array.isArray(result))return;
      const ids=new Set(result.map(edit=>edit.id));
      const committed=new Set(taskEditNotices.filter(edit=>edit.state==='committed').map(edit=>edit.id));
      let changed=JSON.stringify(taskEditNotices)!==JSON.stringify(result);
      taskEditNotices=result;
      for(const [id,submission] of taskEditsSubmitting){
        if(ids.has(id)){
          if(submission.error&&submission.error===actionError){actionError=null;changed=true;}
          // Keep the in-flight guard until the submit call settles.
          if(submission.recheckAt)taskEditsSubmitting.delete(id);
        }else if(submission.recheckAt<=Date.now())taskEditsSubmitting.delete(id);
      }
      if(changed)renderToasts();
      if(result.some(edit=>edit.state==='committed'&&!committed.has(edit.id))){
        viewSignature='';void refresh();void loadProjectActivity();
      }
    }catch(error){
      // Keep the last snapshot and give an older background client time to restart.
      if(error.state==='client_outdated')taskEditRetryAt=Date.now()+30000;
    }
  }

  async function dismissTaskEditNotice(edit){
    if(taskEditAcknowledging)return;
    taskEditAcknowledging=true;renderToasts();
    try{
      if(taskEditRead)await taskEditRead;
      await postAPI('/api/task-metadata-ack',{id:edit.id,state:edit.state});
    }catch(error){showError(error);}
    finally{taskEditAcknowledging=false;renderToasts();void readTaskEditNotices();}
  }

  if(!paneHost){
    setInterval(readTaskEditNotices,3000);
    document.addEventListener('visibilitychange',readTaskEditNotices);
  }

  function renameTask(task,target){
    const field=el('input');
    field.type='text';field.value=task.title;field.maxLength=120;
    field.setAttribute('aria-label',tr('Название задачи'));
    askConfirm(tr('Переименовать задачу'),'',tr('Сохранить'),async()=>{
      if(target)return submitRemoteTaskEdit(target,{action:'rename',previous:task.title,title:field.value,version:target.edit.title});
      await postAPI('/api/task-rename',{task:task.id,previous:task.title,title:field.value});
      viewSignature='';await refresh();loadProjectActivity();
    },true);
    $('confirm-text').append(field);field.select();
    field.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!event.isComposing&&field.value.trim())$('confirm-go').click();
    });
  }
  function askRemoveTask(t,p,name){
    const text=p?tr('Задача пропадёт из списка на этом компьютере. У других она останется, пока её не удалят на компьютере «')+p.name+'».'
      :tr('Задача пропадёт из списка на всех компьютерах сети. Её история останется в базе этого компьютера.');
    askConfirm(tr('Удалить задачу из списка?'),text,tr('Удалить'),async()=>{
      await postAPI('/api/task-hide',{peer:p?.peer||'',task:t.id});
      if(p){if(selectedShared?.peer===p.peer&&selectedShared?.id===t.id)selectedShared=null;}
      else{
        taskHistories.get(name)?.rows.delete(t.id);
        if(selectedTask===t.id){selectedTask='';feed=null;feedSignature='';}
      }
      viewSignature='';await refresh();loadProjectActivity();
    });
  }
  async function changeTaskArchive(task,name,action,target){
    try{
      if(target)return await submitRemoteTaskEdit(target,{action,finished_at:target.finishedAt,version:target.edit.archive});
      await postAPI('/api/task-archive',{task:task.id,action,version:task.archive_version||0});
      taskHistories.delete(name);
      if(action==='remove'&&selectedTask===task.id){selectedTask='';feed=null;feedSignature='';}
      viewSignature='';await refresh();loadProjectActivity();
      if(action==='restore'&&selectedTask===task.id)await loadFeed();
    }catch(error){
      if(action==='remove')throw error;
      showError(error);
    }
  }
  function coordinatorName(client){
    const c=(client||'').toLowerCase();
    if(c.includes('codex'))return ['codex','Codex'];
    if(c.includes('cursor')||/^grok[ _-]build/.test(c))return ['cursor',names.cursor];
    if(c.includes('antigravity')||c==='agy')return ['antigravity',antigravityName];
    if(c.includes('claude')||!c||c==='coordinator')return ['claude','Claude'];
    return ['',client];
  }
  function agentState(a){
    if(!online)return ['offline',tr('Нет связи')];
    if(a.running>0)return ['run',a.running>1?tr('Работает (')+a.running+')':tr('Работает')];
    if(a.waiting_owner>0)return ['wait',tr('Ждёт ответа')];
    return ['idle',tr('Свободен')];
  }
  let splitProjects=[],auxActivity=null,auxError='',auxRequest=null,auxTaskScope='';
  const groupSelect=$('sidebar-group');
  const savedGrouping=recall('kotel-sidebar-group');
  if([...groupSelect.options].some(option=>option.value===savedGrouping))groupSelect.value=savedGrouping;
  const collapsedFolders=new Set();
  const sidebarSnapshots=new Map(),collapsedComputers=new Set();
  let sidebarProject='',sidebarRequest=null,draftOpen=false,draftSending=false,draftAttempt=null,submittedTask='';
  let draftOutgoing=null;
  let composerDictation=null,conversationAudio=null;
  function sidebarProjects(){
    return sidebarProject?[sidebarProject]:(view?.projects||[]).map(entry=>entry.name);
  }
  async function loadSidebarProjects(){
    if(sidebarRequest||!online||(document.hidden&&!conversationAudio?.watch))return;
    const names=(conversationAudio?.watch?(view?.projects||[]).map(entry=>entry.name):sidebarProjects()).filter(name=>name!==project),scope=names.map(taskWindowQuery);
    if(!names.length)return;
    sidebarRequest=Promise.allSettled(names.map(async(name,index)=>{
      const query=new URLSearchParams(scope[index]);
      query.set('history','1');
      const snapshot=await api('/api/project-activity?'+query,4500);
      if(snapshot.project!==name||taskWindowQuery(name)!==scope[index])return;
      sidebarSnapshots.set(name,{snapshot,scope:scope[index]});
      conversationAudio?.observe(snapshot);
      syncTaskHistory(snapshot);
    }));
    await sidebarRequest;
    sidebarRequest=null;
    renderMachines();renderTaskList();
  }
  function projectOptions(select,options,value,disabled=false){
    if(select.options.length!==options.length||options.some(([value,label],i)=>select.options[i].value!==value||select.options[i].textContent!==label)){
      select.replaceChildren(...options.map(([value,label])=>{
        const option=el('option',label);option.value=value;return option;
      }));
    }
    select.value=value;
    if(select.disabled!==disabled)select.disabled=disabled;
  }
  function updateSplitProjects(next){
    const before=statsProjectScope();
    splitProjects=next;
    if(!splitProjects.includes(statsProject))statsProject='';
    if(!next.length){auxRequest?.controller.abort();auxRequest=null;auxActivity=null;auxError='';auxTaskScope='';}
    for(const name of taskHistories.keys())if(name!==project&&!next.includes(name))taskHistories.delete(name);
    updateStatsProjectScope(before);
  }
  function passiveProject(){return splitProjects.find(name=>name!==project)||'';}
  async function loadProjectActivity(){
    if(taskSidebarPreview)return loadSidebarProjects();
    const name=passiveProject();
    const scope=auxTaskQuery();
    if(auxRequest?.name===name&&auxRequest.scope===scope)return;
    auxRequest?.controller.abort();
    if(!name||!online||document.hidden)return;
    if(auxError!==name)auxError='';
    const controller=new AbortController(),request={name,scope,controller};
    auxRequest=request;
    const timeout=setTimeout(()=>controller.abort(),4500);
    try{
      const q=new URLSearchParams(scope||{project:name});
      if(scope)q.set('history','1');
      const result=await api('/api/project-activity?'+q,4500,controller.signal);
      if(passiveProject()!==name||auxTaskQuery()!==scope||auxRequest!==request)return;
      if(result.project!==name)throw Error('unexpected project activity');
      auxActivity=result;auxTaskScope=scope;auxError='';
      if(scope){syncTaskHistory(result);syncStopSubmissions(result.tasks);}
    }catch(_){
      if(passiveProject()!==name||auxTaskQuery()!==scope||auxRequest!==request)return;
      if(auxActivity?.project===name)auxActivity=null;
      auxError=name;
    }finally{
      clearTimeout(timeout);
      if(auxRequest===request){auxRequest=null;renderMachines();if(scope)renderTaskList();}
    }
  }
  function projectTitle(name){return view?.projects.find(p=>p.name===name)?.title||name;}
  function renderProjects(){
    const options=view?view.projects.map(p=>[p.name,p.title||p.name]):[['',offlineReason?tr('Проекты недоступны'):tr('Загружаем проекты…')]];
    if(taskSidebarPreview){
      if(view&&!options.some(([name])=>name===sidebarProject))sidebarProject='';
      $('project-heading').textContent=sidebarProject?projectTitle(sidebarProject):tr('Проекты');
      $('project-count').hidden=!view||!!sidebarProject;
      $('project-count').textContent=view?String(view.projects.length):'';
      $('split-projects').hidden=true;
      projectOptions($('project-select'),view?[['__all',tr('Все проекты')],...options,['__new',tr('Новый проект')]]:options,view?sidebarProject||'__all':'',!view);
      $('task-new').disabled=!view?.projects.length;
      $('project-new').disabled=!view||!online;
      syncSelects();
      return;
    }
    const canSplit=!!view&&options.length>1&&options.some(([name])=>name===project);
    if(splitProjects.length){
      const other=options.find(([name])=>name===passiveProject())?.[0]||options.find(([name])=>name!==project)?.[0];
      if(!canSplit)updateSplitProjects([]);
      else if(!splitProjects.includes(project)||!splitProjects.includes(other)){
        updateSplitProjects(splitProjects[1]===project?[other,project]:[project,other]);
        loadProjectActivity();
      }
    }
    const split=splitProjects.length>0;
    const toggle=$('split-projects');
    toggle.hidden=!canSplit;
    toggle.setAttribute('aria-pressed',String(split));
    $('project-heading').textContent=split?tr('Проекты'):tr('Проект');
    root.classList.toggle('am-split-projects',split);
    $('project-column-second').hidden=!split;
    $('project-column-first').toggleAttribute('data-active-project',split&&splitProjects[0]===project);
    $('project-column-second').toggleAttribute('data-active-project',split&&splitProjects[1]===project);
    if(split){
      projectOptions($('project-select'),options.filter(([name])=>name!==splitProjects[1]),splitProjects[0]);
      projectOptions($('project-select-second'),options.filter(([name])=>name!==splitProjects[0]),splitProjects[1]);
    }else{
      if(view)options.push(['__new',tr('Новый проект')]);
      projectOptions($('project-select'),options,project||(view?'__new':''),!view);
    }
    syncSelects();
  }
  // A right-click menu; entries are actions or separators.
  function popMenu(x,y,entries,status=null,device='',trigger=null){
    if(!entries.length&&!status&&!device)return;
    let menu=$('device-menu');
    if(!menu){
      // A manual popover: an automatic one closes on the same right click
      // that opened it.
      menu=el('div',undefined,'am-select-menu am-context-menu');menu.id='device-menu';menu.setAttribute('popover','manual');menu.tabIndex=-1;root.append(menu);
      const close=()=>{if(menu.matches(':popover-open'))menu.hidePopover();};
      document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))close();});
      menu.addEventListener('keydown',e=>{
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();menu.returnFocus?.focus();return;}
        const direction=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0;
        if(!direction)return;
        const options=[...menu.querySelectorAll('button[role^=menuitem]:not(:disabled)')];
        if(!options.length)return;
        e.preventDefault();
        const index=options.indexOf(document.activeElement);
        options[(index<0?(direction>0?0:options.length-1):(index+direction+options.length)%options.length)].focus();
      });
      menu.addEventListener('focusout',e=>{if(!menu.contains(e.relatedTarget))close();});
      menu.addEventListener('toggle',()=>{
        if(menu.matches(':popover-open'))return;
        if(menu.returnFocus?.getAttribute('aria-controls')===menu.id)menu.returnFocus.setAttribute('aria-expanded','false');
      });
      window.addEventListener('blur',close);
      window.addEventListener('resize',close);
    }
    const layer=trigger?.closest('dialog[open]')||root;
    if(menu.parentElement!==layer)layer.append(menu);
    const items=[];
    for(const it of entries){
      if(it.separator){items.push(el('hr',undefined,'am-context-divider'));continue;}
      const item=contextMenuItem(menu,it.text,it.pick);
      if(it.detail){
        const detail=el('span',it.detail,'am-small am-muted am-menu-option-detail');
        detail.id='device-menu-detail-'+items.length;
        const copy=el('span',undefined,'am-menu-option-copy');
        const label=el('span',it.text);
        if(it.accessMode)label.dataset.accessMode=it.accessMode;
        copy.append(label,detail);
        item.replaceChildren(copy);
        item.setAttribute('aria-label',it.text);
        item.setAttribute('aria-describedby',detail.id);
      }
      if(typeof it.selected==='boolean'){
        item.setAttribute('role','menuitemradio');
        item.setAttribute('aria-checked',String(it.selected));
        if(it.selected){const mark=el('span',undefined,'am-select-check');mark.append(svgIcon(['M6 12.5l4.5 4.5L19 7.5']));item.append(mark);}
      }
      items.push(item);
    }
    menu.setAttribute('role',status?'status':'menu');
    menu.dataset.stopTask=status?.task||'';
    menu.replaceChildren(...(status?[el('div',status.text,'am-context-status')]:items));
    if(device){
      const footer=el('div',undefined,'am-context-device am-version-row');
      footer.dataset.device=device;
      menu.append(footer);
      renderDeviceMenuFooter(footer);
    }
    menu.returnFocus=trigger;
    menu.showPopover();
    if(trigger?.getAttribute('aria-controls')===menu.id)trigger.setAttribute('aria-expanded','true');
    menu.style.left=Math.max(0,Math.min(x,window.innerWidth-menu.offsetWidth))+'px';
    menu.style.top=Math.max(0,Math.min(y,window.innerHeight-menu.offsetHeight))+'px';
    const initialItem=device?null:(menu.querySelector('[aria-checked=true]')||menu.querySelector('button[role^=menuitem]:not(:disabled)'));
    (initialItem||menu).focus({preventScroll:true});
  }
  function contextMenuItem(menu,text,pick){
    const item=el('button',text,'am-select-option');item.type='button';item.setAttribute('role','menuitem');
    item.onclick=()=>{menu.hidePopover();pick();};
    return item;
  }
  function deviceMenu(d,x,y,can){
    const peer=(server?.peers||[]).find(other=>other.id===d.id);
    if(!peer)return;
    const items=[];
    const add=(text,pick)=>items.push({text,pick});
    if(can.revoke)add(tr('Отозвать устройство'),()=>{revokeAsk=d.id;clearTimeout(revokeTimer);revokeTimer=setTimeout(()=>{revokeAsk='';renderMachines();},8000);renderMachines();$('machines').querySelector('[data-key="'+CSS.escape('revoke-yes-'+d.id)+'"]')?.focus();});
    popMenu(x,y,items,null,peer.id);
  }
  function renderDeviceMenuFooter(footer=$('device-menu')?.matches(':popover-open')?$('device-menu').querySelector('.am-context-device'):null){
    if(!footer)return;
    const device=footer.dataset.device;
    const local=device==='local';
    const peer=local?null:server?.peers?.find(item=>item.id===device);
    const version=local?($('app-installed-version').textContent||versionName(clientInfo?.window_version||'')):(peer?versionName(peerInstalledVersion(peer)||''):'');
    const menu=footer.parentNode,mark=local||peer?updateMark(peer):null;
    const installed=local?(macUpdate?.installedVersion||selfUpdate?.installed_version||clientInfo?.window_version):peer&&peerInstalledVersion(peer);
    const original=$('app-update-button');
    let caption='',pick=null;
    const checking=updateCheckScope===device,inProgress=updateInProgress(mark);
    const upToDate=knownUpdate&&installed&&installed!=='dev'&&(local||peerFresh(peer||{}))&&!versionOlder(installed,knownUpdate);
    if(checking){
      caption=tr('Проверка обновлений…');
    }else if(inProgress){
      const state=updatePresentation(peer,mark);
      caption=state.canCancel?tr('Отменить обновление'):state.caption;
      if(state.canCancel)pick=()=>void cancelUpdate(state);
    }else if(local&&!original.hidden&&(original.disabled||!upToDate)){
      caption=original.title;
      if(!original.disabled)pick=()=>original.click();
    }else if(peer){
      const newest=peerUpdateOffer(peer,installed,mark);
      if(newest){
        caption=tr('Обновить версию');
        pick=()=>confirmPeerUpdate(peer,newest);
      }
    }
    if(!caption&&upToDate){
      caption=tr('Установлена последняя версия');
    }
    const label=el('span',version||'—','am-version');
    label.title=version?tr('Версия ')+version.replace(/^v/,''):tr('Версия неизвестна');
    if(!label.isEqualNode(footer.firstChild))footer.replaceChildren(label);
    if(!caption){
      caption=tr('Проверить обновления');
      if(!updateCheckScope&&!localUpdateRunning()&&(local||peerFresh(peer||{}))){
        pick=()=>void manualUpdateCheck(device);
      }
    }
    const previous=menu.querySelector('[data-device-update]');
    if(previous?.textContent===caption&&(previous.tagName==='BUTTON')===!!pick){
      if(pick)previous.onclick=()=>{menu.hidePopover();pick();};
      return;
    }
    const next=pick?contextMenuItem(menu,caption,pick):el('div',caption,'am-context-status');
    next.dataset.deviceUpdate='';
    const restoreFocus=previous===document.activeElement;
    if(restoreFocus)menu.focus({preventScroll:true});
    previous?.remove();
    footer.before(next);
    if(restoreFocus&&pick)next.focus({preventScroll:true});
  }
  // Asking another computer to update itself (T-078). Its answers arrive
  // with the server status and show as notices in the window;
  // the card only says while it is under way.
  async function requestUpdate(peer){
    const network=updateNetwork();
    try{
      const answer=await postAPI('/api/server-action',{action:'update',device:peer.id},28000);
      if(answer?.result&&network===updateNetwork())server=answer.result;
      return '';
    }catch(error){
      addNotice('refused-'+peer.id+'-'+Date.now(),'bad',(peer.name||'')+tr(' не обновлён'),capital(error.message));
      return capital(error.message);
    }finally{renderMachines();}
  }
  // The broker wakes all open windows when the same request changes phase.
  // Keep the last snapshot across ordinary server/status refreshes.
  let updateBoard=null,watchingUpdates=false,watchRetry=0;
  function updateNetwork(){
    return (server?.host?.running?server.host.broker_id:server?.member?.broker_id)||'';
  }
  function watchUpdateBoard(){
    if(watchingUpdates||document.hidden||!updateNetwork()||Date.now()<watchRetry)return;
    watchingUpdates=true;
    (async()=>{
      try{
        while(!document.hidden&&updateNetwork()){
          const network=updateNetwork(),cursor=updateBoard?.broker===network?updateBoard.cursor:'';
          const {result}=await postAPI('/api/server-action',{action:'update-watch',cursor},18000);
          if(network!==updateNetwork())continue;
          if(!result?.cursor||result.broker!==network)throw Error('unsupported');
          if(result.cursor!==cursor){updateBoard=result;renderMachines();}
        }
      }catch(_){watchRetry=Date.now()+15000;}
      finally{watchingUpdates=false;}
    })();
  }
  function sharedUpdate(device){
    if(!updateBoard||updateBoard.broker!==updateNetwork())return null;
    return updateBoard.marks?.[device||updateBoard.self];
  }
  function updateInProgress(mark){
    return mark?.state==='waiting'||mark?.state==='queued'||mark?.state==='updating';
  }
  function updateMark(peer){
    const device=peer?.id||'', shared=sharedUpdate(device);
    const own=peer?(server?.updates||[]).find(x=>x.computer===device&&!x.stale):view?.local_update;
    const pending=peer?(peer.update_pending?{state:'queued',id:peer.update_request_id}:null):
      {state:view?.pending_update,id:view?.pending_update_id};
    const reply=own?.request_id?{state:own.state,id:own.request_id,version:own.version}:null;
    const final=reply&&!updateInProgress(reply);
    // The notice and update watch arrive independently. An exact reply
    // supersedes a lagging snapshot, without closing a different request.
    if(reply?.id&&reply.id===shared?.id){
      if(final||reply.state==='updating'&&(shared.state==='legacy'||updateInProgress(shared)))return reply;
    }
    if(shared&&shared.state!=='legacy'){
      // The initiating window can lead the broker by one exchange.
      const newer=peer&&reply?.state==='waiting'&&reply.id!==shared.id&&Date.parse(own.updated_at)>=shared.at*1000;
      if(!newer){
        if(updateInProgress(shared)){
          if(shared.state==='waiting'&&Date.now()-shared.at*1000>=900000)return null;
          return shared;
        }
        if(peer||!pending.id||shared.id===pending.id)return shared;
      }
    }
    if(peer&&updateInProgress(reply))return reply;
    if(updateInProgress(pending)&&(!final||reply.id!==pending.id))return pending;
    return final?reply:null;
  }
  const updateCancelAttempts=new Map();
  function cancelUpdateKey(broker,device,id){return JSON.stringify([broker,device,id]);}
  function updatePresentation(peer,mark){
    const broker=updateNetwork(),device=peer?.id||'';
    const key=cancelUpdateKey(broker,device,mark.id);
    const attempt=updateCancelAttempts.get(key);
    const queued=server?.update_cancellations?.some(r=>r.device===device&&r.request_id===mark.id);
    const installing=mark.state==='updating';
    if(!installing&&(attempt||queued)){
      const caption=attempt==='sending'?tr('Отправляем запрос на отмену…'):
        queued||attempt==='queued'?tr('Отмена запрошена, ждём подтверждения'):tr('Проверяем, принят ли запрос на отмену…');
      return {caption,cancelling:true,canCancel:false};
    }
    const caption=installing?tr('Обновление устанавливается'):mark.state==='waiting'?tr('Обновление запрошено'):tr('Ждёт обновления');
    // The update board can confirm the queue while the roster is delayed.
    const canCancel=!installing&&!!mark.id&&(!peer||supportsUpdateBuild(peer.version,100));
    return {caption,canCancel,key,device,broker,requestID:mark.id};
  }
  async function cancelUpdate({key,device,broker,requestID}){
    if(updateCancelAttempts.has(key)||broker!==updateNetwork())return;
    updateCancelAttempts.set(key,'sending');renderMachines();
    try{
      await postAPI('/api/server-action',{action:'cancel-update',device,broker,request_id:requestID},28000);
      updateCancelAttempts.set(key,'queued');
    }catch(error){
      updateCancelAttempts.set(key,'unknown');
      addNotice('cancel-'+requestID,'bad',tr('Отмена обновления'),capital(error.message));
    }
    renderMachines();void loadServer();
  }
  function updateControl(peer,mark){
    const state=updatePresentation(peer,mark),{caption,canCancel}=state;
    if(state.cancelling){
      const status=el('span',undefined,'am-update-icon am-update-wait am-update-cancelling');
      status.title=caption;status.setAttribute('role','img');status.setAttribute('aria-label',caption);
      status.append(updateProgressIcon());
      status.addEventListener('click',e=>e.stopPropagation());
      return status;
    }
    const b=el(canCancel?'button':'span',undefined,'am-update-icon am-peer-update '+(canCancel?'am-update-cancel':'am-update-wait'));
    const label=canCancel?tr('Отменить обновление'):caption;
    b.title=label;b.setAttribute('aria-label',label);
    b.append(updateProgressIcon());
    if(!canCancel){b.setAttribute('role','img');return b;}
    b.setAttribute('aria-description',caption);
    b.type='button';b.dataset.key='cancel-update-'+(peer?.id||'local');
    // DOM equality must include the cancellation target when a row is reused.
    b.dataset.cancelTarget=state.key;
    b.append(svgIcon(closeIconPaths));
    b.addEventListener('keydown',e=>e.stopPropagation());
    b.addEventListener('click',e=>{e.stopPropagation();void cancelUpdate(state);});
    return b;
  }
  const notices=[],noticeSince=Date.now(),noticeHome=$('notices').parentNode;
  const noticePreference='messenger-notice-dismissal',noticeDuration=8000;
  let noticeMode=recall(noticePreference)||'manual';
  const waitingUpdateNotices=new Map();
  function closedNotices(){try{return JSON.parse(localStorage.getItem('messenger-notices-closed')||'{}')||{};}catch(_){return {};}}
  // T-181: no scroll of their own; at most noticeLimit are shown and a new
  // one pushes out the oldest, which then counts as closed.
  const noticeLimit=3;
  function closeNotice(key){
    const i=notices.findIndex(n=>n.key===key);
    if(i>=0){clearTimeout(notices[i].timer);notices.splice(i,1);}
    const closed=closedNotices(),cut=Date.now()-2*24*3600*1000;closed[key]=Date.now();
    for(const k of Object.keys(closed))if(closed[k]<cut)delete closed[k];
    remember('messenger-notices-closed',JSON.stringify(closed));
    const cards=$('notice-cards');
    cards.querySelector('[data-key="'+CSS.escape(key)+'"]')?.remove();
    cards.hidden=!cards.childElementCount;
  }
  function scheduleNoticeClose(notice){
    clearTimeout(notice.timer);
    if(noticeMode!=='automatic')return;
    notice.timer=setTimeout(()=>{
      const card=$('notices').querySelector('[data-key="'+CSS.escape(notice.key)+'"]');
      if(card?.matches(':hover,:focus-within'))scheduleNoticeClose(notice);
      else closeNotice(notice.key);
    },noticeDuration);
  }
  function addNotice(key,kind,title,text,action=null){
    if(notices.some(n=>n.key===key)||closedNotices()[key])return;
    const notice={key,kind,title,text:text||'',action};
    notices.push(notice);scheduleNoticeClose(notice);
    while(notices.length>noticeLimit)closeNotice(notices[0].key);
    renderNotices();
  }
  function updateNotice(kind,title,text='',action=null){
    const key='manual-update-check';
    const index=notices.findIndex(n=>n.key===key);
    if(index>=0){clearTimeout(notices[index].timer);notices.splice(index,1);}
    if(title){
      const notice={key,kind,title,text,action:action&&{label:tr('Обновить'),run:action}};
      notices.push(notice);
      if(kind!=='updating'&&!action)scheduleNoticeClose(notice);
      if(notices.length>noticeLimit)closeNotice(notices[0].key);
    }
    renderNotices();
  }
  function collectNotices(){
    // T-129: the background program was started inside an agent's sandbox.
    if(clientInfo?.sandbox)addNotice('sandbox-'+(clientInfo.client_version||''),'bad',tr('Kotel запущен из песочницы агента'),tr('Исполнители унаследуют её: без сети и без части папок, даже с «Любыми командами». Закройте Kotel полностью и откройте его снова сами, не из агента.'));
    const names=Object.fromEntries((server?.peers||[]).map(p=>[p.id,p.name]));
    const showUpdate=(u,name,source)=>{
      const at=Date.parse(u.updated_at);
      if(!(Date.now()-at<24*3600*1000))return;
      const key='update-'+u.request_id+'-'+(u.stale?'stale':u.state);
      // A waiting row keeps its original timestamp when it becomes stale.
      const observedWaiting=waitingUpdateNotices.get(source)===u.request_id;
      if(u.state==='waiting'&&!u.stale)waitingUpdateNotices.set(source,u.request_id);
      else waitingUpdateNotices.delete(source);
      if(u.stale){
        if(at>=noticeSince||observedWaiting)addNotice(key,'bad',name+tr(' не ответил об обновлении'),tr('Проверьте, что программа там запущена, и попросите ещё раз.'));
      }else if(u.state==='done'&&at>=noticeSince-60000){
        const same=/последн/i.test(u.text||'');
        addNotice(key,same?'info':'good',same?name+tr(': уже последняя версия'):name+tr(' обновлён до ')+versionName(u.version||''),same?'':u.text||'');
      }else if(u.state==='queued'&&at>=noticeSince-60000)addNotice(key,'info',name+tr(' ждёт обновления'),u.text||tr('Программа обновится, когда задачи закончатся; до тех пор компьютер не берёт новых задач.'));
      else if(u.state==='cancelled'&&at>=noticeSince-60000)addNotice(key,'info',name+tr(': обновление отменено'),'');
      else if((u.state==='refused'||u.state==='failed')&&at>=noticeSince)addNotice(key,'bad',name+tr(' не обновлён'),capital(u.text||''));
    };
    for(const u of server?.updates||[])showUpdate(u,names[u.computer]||tr('Компьютер'),u.computer);
    if(view?.local_update)showUpdate(view.local_update,view.computer_name||tr('Этот компьютер'),'local');
  }
  const noticeIcons={good:'<path d="M8 12.5l2.7 2.7L16 9.8"/>',info:'<path d="M12 11v5M12 8h.01"/>',bad:'<path d="M12 7.5v5.5M12 16.5h.01"/>'};
  function noticeIcon(kind){
    const icon=kind==='updating'?updateProgressIcon():document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.setAttribute('viewBox','0 0 24 24');
    icon.setAttribute('aria-hidden','true');
    icon.classList.add('am-notice-icon');
    if(kind!=='updating')icon.innerHTML='<circle cx="12" cy="12" r="9"/>'+noticeIcons[kind];
    return icon;
  }
  function updateNoticeTooltips(){
    for(const text of $('notices').querySelectorAll('.am-notice-text')){
      if(text.clientHeight&&text.scrollHeight>text.clientHeight)text.title=text.textContent;
      else text.removeAttribute('title');
    }
  }
  function renderNotices(){
    const box=$('notices');if(!box)return;
    // Keep notice controls interactive above the modal backdrop. CSS anchors
    // them to the application viewport in either layer.
    const layer=['window-setup-dialog','settings-dialog','stats-dialog'].map($).find(dialog=>dialog?.open)||noticeHome;
    if(box.parentNode!==layer)layer.prepend(box);
    const visible=notices.filter(n=>noticeMode!=='off'||n.key==='manual-update-check'||n.key.startsWith('window-setup-test-'));
    const cards=$('notice-cards');
    cards.replaceChildren();cards.hidden=!visible.length;
    for(const n of visible){
      const card=el('div',undefined,'am-notice am-notice-'+n.kind);card.dataset.key=n.key;
      const icon=noticeIcon(n.kind);
      const body=el('div',undefined,'am-notice-body');body.append(el('span',n.title,'am-notice-title'));if(n.text)body.append(el('span',n.text,'am-small am-muted am-notice-text'));
      const close=el('button',undefined,'am-icon-btn am-close-x');close.type='button';
      close.setAttribute('aria-label',tr('Закрыть'));
      close.append(svgIcon(closeIconPaths));
      // A pointer dismissal should not move focus to a viewport overlay outside the dialog.
      close.addEventListener('mousedown',event=>{if(event.button===0)event.preventDefault();});
      close.addEventListener('click',()=>{
        if(document.activeElement===close){
          const adjacent=card.nextElementSibling||card.previousElementSibling;
          const check=tab==='server'?$('network-update-check'):close.closest('dialog[open]')?null:$('settings-open');
          const target=n.key==='manual-update-check'&&check?.offsetWidth&&!check.disabled?check:
            adjacent?.querySelector('.am-close-x')||card.closest('dialog[open]');
          target?.focus({preventScroll:true});
        }
        closeNotice(n.key);
      });
      card.append(icon,body);
      if(n.action){
        const button=el('button',n.action.label,'am-notice-action');
        button.type='button';button.onclick=n.action.run;card.append(button);
      }
      card.append(close);
      cards.append(card);
    }
    updateNoticeTooltips();
  }
  // One line per agent program, with its worker state.
  // live is false when the computer cannot be reached.
  function busyTasksByComputer(snapshot){
    const byComputer=new Map();
    if(!snapshot?.project)return byComputer;
    function add(t,computer){
      const key=computer+'\0'+t.agent;
      if(!byComputer.has(key))byComputer.set(key,[]);
      byComputer.get(key).push(t);
    }
    for(const task of snapshot.tasks||[])add(task,taskComputer(task));
    for(const peer of snapshot.shared||[]){
      for(const task of peer.tasks||[]){
        if(!activeStates.includes(task.state)||sharedLost(task,peer))continue;
        add({...sharedDisplayTask(task),shared:true},sharedRunsOn(task,peer));
      }
    }
    return byComputer;
  }
  function agentActivity(tasks){
    const active=tasks.filter(t=>activeStates.includes(t.state)&&!t.pending_launch&&!t.remote?.unaccepted&&!t.remote?.lost&&!t.remote?.silent);
    const running=active.filter(t=>t.state==='running'),waiting=active.filter(t=>t.state!=='running');
    return {running,waiting,counts:{running:running.length,waiting_owner:waiting.length}};
  }
  function sidebarTaskModel(task,requestedModel=''){
    // Shared rows already carry the worker's confirmed model in model.
    const model=task.shared?task.model:task.ran_model||requestedModel;
    return model?modelName(model).replace(/ Medium$/,' Med'):'';
  }
  function parallelAgentLine(computer,provider,state,running,waiting,name){
    const agent=shortNames[provider]||provider;
    const group=el('details',undefined,'am-agent-parallel am-agent-'+state);
    group.dataset.provider=provider;
    group.dataset.agentGroup=JSON.stringify([name,computer,provider]);
    group.addEventListener('click',event=>event.stopPropagation());
    const summary=el('summary'),label=el('span',agent,state==='run'?'am-agent-running-label':'');
    label.append(el('span',', '+tasksWord(running.length+waiting.length),'am-agent-count'));
    summary.append(label,svgIcon(['M6 9l6 6 6-6']));
    const list=el('ul',undefined,'am-agent-parallel-list');
    for(const task of [...running,...waiting]){
      const model=sidebarTaskModel(task),working=task.state==='running';
      const row=el('li',undefined,working?'am-agent-parallel-running':'am-agent-parallel-waiting');
      const modelLabel=model?el('span',model,'am-agent-model'):null;
      if(!splitProjects.length&&modelLabel&&task.title)modelLabel.title=task.title;
      const [text,status,,from]=taskStatus(task);
      if(working){
        const name=el('span',agent);
        if(modelLabel)name.append(' ',modelLabel);
        const timing=from&&Number.isFinite(Date.parse(from))?elapsedLabel(from,'','am-agent-status'):el('span',', '+text,status);
        row.append(name,timing);
      }else{
        row.title=text;
        row.append(modelLabel||el('span',agent),', ',el('span',tr('ждёт ответа')));
      }
      list.append(row);
    }
    group.append(summary,list);
    return group;
  }
  function agentLines(agents,coordinatorClient,live,computer,busyTasks,name=project){
    const lines=el('div',undefined,'am-machine-agents');
    const [coordProvider,coordLabel]=coordinatorClient!==null?coordinatorName(coordinatorClient):['',''];
    const providers=agents.map(a=>a.agent);
    // Only agents the owner keeps enabled are listed: a chat of an agent
    // that was paused or removed once used Kotel's tools, but listing
    // it showed the agent as if it were still there (owner, 2026-11-15).
    // A coordinator chat of a program that is not an agent stays listed.
    for(const provider of providers){
      const a=agents.find(x=>x.agent===provider);
      // Blue means a task is running (T-060). A chat that once used
      // Kotel's tools is listed but not lit: nothing tells whether it is
      // still open.
      const {running,waiting,counts}=agentActivity(busyTasks.get(computer+'\0'+provider)||[]);
      const [state,text]=live?agentState(counts):['offline',tr('Нет связи')];
      if(live&&running.length+waiting.length>1){
        lines.append(parallelAgentLine(computer,provider,state,running,waiting,name));
        continue;
      }
      // A busy agent says so to the right of its name: «работает» in blue,
      // «ждёт ответа» in yellow. A free agent is just its name.
      const line=el('div',undefined,'am-agent-line am-agent-'+state);line.dataset.provider=provider;
      line.title=(names[provider]||provider)+(a?': '+text:'');
      const identity=el('span',shortNames[provider]||provider,state==='run'?'am-agent-running-label':'');
      line.append(identity);
      if(state==='run'||state==='wait'){
        const task=running[0]||waiting[0],model=sidebarTaskModel(task),from=taskStart(task);
        if(model)identity.append(' ',el('span',model,'am-agent-model'));
        if(state==='run'&&!waitingForStartTime(task)&&Number.isFinite(Date.parse(from)))line.append(elapsedLabel(from,'','am-agent-status'));
        else line.append(el('span',state==='wait'?tr('ждёт ответа'):tr('работает'),'am-agent-status'));
      }else if(!live){
        line.append(el('span',tr('нет связи'),'am-agent-status'));
      }
      lines.append(line);
    }
    if(coordinatorClient!==null&&!coordProvider){
      const line=el('div',undefined,'am-agent-line am-agent-'+(live?'idle':'offline'));line.title=tr('Чат с инструментами Kotel');line.append(el('span',coordLabel));lines.append(line);
    }
    return lines;
  }
  // Agent reports age independently of authenticated contact with the server.
  const peerFresh=peer=>peer.age>=0&&peer.age<=45;
  const peerConnected=peer=>peerFresh(peer)||(Number.isFinite(peer.contact_age)&&peer.contact_age>=0&&peer.contact_age<=45);
  // machinePeers maps a network peer id to the computer's lasting id
  // (T-273), so a report that briefly lacks the lasting id keeps the card
  // in its place.
  let machineOrder=[],machinePeers={},machineOrderLoaded=false,machineOrderSave=Promise.resolve();
  try{
    const saved=JSON.parse(recall('messenger-machine-order'));
    if(Array.isArray(saved))machineOrder=saved.filter(key=>typeof key==='string');
  }catch(_){}
  function saveMachineOrder(){
    const body={order:machineOrder,peers:machinePeers};
    machineOrderSave=machineOrderSave.then(()=>postAPI('/api/machine-order',body,6000,true))
      .catch(error=>showError(error.message));
  }
  async function loadMachineOrder(){
    try{
      const saved=await api('/api/machine-order');
      if(Array.isArray(saved.order)){
        machineOrder=saved.order;
        if(saved.peers&&typeof saved.peers==='object')machinePeers=saved.peers;
      }else if(saved.order===null&&machineOrder.length){
        // Import a legacy order when the old window origin still exists.
        saveMachineOrder();
      }
    }catch(_){}
    finally{machineOrderLoaded=true;renderMachines();}
  }
  let draggedMachine='',machineDrop=null;
  const machineList=$('machines');
  function clearMachineDrop(){
    if(machineDrop)delete machineDrop.card.dataset.dropEdge;
    machineDrop=null;
  }
  function clearMachineDrag(){
    draggedMachine='';
    clearMachineDrop();
    machineList.querySelector('.am-machine-drag-image')?.classList.remove('am-machine-drag-image');
  }
  // The order key of a computer of the network: its lasting id, known now
  // or from before, else its peer id. A newly learned id is saved, and an
  // order entry saved under the peer id moves to the lasting id.
  let peerKeySave=false;
  function peerOrderKey(peer){
    const known=machinePeers[peer.id];
    if(peer.computer&&known!==peer.computer&&machineOrderLoaded){
      if(Object.keys(machinePeers).length>=500)machinePeers={};
      machinePeers={...machinePeers,[peer.id]:peer.computer};
      const at=machineOrder.indexOf(peer.id);
      if(at>=0)machineOrder=machineOrder.includes(peer.computer)?machineOrder.filter(key=>key!==peer.id):machineOrder.map(key=>key===peer.id?peer.computer:key);
      if(!peerKeySave){peerKeySave=true;queueMicrotask(()=>{peerKeySave=false;saveMachineOrder();});}
    }
    return peer.computer||machinePeers[peer.id]||peer.id;
  }
  function moveMachine(from,to,after){
    const order=[...machineList.children].map(card=>card.dataset.machineOrder).filter(key=>key!==from);
    const target=order.indexOf(to);
    if(target<0)return;
    order.splice(target+Number(after),0,from);
    machineOrder=[...order,...machineOrder.filter(key=>!order.includes(key))];
    saveMachineOrder();
    renderMachines();
  }
  machineList.addEventListener('dragstart',event=>{
    if(paneDragging)return;
    const card=event.target.closest('[draggable=true]')?.closest('[data-machine-order]');
    if(!card)return;
    draggedMachine=card.dataset.machineOrder;
    event.dataTransfer.setData('text/plain',draggedMachine);
    event.dataTransfer.effectAllowed='move';
    if(taskSidebarPreview){
      // The disclosure is a transparent button over the visible heading.
      const head=card.querySelector('.am-machine-name');
      const rect=head.getBoundingClientRect();
      head.classList.add('am-machine-drag-image');
      event.dataTransfer.setDragImage(head,event.clientX-rect.left,event.clientY-rect.top);
    }
  });
  machineList.addEventListener('dragover',event=>{
    if(!draggedMachine)return;
    let card=event.target.closest('[data-machine-order]'),gapAfter;
    if(!card&&taskSidebarPreview){
      const cards=[...machineList.children].filter(node=>node.dataset.machineOrder!==draggedMachine);
      card=cards.find(node=>event.clientY<node.getBoundingClientRect().top);
      gapAfter=!card;
      card||=cards.at(-1);
    }
    clearMachineDrop();
    if(!card||card.dataset.machineOrder===draggedMachine)return;
    event.preventDefault();
    event.dataTransfer.dropEffect='move';
    const target=taskSidebarPreview?card.querySelector('.am-machine-name'):card;
    const rect=target.getBoundingClientRect(),after=gapAfter??event.clientY>=rect.top+rect.height/2;
    card.dataset.dropEdge=after?'after':'before';
    machineDrop={card,after};
  });
  machineList.addEventListener('dragleave',event=>{
    if(machineList.contains(event.relatedTarget))return;
    const rect=machineList.getBoundingClientRect();
    if(!event.relatedTarget&&event.clientX>=rect.left&&event.clientX<rect.right&&
        event.clientY>=rect.top&&event.clientY<rect.bottom)return;
    clearMachineDrop();
  });
  machineList.addEventListener('drop',event=>{
    if(!draggedMachine||!machineDrop)return;
    event.preventDefault();
    const from=draggedMachine,{card,after}=machineDrop;
    clearMachineDrag();
    moveMachine(from,card.dataset.machineOrder,after);
  });
  machineList.addEventListener('dragend',()=>{
    if(!draggedMachine)return;
    clearMachineDrag();renderMachines();
  });
  // T-271: the computers that have a card in the current render.
  let pickedComputers=new Set();
  function pickable(card,id,orderKey=id){
    pickedComputers.add(id);
    card.dataset.machineOrder=orderKey;
    if(taskSidebarPreview)return;
    const split=splitProjects.length>0;
    card.tabIndex=0;
    if(!split){
      card.setAttribute('role','button');card.setAttribute('aria-pressed',String(computerFilter===id));
      card.title=computerFilter===id?tr('Показать все компьютеры'):tr('Показать только этот компьютер');
      card.addEventListener('click',event=>{if(!event.target.closest('button'))filterComputer(id);});
    }
    card.addEventListener('keydown',event=>{
      if(event.target!==card)return;
      if(!split&&(event.key==='Enter'||event.key===' ')){event.preventDefault();filterComputer(id);}
    });
    enableMachineOrder(card,card);
  }
  function enableMachineOrder(card,handle){
    handle.draggable=machineOrderLoaded;
    handle.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown');
    handle.addEventListener('keydown',event=>{
      if(event.target!==handle||!machineOrderLoaded||!event.altKey||!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();
      const after=event.key==='ArrowDown',next=after?card.nextElementSibling:card.previousElementSibling;
      if(!next)return;
      const key=card.dataset.machineOrder;
      moveMachine(key,next.dataset.machineOrder,after);
      if(handle===card)machineList.querySelector('[data-machine-order="'+CSS.escape(key)+'"]')?.focus();
    });
  }
  // The window redraws every two seconds. A part whose content did not change
  // keeps its nodes: rebuilding them anyway reset hover, tooltips and
  // animations, and the window seemed to flicker (owner, 2026-11-12).
  function swapChildren(live,next){
    if(next.innerHTML!==live.innerHTML)live.replaceChildren(...next.childNodes);
  }
  const taskListScopes=new WeakMap();
  function replaceTaskRows(live,next,scope){
    const previousScope=taskListScopes.get(live);
    taskListScopes.set(live,scope);
    const clip=live.getBoundingClientRect();
    if(!taskSidebarPreview||previousScope!==scope||!clip.height||document.hidden||
      matchMedia('(prefers-reduced-motion:reduce)').matches||!live.animate){
      live.replaceChildren(...next.childNodes);
      return;
    }
    const rows=root=>new Map(Array.from(root.querySelectorAll('[data-motion-task]'),node=>[node.dataset.motionTask,node]));
    const old=rows(live),incoming=rows(next);
    const changed=old.size!==incoming.size||Array.from(old.keys()).some(key=>!incoming.has(key));
    if(!changed){live.replaceChildren(...next.childNodes);return;}
    if(live.id==='machines'){
      for(const [container,map] of [[live,old],[next,incoming]]){
        for(const head of container.querySelectorAll('[data-machine-order] > .am-machine-name')){
          map.set('computer:'+head.parentElement.dataset.machineOrder,head);
        }
      }
    }
    const visible=r=>r.height>0&&r.top<clip.bottom&&r.bottom>clip.top;
    const before=new Map();
    for(const [key,node] of old){
      const rect=node.getBoundingClientRect();
      if(!node.closest('[inert]')&&visible(rect))before.set(key,rect);
    }
    live.replaceChildren(...next.childNodes);
    const leaving=Array.from(before.keys()).some(key=>!incoming.has(key));
    const delay=leaving?90:0;
    const timing={duration:180,delay,fill:'backwards',easing:'ease-in-out'};
    const groups=new Set();
    for(const [key,node] of incoming){
      const rect=node.getBoundingClientRect();
      if(node.closest('[inert]')||!visible(rect))continue;
      const from=before.get(key);
      if(from&&Math.abs(from.top-rect.top)>1){
        node.animate([{transform:'translateY('+(from.top-rect.top)+'px)'},{transform:'translateY(0)'}],timing);
        if(node.parentElement.classList.contains('am-sidebar-task-rows')&&!node.closest('[inert]'))groups.add(node.parentElement);
      }else if(!old.has(key)){
        node.animate([{opacity:0},{opacity:1}],{duration:100,delay:delay+timing.duration,fill:'backwards'});
      }
    }
    // A translated task can cross its group's new edge until the other
    // computers settle. Disclosure clipping still applies when collapsed.
    for(const group of groups)group.animate([{overflow:'visible'},{overflow:'visible'}],{duration:delay+timing.duration});
    // Fade removed rows outside the live list so they never take up space,
    // receive focus or participate in the next render's HTML comparison.
    const layer=el('div',undefined,'am-task-exits'+(live.id==='task-list'?' am-task-list':''));
    layer.inert=true;layer.setAttribute('aria-hidden','true');
    for(const [key,rect] of before){
      if(incoming.has(key)||!old.get(key).hasAttribute('data-motion-task'))continue;
      const node=old.get(key).cloneNode(true);
      node.removeAttribute('data-motion-task');
      Object.assign(node.style,{position:'absolute',top:(rect.top-clip.top)+'px',left:(rect.left-clip.left)+'px',
        width:rect.width+'px',height:rect.height+'px'});
      layer.append(node);
    }
    if(!layer.childElementCount)return;
    Object.assign(layer.style,{top:clip.top+'px',left:clip.left+'px',width:clip.width+'px',height:clip.height+'px'});
    live.after(layer);
    const fade=layer.animate([{opacity:1},{opacity:0}],{duration:delay,easing:'ease-out'});
    const dismiss=()=>fade.cancel();
    document.addEventListener('scroll',dismiss,true);
    window.addEventListener('resize',dismiss);
    fade.onfinish=fade.oncancel=()=>{
      layer.remove();
      document.removeEventListener('scroll',dismiss,true);
      window.removeEventListener('resize',dismiss);
    };
  }
  function machineRole(label,tip){
    const tag=taskSidebarPreview
      ?el('span',', '+label,'am-muted am-inline-role')
      :el('span',label,'am-small am-muted am-machine-role');
    tag.title=tip;
    return tag;
  }
  function serverTag(){
    return machineRole(tr('сервер'),tr('На этом компьютере работает сервер сети'));
  }
  function combinedMachineRoles(serverRole,coordinatorRole){
    const group=el('span',undefined,'am-machine-roles');
    serverRole.append(',');
    for(const [form,coordinator] of [['full',coordinatorRole],['short',machineRole(tr('коорд.'),coordinatorRole.title)]]){
      const option=el('span',undefined,'am-machine-role-option');option.dataset.form=form;
      option.append(serverRole.cloneNode(true),' ',coordinator);
      group.append(option);
    }
    const icons=el('span',undefined,'am-machine-role-option am-machine-role-icons');icons.dataset.form='icons';
    const roleIcon=(label,tip,paths)=>{
      const icon=el('span');icon.setAttribute('role','img');icon.setAttribute('aria-label',label);icon.title=tip;
      icon.append(svgIcon(paths));return icon;
    };
    icons.append(
      roleIcon(tr('сервер'),serverRole.title,['M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01']),
      roleIcon(tr('координатор'),coordinatorRole.title,['M9 3h6v6H9zM3 15h6v6H3zM15 15h6v6h-6zM12 9v3M6 15v-3h12v3'])
    );
    group.append(icons);
    const compact=el('span',undefined,'am-machine-role-option am-machine-role-icons');compact.dataset.form='mark';
    compact.append(roleIcon(tr('сервер')+', '+tr('координатор'),serverRole.title+'\n'+coordinatorRole.title,
      ['M9 3h6v6H9zM3 15h18v6H3zM12 9v6M7 18h.01']));
    group.append(compact);
    return group;
  }
  function layoutMachineRoles(head){
    if(!head.clientWidth)return;
    const [presence,name,roles,meta]=head.children;
    const style=getComputedStyle(head),gap=parseFloat(style.getPropertyValue('--am-space-1'));
    const insets=2*parseFloat(style.getPropertyValue('--am-space-3'));
    const available=head.clientWidth-insets;
    const range=document.createRange();
    range.selectNodeContents(name);
    const nameWidth=range.getBoundingClientRect().width;
    const markWidth=presence.getBoundingClientRect().width;
    const room=available-markWidth-parseFloat(getComputedStyle(presence).marginInlineEnd)
      -(meta?.getBoundingClientRect().width||0)-(meta?3:2)*gap;
    const [full,short,icons]=roles.children;
    const form=full.getBoundingClientRect().width<=room-nameWidth?'full':
      short.getBoundingClientRect().width<=room-nameWidth?'short':
      icons.getBoundingClientRect().width<=room?'icons':'mark';
    if(roles.dataset.form!==form)roles.dataset.form=form;
  }
  const machineRolesObserver=new ResizeObserver(()=>requestAnimationFrame(()=>{
    const head=machineList.querySelector('.am-machine-roles')?.parentElement;
    if(head)layoutMachineRoles(head);
  }));
  const serverIconPaths=['M4 3h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM4 14h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2ZM6 7h1M6 18h1'];
  function machinePresence(online,local=false,lastSeen=''){
    const mark=el('span',undefined,'am-machine-presence'+(online?' online':''));
    const lastOnline=!online&&lastSeen?stamp(lastSeen):'';
    const connection=online?tr('На связи'):lastOnline?tr('Нет связи. Был на связи ')+lastOnline:tr('Нет связи');
    mark.title=local?tr('Этот компьютер')+' — '+connection:connection;
    mark.setAttribute('role','img');
    mark.setAttribute('aria-label',mark.title);
    if(taskSidebarPreview){
      const paths=online?serverIconPaths:['M6 3h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-6M9 11H4a2 2 0 0 1-2-2V5M19 14h1a2 2 0 0 1 2 2v2M18 22H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h6M6 18h1M2 2l20 20'];
      mark.append(svgIcon(paths));
      return mark;
    }
    const signal=el('span',undefined,'am-machine-signal');
    signal.setAttribute('aria-hidden','true');
    // With the seven-unit round stroke, both diagonals span the 24-unit view box.
    if(!online)signal.append(svgIcon(['M3.5 3.5l17 17M20.5 3.5l-17 17']));
    const glyph=['M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM12 17v3M8 20h8'];
    mark.append(svgIcon(glyph),signal);
    return mark;
  }
  function currentTasksByComputer(){
    const computers=new Map();
    for(const name of sidebarProjects()){
      const snapshot=taskListView(name);
      if(!snapshot)continue;
      const {active,planned,attention}=taskGroups(snapshot,false);
      for(const item of [...attention,...active,...planned]){
        const computer=item.peer?sharedRunsOn(item.t,item.peer):taskComputer(item.t);
        if(!computers.has(computer))computers.set(computer,[]);
        computers.get(computer).push({...item,name});
      }
    }
    return computers;
  }
  function sidebarTaskCount(total){
    const count=el('span',String(total),'am-sidebar-task-count am-queue-count');
    count.setAttribute('aria-hidden','true');
    return count;
  }
  function sidebarNewTask(group,name='',computer){
    const projects=(view?.projects||[]).map(p=>p.name);
    const preferred=name||sidebarProject||project;
    const candidates=name?[name]:Array.from(new Set([preferred,...projects]));
    const available=candidates.find(candidate=>projects.includes(candidate)&&taskDraftComputers(candidate)
      .some(p=>(computer===undefined||p.id===computer)&&taskDraftModels(p).length));
    if(!available)return null;
    const label=tr('Новая задача, {group}').replace('{group}',()=>group);
    const plus=iconButton(label,['M12 4v16M4 12h16'],false,()=>{
      show('tasks');openTaskDraft(true,available,computer);loadServer();
    });
    plus.classList.add('am-chrome-icon','am-group-new');
    plus.dataset.sidebarFocus=JSON.stringify(['new',name,computer]);
    plus.disabled=!online||draftSending;
    return plus;
  }
  function sidebarTaskRows(body,head,card,computer,items=[],projectGroup=''){
    const plus=!projectGroup&&sidebarNewTask(computerName(computer)||computer,'',computer==='local'?'':computer);
    if(plus)head.append(plus);
    const key=projectGroup?JSON.stringify([projectGroup,computer]):computer;
    if(!items.length)return;
    const rows=el('div',undefined,'am-sidebar-task-rows');
    body.append(rows);
    const disclosure=el('button',undefined,'am-sidebar-disclosure');disclosure.type='button';
    disclosure.dataset.sidebarFocus=JSON.stringify([key]);
    if(head.title)disclosure.title=head.title;
    const label=head.querySelector('.am-machine-label'),count=tasksWord(items.length);
    const countLabel=sidebarTaskCount(items.length);
    function update(){
      const collapsed=collapsedComputers.has(key);
      body.inert=collapsed;
      if(collapsed)label.after(countLabel);
      else countLabel.remove();
      disclosure.setAttribute('aria-expanded',String(!collapsed));
      const action=collapsed?tr('Показать текущие задачи'):tr('Скрыть текущие задачи');
      disclosure.setAttribute('aria-label',computerName(computer)+(collapsed?', '+count:'')+' — '+action);
    }
    disclosure.addEventListener('click',()=>{
      if(collapsedComputers.has(key))collapsedComputers.delete(key);
      else collapsedComputers.add(key);
      update();
    });
    head.append(disclosure);card.classList.add('am-sidebar-has-tasks');update();
    if(groupSelect.value==='nested'){
      appendProjectFolders(rows,items,computer);
    }else{
      appendSidebarRows(rows,items);
    }
  }
  const closedProjectFolder=[...$('closed-folder-icon').content.querySelectorAll('path')].map(path=>path.getAttribute('d'));
  const openProjectFront='M3.1 19.3l3.1-6.6Q6.9 11 8.9 11H20q2 0 2 2';
  function appendProjectFolders(container,items,computer,appendRows=appendSidebarRows,projects=[]){
    const folders=new Map(projects.map(name=>[name,[]]));
    for(const item of items){
      if(!folders.has(item.name))folders.set(item.name,[]);
      folders.get(item.name).push(item);
    }
    for(const [name,tasks] of folders){
      const key=JSON.stringify([computer,name]);
      const folder=el('div',undefined,'am-sidebar-folder');
      const button=el('button',undefined,'am-folder-heading');button.type='button';
      const icon=svgIcon([...closedProjectFolder,openProjectFront]);
      const front=icon.lastElementChild;
      button.append(icon,el('span',projectTitle(name)));
      button.dataset.sidebarFocus='folder:'+key;
      const rows=el('div',undefined,'am-sidebar-task-rows');
      const count=sidebarTaskCount(tasks.length);
      function showFolder(expanded){
        if(expanded)icon.append(front);else front.remove();
        rows.hidden=!expanded;
        count.hidden=expanded;
        button.setAttribute('aria-expanded',String(expanded));
        if(expanded)button.removeAttribute('aria-description');
        else button.setAttribute('aria-description',tasksWord(tasks.length));
      }
      button.append(count);
      showFolder(!collapsedFolders.has(key));
      button.disabled=!tasks.length;
      button.addEventListener('click',()=>{
        const expand=rows.hidden;
        if(expand)collapsedFolders.delete(key);else collapsedFolders.add(key);
        showFolder(expand);
      });
      const openProjectMenu=(x,y)=>{
        if(!view?.projects.some(item=>item.name===name))return;
        popMenu(x,y,[
          {text:tr('Настройки проекта'),pick:()=>{if(project!==name)selectProject(name);show('project');}},
          {text:tr('Удалить локальный проект'),pick:()=>askRemoveProject(name)},
        ]);
      };
      button.addEventListener('contextmenu',event=>{
        event.preventDefault();
        openProjectMenu(event.clientX,event.clientY);
      });
      button.addEventListener('keydown',event=>{
        if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')){
          event.preventDefault();
          const bounds=button.getBoundingClientRect();
          openProjectMenu(bounds.left,bounds.bottom);
        }
      });
      appendRows(rows,tasks,name);
      const heading=el('div',undefined,'am-folder-row');
      heading.append(button);
      const plus=!computer&&sidebarNewTask(projectTitle(name),name);
      if(plus)heading.append(plus);
      folder.append(heading,rows);container.append(folder);
    }
  }
  function appendSidebarRows(rows,items){
    for(const {t,peer,name} of items){
      const row=el('button',undefined,'am-sidebar-task');row.type='button';
      // Keep the rendered row stable while the tooltip is visible during polling.
      row.dataset.tooltip=t.title;
      const selection=peer?{peer:peer.peer,id:t.id}:null;
      row.dataset.sidebarFocus=JSON.stringify([name,peer?.peer||'',t.id]);
      row.dataset.motionTask=row.dataset.sidebarFocus;
      const selected=paneActive?!selection&&paneActive.project===name&&paneActive.id===t.id:
        name===project&&(selection?selectedShared?.peer===selection.peer&&selectedShared?.id===selection.id:t.id===selectedTask);
      row.setAttribute('aria-pressed',String(!draftOpen&&selected));
      const title=el('span',undefined,'am-sidebar-task-title');
      if(groupSelect.value==='project'){
        const computer=taskComputer(t);
        const machine=peer?sharedComputer(t,peer):computerName(computer)||t.remote?.name||computer;
        title.append(el('span',machine+', ','am-muted'));
      }else if(groupSelect.value==='computer'&&!sidebarProject)title.append(el('span',projectTitle(name)+', ','am-muted'));
      title.append(t.title);
      const meta=el('span',undefined,'am-small am-muted am-sidebar-task-meta am-task-model-line');
      const details=el('span');
      const model=sidebarTaskModel(peer?{...t,shared:true}:t,t.model);
      const identity=(shortNames[t.agent]||t.agent)+(model?' '+model:'');
      const from=taskStart(t);
      const [status,color,detail,timer]=peer?sharedStatus(t,peer):taskStatus(t);
      if(color==='am-status-run'){
        details.append(el('span',identity,color));
        if(timer&&Number.isFinite(Date.parse(from)))details.append(elapsedLabel(from,', '));
      }else{
        const label=el('span',status,color);
        if(detail)label.title=detail;
        details.append(identity+', ',label);
      }
      meta.append(providerIcon(t.agent),details);
      if(isCoordinatorChat(t)){
        const coordinating=online&&color==='am-status-run'&&!taskUnreachable(t)&&!t.quiet?.final_at&&
          !!(t.started_at||t.worker_observed||t.remote?.worker==='running'||peer&&sharedWorkerRunning(t));
        const heading=el('span',undefined,'am-sidebar-coordinator-heading');
        heading.classList.toggle('am-coordinator-running',coordinating);
        const mark=el('span',undefined,'am-provider-icon am-session-coordinator');
        mark.setAttribute('role','img');mark.setAttribute('aria-label',tr('Координатор'));
        mark.append(svgIcon(['M9 3h6v6H9zM3 15h6v6H3zM15 15h6v6h-6zM12 9v3M6 15v-3h12v3']));
        heading.append(title,mark);
        row.append(heading);
      }else row.append(title);
      row.append(meta);
      row.addEventListener('click',()=>{
        if(!peer&&focusTaskWindow(t.id))return;
        if(tab!=='tasks')show('tasks');
        if(paneBoard&&!selection)switchActivePane(t,name);
        else selectProject(name,selection?'':t.id,'',selection,t.title);
      });
      if(!peer){
        row.draggable=true;
        row.ondragstart=event=>startPaneDrag(event,t,name);
        row.ondragend=finishPaneDrag;
      }
      row.addEventListener('contextmenu',event=>taskMenu(event,t,peer,name));
      rows.append(row);
    }
  }
  function peerInstalledVersion(peer){
    const mark=updateMark(peer),shared=sharedUpdate(peer.id);
    const confirmed=mark?.state==='done'?mark.version:shared?.state==='done'?shared.version:'';
    return confirmed&&(!peer.version||versionOlder(peer.version,confirmed))?confirmed:peer.version;
  }
  function peerUpdateOffer(peer,installed,mark){
    return peerFresh(peer)&&!peer.reconnecting&&!updateInProgress(mark)&&installed&&installed!=='dev'&&versionOlder(installed,knownUpdate)?versionName(knownUpdate):'';
  }
  function confirmPeerUpdate(peer,newest){
    askConfirm(tr('Обновить ')+(peer.name||tr('компьютер'))+tr(' до ')+newest+'?',tr('Программа на том компьютере обновится и перезапустится. Задачи и история сохранятся.')+(peer.host?' '+tr('На нём работает сервер сети: пока он перезапускается, компьютеры не видят друг друга. Если там попросят подтверждение, сервер не вернётся, пока кто-нибудь не ответит у того компьютера.'):''),tr('Обновить'),()=>requestUpdate(peer),true);
  }
  function peerUpdateButton(peer,installed){
    const mark=updateMark(peer);
    if(updateInProgress(mark))return updateControl(peer,mark);
    const newest=peerUpdateOffer(peer,installed,mark);
    if(!newest)return null;
    return rosterUpdateButton(newest,()=>confirmPeerUpdate(peer,newest));
  }
  function rosterUpdateButton(version,install){
    const label=tr('Обновить версию');
    const b=el('button',undefined,'am-update-icon am-peer-update');
    b.type='button';b.title=label;b.setAttribute('aria-label',label);
    b.dataset.targetVersion=version;
    appendUpdateGlyphs(b);
    b.addEventListener('click',event=>{event.stopPropagation();install();});
    b.addEventListener('keydown',event=>event.stopPropagation());
    return b;
  }
  function renderLocalUpdateMark(container,mark){
    const pending=container.querySelector('[data-network-mark]');
    if(!updateInProgress(mark)){pending?.remove();return;}
    const next=updateControl(null,mark);
    next.dataset.networkMark='';next.dataset.request=mark.id||'';next.dataset.network=updateNetwork();
    if(!pending)container.prepend(next);
    else if(!pending.isEqualNode(next))pending.replaceWith(next);
  }
  function renderMachines(){
    renderNetworkRoster();
    renderNetworkInstall();
    if(draggedMachine||paneDragging)return;
    collectNotices();
    pickedComputers=new Set();
    const live=$('machines'),box=live.cloneNode(false),busyTasks=busyTasksByComputer(view?.project===project?view:null);
    const sidebarTasks=taskSidebarPreview?currentTasksByComputer():null;
    const projectFirst=['project','project-computer'].includes(groupSelect.value);
    const projectActivity=splitProjects.map(name=>{
      const snapshot=view?.project===name?view:auxActivity?.project===name?auxActivity:null;
      return {name,snapshot,tasks:busyTasksByComputer(snapshot)};
    });
    const scope=JSON.stringify([splitProjects.length?null:project,updateNetwork()]);
    const sameScope=live.dataset.agentScope===scope;
    const expanded=sameScope?new Set([...live.querySelectorAll('.am-agent-parallel[open]')].map(group=>group.dataset.agentGroup)):new Set();
    const focus=live.contains(document.activeElement)?document.activeElement:null;
    const focused=sameScope?focus?.closest('.am-agent-parallel')?.dataset.agentGroup:'';
    const focusedCell=focus?.dataset.projectCell;
    const focusedSidebar=focus?.dataset.sidebarFocus;
    live.dataset.agentScope=scope;
    const machine=el('div',undefined,'am-machine-card');machine.setAttribute('aria-current','true');pickable(machine,'local');
    // This computer's version and update button are moved into its header
    // by placeLocalParts, alongside the same status icon as on remote cards.
    const head=el('div',undefined,'am-machine-name');
    const localName=el('span',view?.computer_name||tr('Этот компьютер'),'am-machine-label');
    head.append(machinePresence(online,true),localName);
    // The computer that runs the network's server is labelled as such.
    const serverRole=server?.host?.running&&server.host.scope!=='local'?serverTag():null;
    const coordinator=view?.project===project?view?.coordinator:null;
    const coordinatorProjects=projectActivity
      .filter(({snapshot})=>snapshot?.coordinator?.active).map(({name})=>projectTitle(name));
    let coordinatorRole=null;
    if(coordinatorProjects.length){
      coordinatorRole=machineRole(tr('координатор'),tr('На этом компьютере открыт чат-координатор')+': '+coordinatorProjects.join(', '));
    }else if(!projectActivity.length&&coordinator?.active){
      coordinatorRole=machineRole(tr('координатор'),tr('На этом компьютере открыт чат-координатор выбранного проекта'));
    }
    if(taskSidebarPreview){if(serverRole)localName.append(serverRole);}
    else if(serverRole&&coordinatorRole)head.append(combinedMachineRoles(serverRole,coordinatorRole));
    else if(serverRole||coordinatorRole)head.append(serverRole||coordinatorRole);
    const version=el('div',undefined,'am-machine-version am-local-version');
    const corner=el('div',undefined,'am-card-update am-local-update');
    const localMark=updateMark(null),localBusy=updateInProgress(localMark);
    if(taskSidebarPreview)renderLocalUpdateMark(document.querySelector('.am-version-row'),localMark);
    if(localBusy&&!taskSidebarPreview)corner.append(updateControl(null,localMark));
    root.classList.toggle('am-local-update-pending',localBusy);
    const localMeta=el('div',undefined,'am-machine-meta');localMeta.append(corner,version);
    // A paused agent is left out, as other computers leave it out of what
    // they report (owner, 2026-11-18: two of three agents were off and the
    // Mac still listed all three). One still running a task stays until it
    // ends.
    if(sidebarTasks){
      const body=el('div',undefined,'am-sidebar-tasks');
      head.append(localMeta);machine.append(head,body);
      if(!projectFirst)sidebarTaskRows(body,head,machine,'local',sidebarTasks.get('local'));
    }else if(projectActivity.length)appendProjectCells(machine,head,localMeta,'local',projectActivity);
    else{
      const body=el('div',undefined,'am-machine-body');
      const shownAgents=(view?.agents||[]).filter(a=>!a.paused||busyTasks.get('local\0'+a.agent)?.some(t=>activeStates.includes(t.state)));
      const lines=agentLines(shownAgents,coordinator?.connected?(coordinator.client||''):null,online,'local',busyTasks);
      if(!lines.children.length)lines.append(el('p',online?tr('Агенты не подключены'):tr('Нет связи'),'am-small am-muted'));
      body.append(lines);
      head.append(localMeta);machine.append(head,body);
    }
    head.tabIndex=0;
    head.addEventListener('contextmenu',event=>{
      event.preventDefault();popMenu(event.clientX,event.clientY,[],null,'local');
    });
    head.addEventListener('keydown',event=>{
      if(event.target!==head||!(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')))return;
      event.preventDefault();
      const bounds=head.getBoundingClientRect();
      popMenu(bounds.left,bounds.bottom,[],null,'local');
    });
    box.append(machine);
    // The other computers of this computer's network, with their agents.
    // Only the computer that runs the server can revoke one, from the
    // right-click menu.
    const hosted=new Set((server?.host?.devices||[]).filter(d=>!d.revoked_at).map(d=>d.id));
    for(const peer of server?.peers||[]){
      const fresh=peerFresh(peer),connected=peerConnected(peer);
      const card=el('div',undefined,'am-machine-card am-peer-card');card.dataset.peer=peer.id;if(peer.host)card.dataset.host='';pickable(card,peer.id,peerOrderKey(peer));
      const name=el('div',undefined,'am-machine-name');
      const peerName=el('span',peer.name,'am-machine-label');
      const presence=machinePresence(connected,false,peer.last_seen);
      if(!connected)name.title=presence.title;
      if(taskSidebarPreview&&!connected&&peer.last_seen){
        const seen=new Date(peer.last_seen);
        if(!Number.isNaN(seen.getTime())){
          const date=seen.toLocaleDateString(amLocale,{day:'numeric',month:'short'});
          peerName.append(el('span',', '+tr('был в сети {time} {date}').replace('{time}',clock(peer.last_seen)).replace('{date}',date),'am-machine-last-seen'));
        }
      }
      name.append(presence,peerName);
      if(peer.host)(taskSidebarPreview?peerName:name).append(serverTag());
      const meta=el('div',undefined,'am-machine-meta');
      const corner=el('div',undefined,'am-card-update');
      // T-128: an older computer gets the update icon next to its dot; the
      // owner confirms in a popup.
      if(!taskSidebarPreview){
        const installed=peerInstalledVersion(peer),control=peerUpdateButton(peer,installed);
        if(control){corner.append(control);meta.append(corner);}
        if(installed)meta.append(el('span',versionName(installed),'am-version am-machine-version'));
      }
      const peerBody=el('div',undefined,'am-machine-body');
      if(revokeAsk===peer.id&&hosted.has(peer.id)){
        name.append(meta);card.append(name,peerBody);
        peerBody.append(el('p',tr('Отозвать устройство? Вернуть его можно только новым приглашением.'),'am-small am-muted'));
        const actions=el('div',undefined,'am-actions am-device-confirm');
        const yes=el('button',tr('Отозвать'),'am-danger');yes.type='button';yes.dataset.key='revoke-yes-'+peer.id;
        yes.addEventListener('click',()=>{revokeAsk='';serverAction({action:'revoke',device:peer.id},'host','');});
        const no=el('button',tr('Отмена'));no.type='button';
        no.addEventListener('click',()=>{revokeAsk='';renderMachines();$('machines').querySelector('[data-key="'+CSS.escape('revoke-'+peer.id)+'"]')?.focus();});
        actions.append(no,yes);peerBody.append(actions);box.append(card);continue;
      }
      if(sidebarTasks){
        peerBody.className='am-sidebar-tasks';
        if(!projectFirst)sidebarTaskRows(peerBody,name,card,peer.id,sidebarTasks.get(peer.id));
      }else if(projectActivity.length){
        appendProjectCells(card,name,meta,peer.id,projectActivity,peer);
      }else if(fresh){
        const plines=agentLines(peer.agents||[],peer.coordinator?peer.coordinator:null,true,peer.id,busyTasks);
        if(!plines.children.length)plines.append(el('p',tr('Агенты не подключены'),'am-small am-muted'));
        peerBody.append(plines);
      }else if(connected){
        peerBody.append(el('p',tr('Ждём сведения об агентах'),'am-small am-muted'));
      }else{
        peerBody.append(el('p',peer.last_seen?tr('Был на связи ')+stamp(peer.last_seen):tr('Ещё не выходил на связь'),'am-small am-muted'));
      }
      if(!projectActivity.length){name.append(meta);card.append(name,peerBody);}
      const can={revoke:hosted.has(peer.id)};
      card.classList.add('am-device-card');
      if(can.revoke)card.dataset.key='revoke-'+peer.id;
      const menuTarget=taskSidebarPreview?name:card;
      menuTarget.tabIndex=0;
      if(!menuTarget.title)menuTarget.title=tr('Щёлкните правой кнопкой мыши, чтобы открыть меню');
      card.addEventListener('contextmenu',event=>{if(!event.defaultPrevented){event.preventDefault();deviceMenu(peer,event.clientX,event.clientY,can);}});
      menuTarget.addEventListener('keydown',event=>{if(event.target===menuTarget&&(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))){event.preventDefault();const r=menuTarget.getBoundingClientRect();deviceMenu(peer,r.left+16,r.top+24,can);}});
      box.append(card);
    }
    const rank=new Map(machineOrder.map((key,index)=>[key,index]));
    const ranks=card=>rank.get(card.dataset.machineOrder)??machineOrder.length;
    box.append(...[...box.children].sort((a,b)=>ranks(a)-ranks(b)));
    const members=teamPeers();
    // Keep a previously assigned task under Team when its executor leaves the roster.
    const teamIDs=new Set(members.map(member=>member.id));
    for(const [id,items] of sidebarTasks||[]){
      if(teamIDs.has(id)||!/^team-[0-9a-f]{32}$/.test(id))continue;
      const saved=items[0]?.t.remote?.name||'';
      const [network,name]=saved.split(' / ',2);
      members.push({id,network:name?network:tr('Сеть недоступна'),name:name||saved||id});
      teamIDs.add(id);
    }
    if(taskSidebarPreview&&projectFirst){
      const cards=[...box.children];
      box.replaceChildren();
      const appendRows=groupSelect.value==='project-computer'?(rows,tasks,name)=>{
        const groups=new Map();
        for(const item of tasks){
          const computer=item.peer?sharedRunsOn(item.t,item.peer):taskComputer(item.t);
          if(!groups.has(computer))groups.set(computer,[]);
          groups.get(computer).push(item);
        }
        const roster=new Map(cards.map(card=>[card.dataset.peer||'local',card]));
        const order=new Set([...roster.keys(),...groups.keys()]);
        for(const computer of order){
          const items=groups.get(computer);
          if(!items)continue;
          const card=el('div',undefined,'am-machine-card am-sidebar-project-computer');
          card.dataset.computer=computer;
          const original=roster.get(computer);
          const heading=original?.querySelector('.am-machine-name').cloneNode(true)||el('div',undefined,'am-machine-name');
          heading.querySelector('.am-machine-meta')?.remove();
          heading.removeAttribute('tabindex');
          if(!original){
            const {t,peer}=items[0];
            const member=members.find(p=>p.id===computer);
            const label=member?member.name:(peer?sharedComputer(t,peer):computerName(computer)||t.remote?.name)||computer;
            heading.append(machinePresence(member&&teamOnline(member),false,member?.seen?member.seen*1000:t.remote?.last_seen),el('span',label,'am-machine-label'));
          }
          const body=el('div',undefined,'am-sidebar-tasks');
          sidebarTaskRows(body,heading,card,computer,items,name);
          function openMenu(x,y){
            const peer=server?.peers?.find(item=>item.id===computer);
            if(peer)deviceMenu(peer,x,y,{revoke:false});
            else if(computer==='local')popMenu(x,y,[],null,'local');
          }
          heading.addEventListener('contextmenu',event=>{
            event.preventDefault();
            openMenu(event.clientX,event.clientY);
          });
          heading.addEventListener('keydown',event=>{
            if(event.key!=='ContextMenu'&&!(event.shiftKey&&event.key==='F10'))return;
            event.preventDefault();
            const bounds=heading.getBoundingClientRect();
            openMenu(bounds.left,bounds.bottom);
          });
          card.append(heading,body);
          rows.append(card);
        }
      }:appendSidebarRows;
      const localTasks=[...sidebarTasks].filter(([id])=>!teamIDs.has(id)).flatMap(([,tasks])=>tasks);
      appendProjectFolders(box,localTasks,'',appendRows,sidebarProjects());
      if(members.length){
        box.append(el('div',tr('Команда','team'),'am-team-sidebar-label am-team-sidebar-title'));
        for(const member of members){
          const network=el('section',undefined,'am-team-sidebar-projects');
          network.append(el('div',member.network,'am-team-sidebar-label am-muted'));
          appendProjectFolders(network,sidebarTasks.get(member.id)||[],member.id,appendRows);
          box.append(network);
        }
      }
      if(!box.childElementCount)box.append(el('p',tr('Нет текущих задач'),'am-small am-muted'));
    }else if(taskSidebarPreview){
      for(const card of box.children){
        const head=card.querySelector('.am-machine-name');
        const handle=head.querySelector('.am-sidebar-disclosure')||head;
        if(handle===head){
          head.tabIndex=0;
          head.dataset.sidebarFocus=JSON.stringify([card.dataset.machineOrder]);
        }
        enableMachineOrder(card,handle);
      }
    }
    if(members.length&&!(taskSidebarPreview&&projectFirst)){
      box.append(el('div',tr('Команда','team'),'am-team-sidebar-label am-team-sidebar-title'));
      for(const peer of members){
        box.append(el('div',peer.network,'am-team-sidebar-label am-muted'));
        const card=el('div',undefined,'am-machine-card'),head=el('div',undefined,'am-machine-name');
        head.append(machinePresence(teamOnline(peer)),el('span',peer.name,'am-machine-label'));
        const body=el('div',undefined,'am-sidebar-tasks');
        if(sidebarTasks)sidebarTaskRows(body,head,card,peer.id,sidebarTasks.get(peer.id));
        card.append(head,body);box.append(card);
      }
    }
    for(const group of box.querySelectorAll('.am-agent-parallel'))group.open=expanded.has(group.dataset.agentGroup);
    // The moved elements are left out of the comparison, so an unchanged
    // list keeps its nodes; before a rebuild they go back to the bottom row,
    // or they would leave the page with the old card.
    const copy=live.cloneNode(true);
    for(const id of localParts)copy.querySelector('#'+id)?.remove();
    // The measured layout is local to the live card and is not a data change.
    copy.querySelector('.am-machine-roles')?.removeAttribute('data-form');
    if(copy.innerHTML!==box.innerHTML){
      machineRolesObserver.disconnect();
      if(!taskSidebarPreview)parkLocalParts();
      replaceTaskRows(live,box,JSON.stringify([scope,sidebarProject,computerFilter,groupSelect.value]));
      if(!taskSidebarPreview&&serverRole&&coordinatorRole){
        machineRolesObserver.observe(head);
        if(!projectActivity.length)machineRolesObserver.observe(localMeta);
      }
      if(focusedSidebar)live.querySelector('[data-sidebar-focus="'+CSS.escape(focusedSidebar)+'"]')?.focus({preventScroll:true});
      else if(focused)live.querySelector('[data-agent-group="'+CSS.escape(focused)+'"] > summary')?.focus({preventScroll:true});
      else if(focusedCell)live.querySelector('[data-project-cell="'+CSS.escape(focusedCell)+'"]')?.focus({preventScroll:true});
    }
    placeLocalParts();
    renderDeviceMenuFooter();
    // T-271: only the highlighted card shows the chosen computer, so a
    // computer that left the list no longer filters anything.
    if(computerFilter&&!pickedComputers.has(computerFilter))queueMicrotask(()=>{if(computerFilter&&!pickedComputers.has(computerFilter))clearComputer();});
  }
  function appendProjectCells(card,identity,meta,computer,activity,peer){
    card.classList.add('am-machine-pair');
    const status=el('div',undefined,'am-machine-name');status.append(meta);
    const headings=[identity,status];
    // The roster is per computer. Only the task activity belongs to a project.
    // A paused agent with work in either column stays visible in both.
    const agents=(peer?peer.agents||[]:view?.agents||[]).filter(a=>!a.paused||activity.some(({tasks})=>
      tasks.get(computer+'\0'+a.agent)?.some(t=>activeStates.includes(t.state))));
    for(const [index,{name,snapshot,tasks}] of activity.entries()){
      const cell=el('div',undefined,'am-machine-project');
      const body=el('div',undefined,'am-machine-body');
      cell.append(headings[index],body);
      const current=project===name&&computerFilter===computer;
      cell.dataset.projectCell=JSON.stringify([computer,name]);cell.tabIndex=0;
      cell.setAttribute('role','button');cell.setAttribute('aria-pressed',String(current));
      cell.setAttribute('aria-label',projectTitle(name)+' — '+computerName(computer));
      const choose=()=>{
        if(project===name){filterComputer(computer,true);return;}
        if(tab!=='stats'&&tab!=='agents')show('tasks');
        selectProject(name,'',computer);
      };
      cell.addEventListener('click',event=>{
        if(!event.target.closest('button'))choose();
      });
      cell.addEventListener('keydown',event=>{
        if(event.target===cell&&(event.key==='Enter'||event.key===' ')){event.preventDefault();event.stopPropagation();choose();}
      });
      let message='';
      if(!online)message=tr('Нет связи');
      else if(peer&&!peerFresh(peer))message=peerConnected(peer)?tr('Ждём сведения об агентах'):tr('Нет связи');
      else{
        const coord=peer?null:snapshot?.coordinator;
        const lines=agentLines(agents,coord?.connected?(coord.client||''):null,true,computer,tasks,name);
        if(!snapshot&&lines.children.length){
          cell.title=auxError===name?tr('Статусы недоступны'):tr('Загружаем статусы…');
          for(const line of lines.children)line.removeAttribute('title');
        }
        if(lines.children.length)body.append(lines);
        else message=tr('Агенты не подключены');
      }
      if(message)body.append(el('p',message,'am-small am-muted'));
      card.append(cell);
    }
  }
  // The grouped sidebar keeps local updates in the footer. The earlier
  // layout places them in the local card when the window is wide enough.
  const localParts=['app-installed-version','app-update-button'];
  const narrowSidebar=matchMedia('(max-width:620px)');
  function parkLocalParts(){
    const row=document.querySelector('.am-version-row');
    row.prepend(...localParts.map(id=>$(id)).filter(node=>node.parentNode!==row));
  }
  function placeLocalParts(){
    const card=$('machines').querySelector('[aria-current="true"]');
    if(taskSidebarPreview||narrowSidebar.matches||!card){parkLocalParts();return;}
    const version=card.querySelector('.am-local-version'),corner=card.querySelector('.am-local-update');
    if($('app-installed-version').parentNode!==version)version.append($('app-installed-version'));
    if($('app-update-button').parentNode!==corner)corner.append($('app-update-button'));
  }
  narrowSidebar.addEventListener('change',placeLocalParts);
  // The computer that runs a task: this one, or the other one it was sent to.
  function taskComputer(t){return t.remote&&!t.remote.from?t.remote.id:'local';}
  // Where another computer's task runs (T-186): the computer it was sent
  // to, or the giver itself.
  // «— от Mac»: the computer that gave a task running elsewhere (owner,
  // 2026-11-15).
  function fromTag(name){return el('span',tr(' — от ')+name,'am-task-from');}
  function sharedRunsOn(t,p){return t.runs_on_peer||p.peer;}
  function sharedComputer(t,p){return t.runs_on_peer?((server?.peers||[]).find(x=>x.id===t.runs_on_peer)?.name||t.runs_on||t.runs_on_peer):p.name;}
  // A click on a computer in the sidebar shows only its tasks; a second click
  // or a click on empty sidebar space shows all again (T-056). The highlighted
  // card is the only sign of the choice (T-271).
  let computerFilter='';
  const projectComputers=new Map();
  // On the statistics and agents tabs the choice filters that tab (T-076);
  // elsewhere it opens the tasks.
  function filterComputer(id,projectTile=false){
    const before=statsProjectScope();
    if(tab==='stats'&&projectTile)statsProject=project;
    computerFilter=computerFilter===id?'':id;
    // T-096: a new computer starts with all its agents, so an agent chosen
    // earlier cannot hide what runs there.
    if($('agent-filter').value){$('agent-filter').value='';syncSelects();}
    if(computerFilter&&tab!=='stats'&&tab!=='agents')show('tasks');
    computerChanged(before);
  }
  function clearComputer(){computerFilter='';computerChanged();}
  // T-279: with paged history the finished tasks of the new choice come
  // from the program, so the list and its top task wait for that answer;
  // the previous list and conversation stay until then instead of flashing
  // a filtered remainder and an empty pane.
  let topTaskScope='';
  function computerChanged(before=statsProjectScope()){
    taskWorkspaceCleared=false;
    renderMachines();
    if(tab==='stats'&&!updateStatsProjectScope(before))reloadStats();
    if(tab==='agents')renderAgents();
    loadProjectActivity();
    if(view?.history_paged){topTaskScope=taskWindowQuery();refresh();return;}
    if(tab==='tasks')openTopTask();else renderTaskList();
  }
  function applyTopTaskScope(){
    if(!topTaskScope||topTaskScope!==windowHistoryScope)return;
    topTaskScope='';
    if(tab!=='tasks'){renderTaskList();return;}
    const g=taskGroups();
    openTopTask(!!(g.active.length||g.planned.length||g.attention.length||g.done.length));
    renderTaskList();
  }
  function computerName(id){
    return id==='local'?(view?.computer_name||tr('Этот компьютер')):(server?.peers||[]).find(p=>p.id===id)?.name||teamPeers().find(p=>p.id===id)?.name||(view?.tasks||[]).find(t=>taskComputer(t)===id)?.remote?.name||'';
  }
  function computerOptions(){
    return [['local',computerName('local')],...(server?.peers||[]).map(peer=>[peer.id,peer.name||peer.id])];
  }
  const taskHistories=new Map();
  let archivePageOrder=0;
  let windowHistoryScope='';
  function taskWindowQuery(name=project){return new URLSearchParams({project:name,agent:$('agent-filter').value,computer:computerFilter}).toString();}
  function combinedTasks(){return splitProjects.length===2&&!computerFilter;}
  function auxTaskQuery(){return tab==='tasks'&&combinedTasks()?taskWindowQuery(passiveProject()):'';}
  function taskListView(name){
    if(name===project&&view?.project===name)return view;
    if(taskSidebarPreview){
      const entry=sidebarSnapshots.get(name);
      return entry?.scope===taskWindowQuery(name)?entry.snapshot:null;
    }
    if(name===passiveProject()&&auxActivity?.project===name&&auxTaskScope&&auxTaskScope===auxTaskQuery())return auxActivity;
    return null;
  }
  function currentTaskHistory(snapshot){
    if(!snapshot)return null;
    const history=taskHistories.get(snapshot.project);
    return history?.scope===taskWindowQuery(snapshot.project)?history:null;
  }
  function syncTaskHistory(snapshot){
    const history=currentTaskHistory(snapshot);
    if(history&&(history.first!==(snapshot.history_next||'')||history.version!==snapshot.history_version))taskHistories.delete(snapshot.project);
  }
  function taskRows(snapshot=view){
    const recent=snapshot?.tasks||[],history=currentTaskHistory(snapshot);
    if(!history?.rows.size)return recent;
    const visible=new Map(recent.map(t=>[t.id,t]));
    for(const [id,{task}] of history.rows)if(!visible.has(id))visible.set(id,task);
    return [...visible.values()];
  }
  async function loadOlderTasks(name){
    const snapshot=taskListView(name),scope=taskWindowQuery(name);
    if(!snapshot||(name===project&&windowHistoryScope!==scope))return;
    let history=currentTaskHistory(snapshot);
    if(!history){
      const first=snapshot.history_next||'';
      history={scope,rows:new Map(),first,next:first,version:snapshot.history_version,loading:false};
      taskHistories.set(name,history);
    }
    if(history.loading||!history.next)return;
    history.loading=true;
    try{
      const q=new URLSearchParams(scope);q.set('before',history.next);
      const page=await api('/api/task-history?'+q);
      return {name,history,page};
    }catch(error){return {name,history,error};}
  }
  async function loadOlderTaskPages(names){
    const pending=names.map(loadOlderTasks);
    renderTaskList('loading');
    const results=await Promise.all(pending);
    const batch=++archivePageOrder;
    for(const {name,history,page,error} of results.filter(Boolean)){
      history.loading=false;
      if(currentTaskHistory(taskListView(name))!==history)continue;
      try{
        if(error)throw error;
        for(const task of page.tasks||[]){
          history.rows.set(task.id,{task,batch:history.rows.get(task.id)?.batch??batch});
        }
        history.next=page.next||'';
      }catch(error){showError(error);}
    }
    renderTaskList('loaded');
  }
  // The task list's groups, newest first: own tasks and other computers'
  // tasks of the project together (T-047, T-110).
  function taskGroups(snapshot=view,filtered=true){
    const agentFilter=filtered?$('agent-filter').value:'',computer=filtered?computerFilter:'';
    const items=taskRows(snapshot).filter(t=>(!agentFilter||t.agent===agentFilter)&&(!computer||taskComputer(t)===computer)).map(t=>({t}));
    for(const p of snapshot?.shared||[]){
      for(const t of p.tasks){
        if(computer&&computer!==sharedRunsOn(t,p))continue;
        if(!agentFilter||t.agent===agentFilter)items.push({t,peer:p});
      }
    }
    items.sort((x,y)=>String(y.t.created_at).localeCompare(String(x.t.created_at)));
    const groups={active:[],planned:[],attention:[],done:[]};
    for(const it of items){
      if(needsDecision(it))groups.attention.push(it);
      else if(it.t.state==='running'&&!it.t.started_at&&(it.t.pending_launch||it.t.remote?.unaccepted)&&!(it.peer&&sharedWorkerRunning(it.t)))groups.planned.push(it);
      else if(activeStates.includes(it.t.state)||it.t.keep_open&&finishedStates.includes(it.t.state))groups.active.push(it);
      else groups.done.push(it);
    }
    return groups;
  }
  // An open task whose outcome this computer cannot know: sent to a computer
  // out of contact or silent about it, or another computer's task while that
  // computer is out of contact.
  function needsDecision(it){
    // Blocked and interrupted tasks hold their computer (it will not update)
    // until someone closes them (D-120).
    if((!it.peer||taskSidebarPreview)&&(it.t.state==='blocked'||it.t.state==='interrupted'))return true;
    if(it.peer)return sharedLost(it.t,it.peer);
    const r=it.t.remote;
    return !!r&&!r.from&&activeStates.includes(it.t.state)&&!!(r.lost||r.silent);
  }
  // Each of them can be closed here: an own task on another computer is
  // cancelled (it closes here at once), a stuck task of this computer closes
  // if its worker is certainly gone (D-120), another computer's task leaves
  // this list.
  function closable(it){return needsDecision(it);}
  function askCloseAll(items){
    const here=items.filter(it=>!it.peer&&!(it.t.remote&&!it.t.remote.from)).length;
    const own=items.filter(it=>!it.peer).length-here,others=items.length-own-here;
    const parts=[];
    if(here)parts.push(tr('Прерванные и заблокированные задачи этого компьютера закроются, если их исполнителя точно нет: ')+here+'.');
    if(own)parts.push(tr('Задачи, отправленные на другие компьютеры, закроются в этом окне: ')+own+tr('. Что с ними там, неизвестно; если связь вернётся, туда придёт отмена.'));
    if(others)parts.push(tr('Задачи других компьютеров пропадут из списка на этом компьютере: ')+others+'.');
    askConfirm(tr('Закрыть все задачи без решения?'),parts.join(' '),tr('Закрыть все'),async()=>{
      const failed=[];
      for(const it of items){
        try{
          if(it.peer)await postAPI('/api/task-hide',{peer:it.peer.peer,task:it.t.id});
          else await postAPI('/api/task-cancel',{task:it.t.id});
        }catch(e){failed.push(e.message);}
      }
      viewSignature='';await refresh();loadProjectActivity();
      if(failed.length)showError(new Error(tr('Не закрылись: ')+failed.length+'. '+failed[0]));
    });
  }
  function askClearDone(batches){
    const agent=$('agent-filter').value,computer=computerFilter;
    const count=batches.reduce((total,{items})=>total+items.length,0);
    const text=batches.some(({snapshot})=>snapshot.history_paged)
      ?tr('Завершённые задачи без отметки архива исчезнут из списка по текущему фильтру, включая ещё не загруженные. История сохранится.')
      :tr('Из списка на этом компьютере пропадут завершённые задачи: ')+count+tr('. Задачи этого компьютера пропадут и у других компьютеров; задачи других компьютеров останутся у них.');
    const action=taskSidebarPreview?tr('Очистить архив'):tr('Убрать все');
    const heading=taskSidebarPreview?tr('Очистить архив?'):tr('Убрать все завершённые задачи?');
    askConfirm(heading,text,action,async()=>{
      const failed=[];
      for(const {items,snapshot} of batches){
        const paged=snapshot.history_paged;
        if(paged){
          try{
            await postAPI('/api/task-hide-history',{project:snapshot.project,agent,computer});
            taskHistories.delete(snapshot.project);
            if(items.some(it=>!it.peer&&it.t.id===selectedTask)){selectedTask='';feed=null;feedSignature='';}
          }catch(e){failed.push(e.message);}
        }
        for(const it of items){
          if(paged&&!it.peer)continue;
          try{await postAPI('/api/task-hide',{peer:it.peer?.peer||'',task:it.t.id});}
          catch(e){failed.push(e.message);}
        }
      }
      viewSignature='';await refresh();loadProjectActivity();
      if(failed.length)showError(new Error(tr('Не убрались: ')+failed.length+'. '+failed[0]));
    });
  }
  // Owner, 2026-11-12: choosing a computer opens its newest active task, or
  // its newest task; with no computer chosen, the top task of the list.
  // On refresh (quiet) the caller loads the conversation itself, and an
  // empty list changes nothing.
  function openTopTask(quiet){
    if(taskWorkspaceCleared)return;
    const g=taskGroups(view,!taskSidebarPreview),it=g.active[0]||g.planned[0]||[...g.attention,...g.done].sort((x,y)=>String(y.t.created_at).localeCompare(String(x.t.created_at)))[0];
    if(!it){if(quiet)return;selectedTask='';selectedShared=null;feed=null;feedSignature='';renderTaskList();renderThread();return;}
    if(it.peer){selectedShared={peer:it.peer.peer,id:it.t.id};selectedTask='';feed=null;feedSignature='';renderTaskList();renderThread();startWindowWatch();return;}
    if(selectedTask===it.t.id&&!selectedShared)return;
    selectedTask=it.t.id;selectedShared=null;feed=null;feedSignature='';renderTaskList();if(!quiet){renderThread();loadFeed();}
  }
  // A model's display name (T-202): «gpt-6.2-sol[effort=low]»
  // reads «Sol 6.2 Low», «claude-opus-5-5[effort=medium]» «Opus 5.5 Medium».
  // T-274: other ids of plain words read word by word, «opus» «Opus»,
  // «grok-4.7-high-fast» «Grok 4.7 High Fast»; Cursor's own prefix is
  // left out. The window shows every model through this one rule; the
  // exact id stays in the details.
  function modelName(value){
    const m=String(value).match(/^(.*?)(?:\[effort=([a-z]+)\])?$/);
    let base=m[1];const effort=m[2]?' '+capital(m[2]):'';
    const cap=s=>s?s[0].toUpperCase()+s.slice(1):s;
    let g=base.match(/^gpt-(\d+(?:\.\d+)?)-([a-z]+)$/i);
    if(g)return cap(g[2])+' '+g[1]+effort;
    g=base.match(/^claude-([a-z]+)-(\d+)-(\d+)$/i);
    if(g)return cap(g[1])+' '+g[2]+'.'+g[3]+effort;
    if(/^[a-z][a-z0-9.]*(?:-[a-z0-9.]+)*$/i.test(base))return base.replace(/^cursor-(?=.)/i,'').split('-').map(cap).join(' ')+effort;
    return base+effort;
  }
  function taskModelLabel(t){
    const model=t.ran_model||t.model;
    return model?modelName(model):tr('по умолчанию');
  }
  function taskModelDetail(t){
    if(t.ran_model)return tr('Модель исполнителя')+': '+t.ran_model;
    return t.model?tr('Выбранная модель')+': '+t.model:tr('Модель по умолчанию');
  }
  function appendArchiveTask(row,t,name,computer,status,peer){
    row.dataset.motionTask=JSON.stringify([name,peer?.peer||'',t.id]);
    row.dataset.tooltip=t.title;
    appendTaskWhen(row,t,true);
    row.setAttribute('aria-description',tr('Компьютер')+': '+computer);
    const title=el('span',undefined,'am-task-title am-sidebar-task-title');
    if(!sidebarProject)title.append(el('span',projectTitle(name)+', ','am-muted'));
    title.append(t.title);
    const model=peer?(t.model?modelName(t.model):''):taskModelLabel(t);
    const author=(shortNames[t.agent]||t.agent)+(model?' '+model:'');
    const tokens=peer?t.tokens:t.usage&&t.usage.input_tokens+t.usage.output_tokens;
    const [text,color]=status;
    const meta=el('span',undefined,'am-archive-task-meta am-muted am-task-model-line');
    const details=el('span');
    const duration=t.state==='done'
      ?el('span',minutes(taskStart(t),t.finished_at||t.updated_at),'am-task-usage')
      :el('span',text,color);
    details.append(el('span',author),', ',duration);
    if(t.archived)details.append(', ',tr('В архиве'));
    if(tokens!=null){
      details.append(', ',el('span',tokensText(tokens)+tr(' т.'),'am-task-usage'));
    }
    meta.append(providerIcon(t.agent),details);
    row.classList.add('am-archive-task');
    row.append(title,meta);
  }
  function renderTaskList(paging=''){
    if(view?.project===project)conversationAudio?.observe(view);
    const live=$('task-list'),box=live.cloneNode(false);
    // While another project loads, its rows stay in place but cannot be
    // chosen, so the list does not collapse and grow again.
    if(view?.project!==project){if(!live.childElementCount)$('task-count').textContent='';$('archive-clear').disabled=true;live.inert=true;live.setAttribute('aria-busy','true');return;}
    live.inert=false;live.removeAttribute('aria-busy');
    // T-096: say when the agent filter hides active tasks, with a way back.
    const agentChosen=$('agent-filter').value;
    const hidden=!taskSidebarPreview&&agentChosen?(view?.tasks||[]).filter(t=>t.agent!==agentChosen&&activeStates.includes(t.state)&&(!computerFilter||taskComputer(t)===computerFilter)).length:0;
    if(hidden){
      const all=el('button',undefined,'am-task am-task-hidden');all.type='button';
      all.append(el('span',tr('Фильтр «')+(names[agentChosen]||agentChosen)+tr('» скрывает незавершённые задачи: ')+hidden,'am-task-agent'),el('span',tr('Показать всех агентов'),'am-status-run'));
      all.addEventListener('click',()=>{
        const filter=$('agent-filter');filter.value='';syncSelects();filter.dispatchEvent(new Event('change'));
      });
      box.append(all);
    }
    const projects=taskSidebarPreview?sidebarProjects():combinedTasks()?splitProjects:[project],combined=projects.length>1,menu=$('device-menu');
    const snapshots=projects.map(taskListView).filter(Boolean);
    const ownTasks=snapshots.flatMap(snapshot=>taskRows(snapshot));
    const archiveItems=[],archiveBatches=[],archivePages=[],archivePending=[];
    if(!taskSidebarPreview)$('task-count').textContent=ownTasks.length+snapshots.reduce((n,snapshot)=>n+(snapshot.shared||[]).reduce((count,p)=>count+p.tasks.length,0),0)||'';
    if(menu?.dataset.stopTask&&menu.matches(':popover-open')){
      const task=ownTasks.find(t=>t.id===menu.dataset.stopTask);
      const text=task&&canStopTask(task)?stopMessage(stopProgress(task)):'';
      if(!text)menu.hidePopover();
      else if(menu.firstElementChild.textContent!==text)menu.firstElementChild.textContent=text;
    }
    // Another computer's task is read-only and says which computer gave it.
    const ownRow=(t,name)=>{
      const selected=paneActive?name===paneActive.project&&t.id===paneActive.id:name===project&&t.id===selectedTask;
      const row=el('button',undefined,'am-task');row.type='button';row.setAttribute('aria-pressed',String(!draftOpen&&selected));
      if(taskSidebarPreview){
        const computer=t.remote&&!t.remote.from?(t.remote.name||t.remote.id):computerName('local');
        appendArchiveTask(row,t,name,computer,taskStatus(t),null);
      }else{
        // T-119: every own task says where it runs; this computer's name
        // stands out. The model it runs on follows the status below (T-202).
        const here=!(t.remote&&!t.remote.from),label=el('span',(names[t.agent]||t.agent)+tr(' на '));
        label.append(el('span',here?(view.computer_name||tr('этом компьютере')):t.remote.name,here?'am-task-here':''));
        if(t.remote?.from)label.append(fromTag(t.remote.name));
        const agent=el('span',undefined,'am-task-agent');agent.append(providerIcon(t.agent),label);
        if(t.remote)agent.title=t.remote.from?tr('Задачу дал компьютер «')+t.remote.name+'»':tr('Выполняется на компьютере «')+t.remote.name+'»';
        appendTaskWhen(agent,t);
        const [text,cls,tip,from]=taskStatus(t);
        const status=el('span',undefined,'am-task-status '+cls);if(tip)status.title=tip;
        const model=taskModelLabel(t);
        const words=el('span');status.append(words);words.append(statusPiece(text,!!t.usage||!!model,from));
        if(t.usage){const used=el('span',usageShort(t.usage),'am-task-usage');used.title=usageLong(t.usage);if(model)used.append(el('span',',','am-task-comma'));words.append(used);}
        if(model){const m=el('span',model,'am-task-usage am-task-model');m.title=taskModelDetail(t);words.append(m);}
        row.append(agent,el('span',t.title,'am-task-title'),status);
      }
      row.addEventListener('click',()=>{
        if(focusTaskWindow(t.id))return;
        if(paneBoard){switchActivePane(t,name);return;}
        if(name!==project){selectProject(name,t.id,'',null,t.title);return;}
        saveFeedPosition();
        if(draftOpen)closeTaskDraft();
        taskWorkspaceCleared=false;
        selectedTask=t.id;selectedShared=null;feedSignature='';renderTaskList();renderThread();loadFeed();if(taskSidebarPreview)renderMachines();
      });
      row.addEventListener('contextmenu',e=>taskMenu(e,t,null,name,taskSidebarPreview));
      return row;
    };
    const sharedRow=(t,p,name)=>{
      const row=el('button',undefined,'am-task am-task-shared');row.type='button';row.title=tr('Задачу дал компьютер «')+p.name+'»';
      row.setAttribute('aria-pressed',String(!draftOpen&&name===project&&selectedShared?.peer===p.peer&&selectedShared?.id===t.id));
      // T-111: another computer's task opens as a read-only card.
      row.addEventListener('click',()=>{
        const selection={peer:p.peer,id:t.id};
        selectProject(name,'','',selection,t.title);
      });
      row.addEventListener('contextmenu',e=>taskMenu(e,t,p,name));
      if(taskSidebarPreview)appendArchiveTask(row,t,name,sharedComputer(t,p),sharedStatus(t,p),p);
      else{
        // T-186: like an own task, it says where it runs; the giver is in the
        // tooltip. An older giver does not say, so it shows the giver's name.
        const label=el('span',(names[t.agent]||t.agent)+tr(' на '));label.append(el('span',sharedComputer(t,p)));
        if(t.runs_on_peer)label.append(fromTag(p.name));
        const agent=el('span',undefined,'am-task-agent');agent.append(providerIcon(t.agent),label);agent.title=tr('Задачу дал компьютер «')+p.name+'»';
        appendTaskWhen(agent,t);
        const [text,cls,tip,from]=sharedStatus(t,p);
        const words=el('span');words.append(statusPiece(text,!!t.tokens||!!t.model,from));
        if(t.tokens){
          const used=el('span',tokensText(t.tokens)+tr(' токенов'),'am-task-usage');
          if(t.model)used.append(el('span',',','am-task-comma'));
          words.append(used);
        }
        if(t.model)words.append(el('span',modelName(t.model),'am-task-usage am-task-model'));
        const status=el('span',undefined,'am-task-status '+cls);status.append(words);if(tip)status.title=tip;
        row.append(agent,el('span',t.title,'am-task-title'),status);
        if(t.report)row.append(el('span',t.report,'am-task-report'));
      }
      return row;
    };
    const section=(target,name,label,items,action)=>{
      if(!items.length)return;
      if(label){
        const head=el('div',undefined,'am-label am-task-section');head.append(el('span',label));
        if(action)head.append(action);
        target.append(head);
      }
      for(const it of items)target.append(it.peer?sharedRow(it.t,it.peer,name):ownRow(it.t,name));
    };
    function appendHistoryButton(target,pages){
      const loading=pages.some(page=>page.loading);
      const label=pages.length===1?tr('Показать ещё 10'):tr('Показать ещё');
      const older=el('button',loading&&!taskSidebarPreview?tr('Загружаем…'):label,'am-task-section-action');
      const names=pages.map(page=>page.name);
      older.type='button';older.disabled=loading;older.dataset.projects=JSON.stringify(names);
      older.addEventListener('click',()=>loadOlderTaskPages(names));
      const more=el('div',undefined,'am-label am-task-section');
      more.append(older);
      if(taskSidebarPreview){
        more.classList.add('am-archive-more');
        if(loading)more.append(activityLoader('am-archive-loading',tr('Загружаем…')));
      }
      target.append(more);
    }
    for(const name of projects){
      const snapshot=taskListView(name);
      const target=combined&&!taskSidebarPreview?el('section',undefined,'am-task-project'):box;
      if(target!==box){
        target.dataset.project=name;target.setAttribute('aria-label',projectTitle(name));
        target.append(el('h3',projectTitle(name),'am-label am-task-section'));
        box.append(target);
      }
      if(!snapshot){
        if(combined){
          const status=el('p',auxError===name?tr('Проекты недоступны'):tr('Загружаем…'),'am-small am-muted');
          if(taskSidebarPreview)archivePending.push(status);
          else target.append(status);
        }
        continue;
      }
      const groups=taskGroups(snapshot),before=target.children.length;
      const history=currentTaskHistory(snapshot);
      const actions=(items,label,pick)=>{
        if(!items.length)return null;
        const button=el('button',label,'am-task-section-action');button.type='button';
        button.addEventListener('click',pick);return button;
      };
      if(taskSidebarPreview){
        const done=groups.done.filter(({t})=>finishedStates.includes(t.state));
        const clearable=done.filter(({t})=>!t.archived);
        if(clearable.length)archiveBatches.push({items:clearable,snapshot});
        const recent=new Set((snapshot.tasks||[]).map(t=>t.id));
        for(const it of done){
          const {t,peer}=it;
          const batch=peer||recent.has(t.id)?0:history?.rows.get(t.id)?.batch??0;
          archiveItems.push({...it,name,batch,ended:Date.parse(t.finished_at||t.updated_at||t.created_at)||0});
        }
      }else{
        section(target,name,tr('Активные'),groups.active);
        section(target,name,tr('Запланированные'),groups.planned);
        const closableItems=groups.attention.filter(closable);
        section(target,name,tr('Требуют решения'),groups.attention,actions(closableItems,tr('Закрыть все'),()=>askCloseAll(closableItems)));
        const clearable=groups.done.filter(({t})=>!t.archived);
        section(target,name,tr('Завершённые'),groups.done,actions(clearable.length>1?clearable:[],tr('Убрать все'),()=>askClearDone([{items:clearable,snapshot}])));
      }
      if(snapshot.history_paged&&(name!==project||windowHistoryScope===taskWindowQuery())&&(history?history.next:snapshot.history_next)){
        if(taskSidebarPreview)archivePages.push({name,loading:!!history?.loading});
        else appendHistoryButton(target,[{name,loading:!!history?.loading}]);
      }
      if(!taskSidebarPreview&&target.children.length===before)target.append(el('p',name?(combined||computerFilter||$('agent-filter').value?tr('Здесь задач нет'):tr('Задач пока нет. Когда координатор раздаст первые, они появятся здесь.')):'','am-small am-muted'));
    }
    if(taskSidebarPreview){
      // Project cursors are independent. Add each fetched batch below the rows already shown.
      archiveItems.sort((a,b)=>a.batch-b.batch||b.ended-a.ended);
      for(const {t,peer,name} of archiveItems)box.append(peer?sharedRow(t,peer,name):ownRow(t,name));
      box.append(...archivePending);
      if(archivePages.length)appendHistoryButton(box,archivePages);
      $('task-count').textContent=archiveItems.length||'';
      if(!box.childElementCount)box.append(el('p',tr('В архиве пока нет задач'),'am-small am-muted'));
      const clear=$('archive-clear');
      clear.hidden=false;
      clear.disabled=!archiveBatches.length;
      clear.onclick=archiveBatches.length?()=>askClearDone(archiveBatches):null;
    }
    const scope=JSON.stringify([projects,agentChosen,computerFilter]);
    if(live.innerHTML===box.innerHTML){taskListScopes.set(live,scope);return;}
    if(taskSidebarPreview&&taskListScopes.get(live)===scope&&(paging||archivePages.some(page=>page.loading))){
      const {top,bottom}=live.getBoundingClientRect();
      const footer=live.lastElementChild;
      const rows=[...live.children];
      const reveal=paging==='loaded'&&footer?.classList.contains('am-archive-more')&&footer.getBoundingClientRect().top<bottom;
      const oldKeys=reveal?new Set(rows.map(row=>row.dataset.motionTask)):null;
      const anchor=rows.find(row=>row.dataset.motionTask&&row.getBoundingClientRect().bottom>top);
      const anchorTop=anchor?.getBoundingClientRect().top;
      const scrollTop=live.scrollTop;
      updateFeedChildren(live,[...box.children],null,row=>row.dataset.motionTask);
      live.scrollTop=anchor?.isConnected?live.scrollTop+anchor.getBoundingClientRect().top-anchorTop:scrollTop;
      if(oldKeys){
        const added=[...live.children].find(row=>!oldKeys.has(row.dataset.motionTask)&&row.dataset.motionTask);
        if(added)live.scrollTop+=Math.max(0,added.getBoundingClientRect().bottom-bottom);
      }
    }else replaceTaskRows(live,box,scope);
  }
  // Coordinator connection (T-039): the client runs Claude's own
  // `claude mcp add` in the project folder; the owner never opens a terminal.
  let linkBusy='',linkBusyProject='',linkRemoving=false,linkFailure=null;
  async function connectCoordinator(agent,name=view?.project){
    if(!name||linkBusy)return;
    linkBusy=agent;linkBusyProject=name;
    if(linkFailure?.project===name&&linkFailure?.agent===agent)linkFailure=null;
    renderThread();renderCoordinatorRow();
    try{
      const r=await postAPI('/api/coordinator-connect',{project:name,agent},40000);
      if(r.result?.state==='failed')linkFailure={project:name,agent,detail:r.result.detail||''};
    }catch(error){linkFailure={project:name,agent,detail:error.message};}
    finally{linkBusy='';linkBusyProject='';await refreshProjectSettings(name);}
  }
  function askRemoveCoordinator(agent,name){
    if(!name||linkBusy)return;
    const title=agent==='antigravity'?antigravityName:names[agent];
    askConfirm(tr('Удалить MCP-плагин?'),title+' · '+projectTitle(name)+'\n'+tr('Kotel удалит свою запись MCP для этого проекта.'),tr('Удалить'),async()=>{
      if(linkBusy||projectSettingsView()?.project!==name)throw new Error(tr('Откройте настройки нужного проекта.'));
      linkBusy=agent;linkBusyProject=name;linkRemoving=true;
      if(linkFailure?.project===name&&linkFailure?.agent===agent)linkFailure=null;
      renderCoordinatorRow();
      try{
        const r=await postAPI('/api/coordinator-remove',{project:name,agent},40000);
        if(!['missing','no_claude','no_codex','no_cursor'].includes(r.result?.state)){
          throw new Error(r.result?.detail||tr('Не удалось подтвердить удаление записи MCP.'));
        }
      }finally{linkBusy='';linkBusyProject='';linkRemoving=false;await refreshProjectSettings(name);}
    });
  }
  async function connectReadyCoordinators(){
    const ready=id=>(view?.agents||[]).some(a=>a.agent===id&&a.cli);
    const link=id=>coordinatorLink(id);
    for(const agent of ['claude','codex','cursor']){
      if(!ready(agent))continue;
      const state=link(agent)?.state;
      if(state==='connected'||state==='no_folder'||state==='other'||state==='off')continue;
      await connectCoordinator(agent);
    }
  }
  // The coordinator registrations on the Project page are scoped to its folder.
  function renderCoordinatorRow(){
    const box=$('coord-box'),settings=projectSettingsView();if(!box||!settings)return;
    const heading=el('h3',tr('MCP-плагины'),'am-settings-card-title');
    heading.id='coord-title';
    const roster=el('div',undefined,'am-agent-roster am-settings-roster');
    roster.append(heading);
    for(const agent of ['claude','codex','cursor','antigravity']){
      const link=coordinatorLink(agent,settings);
      if(agent!=='antigravity'||link)roster.append(coordinatorAgentRow(agent,link||{state:'unknown'},settings.project));
    }
    const body=el('section');body.id='coord-box';body.dataset.project=settings.project;
    body.setAttribute('aria-labelledby',heading.id);body.append(roster);
    if(box.dataset.project!==settings.project||box.innerHTML!==body.innerHTML)box.replaceWith(body);
  }
  const coordinatorLinkKeys={claude:'coordinator_link',codex:'codex_link',cursor:'cursor_link',antigravity:'antigravity_link'};
  function coordinatorLink(agent,snapshot=view){return snapshot?.[coordinatorLinkKeys[agent]];}
  function coordinatorAgentOn(agent){
    const link=coordinatorLink(agent);
    return link?.state==='connected';
  }
  function coordinatorAgentRow(agent,link,projectName){
    const title=agent==='antigravity'?antigravityName:names[agent];
    const row=el('div',undefined,'am-card am-agent-card am-coord-row');
    row.dataset.provider=agent;
    const head=el('div',undefined,'am-agent-head');
    const text=el('div',undefined,'am-access-text');
    const name=el('h4',undefined,'am-provider-heading');
    name.append(providerIcon(agent),el('span',title));
    const status=el('p',tr('Не установлен'),'am-access-note am-agent-version');
    text.append(name,status);
    head.append(text);
    row.append(head);
    const connect=[tr('Установить'),()=>connectCoordinator(agent,projectName)];
    const remove=[tr('Удалить'),()=>askRemoveCoordinator(agent,projectName)];
    let action=connect,extraAction=null;
    const failure=linkFailure?.project===projectName&&linkFailure?.agent===agent?linkFailure:null;
    if(linkBusy===agent&&linkBusyProject===projectName){
      row.setAttribute('aria-busy','true');
      status.textContent=linkRemoving?tr('Удаляем…'):tr('Устанавливаем…');
      action=null;
    }else if(link.state==='connected'){
      status.textContent=tr('Установлено');
      action=remove;
      if(link.server_name==='messenger')status.title=tr('В проекте сохранено подключение «messenger». Для существующего чата оставьте это имя.');
    }else if(failure){
      status.textContent=tr('Ошибка подключения');
      if(failure.detail)text.append(el('p',failure.detail,'am-access-note am-agent-version am-coord-detail'));
      action=[tr('Повторить'),connect[1]];
    }else if(link.state==='no_'+agent){
      status.textContent=tr('Настройте агента');
      action=[tr('Агенты'),()=>show('agents')];
    }else if(link.state==='no_folder'){
      status.textContent=tr('Нет папки проекта');
      action=null;
    }else if(link.state==='other'||link.state==='off'){
      status.textContent=link.state==='other'?tr('Конфликт настроек MCP'):tr('Выключено в настройках агента');
      if(link.state==='other')text.append(el('p',tr('Имя «kotel» или «messenger» уже занято другой записью MCP.'),'am-access-note am-agent-version am-coord-detail'));
      action=null;
    }else if(link.state==='unknown'){
      status.textContent=tr('Настройки недоступны');
      if(link.detail)text.append(el('p',link.detail,'am-access-note am-agent-version am-coord-detail'));
    }else if(link.state==='stale'){
      status.textContent=tr('Нужно обновить подключение');
      extraAction=remove;
    }
    if(action){
      const controls=el('div',undefined,'am-agent-roster-actions');
      for(const [label,run] of [extraAction,action].filter(Boolean)){
        const button=el('button',label);
        button.type='button';
        button.disabled=!!linkBusy;
        button.addEventListener('click',run);
        controls.append(button);
      }
      head.append(controls);
    }
    return row;
  }
  // Whether this computer's Claude Code is the project's coordinator. Other
  // computers are not shown: any computer may have its own (owner, T-152).
  function coordinatorPlace(){
    return view?.coordinator?.connected||Object.keys(coordinatorLinkKeys).some(coordinatorAgentOn);
  }
  // First-run setup links to the same settings used during normal work.
  function welcome(){
    const box=el('section',undefined,'am-settings am-welcome');
    const intro=el('div',undefined,'am-welcome-intro');
    intro.append(el('h2',tr('Добро пожаловать в Kotel'),'am-welcome-title'),
      el('p',tr('Настройте проект и добавьте агента, чтобы отправить первую задачу.'),'am-muted'));
    const steps=el('div',undefined,'am-card am-steps am-welcome-steps');
    const hasProject=!!view.project,hasFolder=hasProject&&!!view.folder;
    const projectAction=hasProject?[tr('Указать папку'),()=>show('project')]:[tr('Создать проект'),openProjectDialog];
    steps.append(stepRow(hasFolder?'ok':1,tr('Проект'),
      hasFolder?projectTitle(view.project):hasProject?tr('Укажите папку проекта на этом компьютере.'):tr('Задайте название и выберите папку проекта.'),
      hasFolder?null:projectAction));

    const agents=view.agents||[];
    const localModels=taskDraftModels({id:'',agents});
    steps.append(stepRow(localModels.length?'ok':2,tr('Агенты на этом компьютере'),
      localModels.length?tr('Модель для задачи доступна.'):tr('Настройте агента и включите хотя бы одну модель.'),
      localModels.length?null:[tr('Настроить агентов'),()=>show('agents')]));

    const peers=welcomePeerCount();
    steps.append(stepRow(peers?'ok':3,tr('Другие компьютеры'),
      peers?tr('В сети: ')+peers:tr('По желанию подключите другие компьютеры через сервер.'),
      peers?null:[tr('Настроить подключение'),()=>show('server')]));

    const place=hasProject&&coordinatorPlace();
    const linked=Object.keys(coordinatorLinkKeys).filter(coordinatorAgentOn);
    const who=linked.map(agent=>agent==='antigravity'?antigravityName:names[agent]).join(', ');
    const codexBare=linked.length===1&&linked[0]==='codex'&&agents.some(a=>a.agent==='codex'&&a.trust?.state==='not_trusted');
    const coordSub=codexBare?tr('Записано. Подтвердите доверие папке кнопкой «Доверять» на карточке Codex во вкладке «Агенты».'):
      place?(who?tr('Подключён: ')+who:tr('Подключён на этом компьютере')):
      tr('По желанию подключите чат, который будет распределять задачи.');
    steps.append(stepRow(place&&!codexBare?'ok':4,tr('Координатор'),coordSub,
      !hasProject||place&&!codexBare?null:codexBare?[tr('Проверить доверие'),()=>show('agents')]:[tr('Настроить координатора'),()=>show('project')]));
    box.append(intro,steps);
    if(!hasProject)box.append(setupButton(tr('Начать личный чат'),()=>openPersonalChat().catch(showError)));
    return box;
  }
  function restrictedAccessDetail(provider){
    switch(provider){
      case 'codex':return tr('Работает в песочнице с записью в папку проекта.');
      case 'claude':return tr('Может редактировать проект. Команды проверяются по правилам Claude Code.');
      case 'cursor':return tr('Работает в песочнице Grok Build.');
      default:return tr('Применяются ограничения агента.');
    }
  }
  function showComposerAccess(node,enabled,remote='',compact=false,provider='',requestedFull=false,executorDefault=false){
    node.hidden=enabled==null&&!remote&&!executorDefault;
    const remoteDetail=tr('Доступ задаётся на {computer}').replace('{computer}',()=>remote);
    const label=requestedFull?tr('Запрошен полный доступ'):executorDefault?tr('Как на компьютере исполнителя'):remote?(compact?tr('Доступ на {computer}').replace('{computer}',()=>remote):remoteDetail):enabled?tr('Полный доступ'):tr('С ограничениями');
    const detail=requestedFull?tr('Полный доступ действует, только если его разрешил компьютер исполнителя.'):
      executorDefault?tr('Использовать доступ, заданный для этого агента.'):remote?remoteDetail:enabled?tr('Доступ к сети и файлам за пределами проекта без подтверждения.'):restrictedAccessDetail(provider);
    if(requestedFull||!executorDefault&&!remote&&enabled===true)node.dataset.accessMode='full';
    else if(!executorDefault&&!remote&&enabled===false)node.dataset.accessMode='standard';
    else delete node.dataset.accessMode;
    node.title=node.hidden?'':detail;
    node.setAttribute('aria-label',label);
    node.replaceChildren();
    if(node.hidden)return;
    const icon=svgIcon(['M12 2.25 3.75 6v5.25c0 4.5 3 7.5 8.25 10.5 5.25-3 8.25-6 8.25-10.5V6z']);
    node.append(icon);
  }
  function showComposerRoute(node,icon,label,detail=label){
    const name=node.lastElementChild;
    if(name)name.textContent=label;
    else node.append(svgIcon(icon),el('span',label));
    node.title=detail;
  }
  function taskDraftComputers(name){
    const local={id:'',name:view?.computer_name||tr('Этот компьютер'),agents:view?.agents||[]};
    return [...((view?.projects||[]).find(p=>p.name===name)?.folder&&!['queued','updating'].includes(view.local_update?.state)?[local]:[]),
      ...(server?.peers||[]).filter(p=>peerFresh(p)&&!p.update_pending&&p.ready?.accept!==false&&
        (!Array.isArray(p.ready?.projects)||p.ready.projects.includes(name))),
      ...teamPeers().filter(p=>teamOnline(p)&&(p.project===name||p.projects?.includes(name))&&p.models?.length)
        .map(p=>({...p,agents:[{agent:'claude',models:p.models}]}))].filter(p=>p.agents?.some(a=>!a.paused));
  }
  // Menu order is a presentation choice. Keep custom IDs and saved defaults intact.
  const modelFamilies=['auto','composer','grok','luna','terra','sol','astra','haiku','sonnet','opus','fable','argon','hydrogen','carbon','neon'];
  const effortLevels=['','minimal','low','medium','high','xhigh','max','ultra'];
  const modelCollator=new Intl.Collator('en',{numeric:true});
  function orderedModels(ids){
    const entries=Array.from(ids,id=>{
      const family=id.split(/[-[]/).find(word=>modelFamilies.includes(word));
      const effort=id.match(/(?:\[effort=|-)(minimal|low|medium|high|xhigh|max|ultra)(?:\]|-fast)?$/);
      const base=(effort?id.slice(0,effort.index):id).replace(/^cursor-/,'').replace(/-fast$/,'');
      return {id,base,family:family?modelFamilies.indexOf(family):modelFamilies.length,effort:effortLevels.indexOf(effort?.[1]||'')};
    });
    return entries.sort((a,b)=>a.family-b.family||modelCollator.compare(a.base,b.base)||
      a.effort-b.effort||modelCollator.compare(a.id,b.id)).map(entry=>entry.id);
  }
  function taskDraftModels(computer){
    const usesCoordinatorModels=computer?.version==='dev'||
      (isStableVersion(computer?.version)||(/^\d+\.\d+\.\d+-preview\.\d+$/.test(computer?.version)&&updateBuildNumber(computer.version)>=82));
    return (computer?.agents||[]).filter(a=>!a.paused).flatMap(a=>{
      const agent=names[a.agent]||a.agent;
      const configured=view?.coordinator_models?.[a.agent]??a.models??[];
      const available=computer.id&&!usesCoordinatorModels
        ?configured.filter(id=>a.models?.includes(id)):configured;
      return orderedModels(available)
        .map(model=>[a.agent+':'+model,agent+' '+modelName(model)]);
    });
  }
  function canDraftTask(name){
    return online&&taskDraftComputers(name).some(computer=>taskDraftModels(computer).length);
  }
  let draftCanSend=false;
  const syncComposerCommands=new Map();
  function renderDraftAction(){
    const input=$('task-draft-text');
    const dictation=composerDictation?.submissionState(input);
    const send=$('task-draft-send');
    send.hidden=!dictation&&!taskDraftMessage(input);
    send.disabled=send.hidden||!draftCanSend||!!composerAttachmentProblem(input)||dictation==='queued';
  }
  function renderTaskDraft(preferredProject,preferredComputer){
    const projectSelect=$('task-draft-project'),computerSelect=$('task-draft-computer'),modelSelect=$('task-draft-model');
    const projects=(view?.projects||[]).map(p=>[p.name,p.title||p.name]);
    const requested=typeof preferredProject==='string'?preferredProject:projectSelect.value;
    const name=projects.some(([key])=>key===requested)?requested:sidebarProject||project;
    projectSelect.dataset.selectedProject=name;
    projectOptions(projectSelect,[...projects,['__new',tr('Открыть папку…')]],name,draftSending||!online);
    const computers=taskDraftComputers(name);
    const selected=computerSelect.selectedOptions[0];
    const target=preferredComputer??selected?.value;
    const teamRoute=target?.startsWith('team-');
    const current=computers.find(p=>p.id===target);
    const missing=teamRoute&&!current;
    const computer=missing?null:current||computers.find(p=>taskDraftModels(p).length)||computers[0];
    const options=computers.map(p=>[p.id,p.name]);
    if(missing)options.push([target,selected?.value===target?selected.textContent:target]);
    projectOptions(computerSelect,options,missing?target:computer?.id||'',draftSending||!options.length);
    for(const [index,p] of computers.entries()){
      if(p.network)computerSelect.options[index].dataset.network=p.network;
      else delete computerSelect.options[index].dataset.network;
    }
    if(missing&&selected?.dataset.network)computerSelect.selectedOptions[0].dataset.network=selected.dataset.network;
    const models=taskDraftModels(computer);
    const providerName=models[0]?.[0].split(':')[0];
    const choices=models.map(([key])=>key).filter(key=>key.startsWith(providerName+':'));
    const preferred=choices.find(key=>key===providerName+':'+preferredTaskModels[providerName])||
      choices.find(key=>/\bmedium\b/.test(key))||choices[0]||'';
    const savedDefault=defaultTaskModel;
    const model=models.some(([key])=>key===modelSelect.value)?modelSelect.value:
      models.some(([key])=>key===savedDefault)?savedDefault:preferred;
    projectOptions(modelSelect,models,model,draftSending||!models.length);
    const provider=model.split(':',1)[0];
    const agent=computer?.agents.find(a=>a.agent===provider);
    const access=$('task-draft-access');
    const route=JSON.stringify([name,computer?.id,provider]);
    if(access.dataset.route!==route){access.dataset.route=route;access.value='';}
    if(access.value==='full'&&!computer?.id&&!agent?.full_access)access.value='';
    const restricted=teamDraftSelected();
    if(restricted)access.value='standard';
    access.disabled=draftSending||restricted;
    showComposerAccess(access,access.value?access.value==='full':agent&&!computer.id?!!agent.full_access:null,
      !access.value&&agent&&computer.id?(computer.name||tr('компьютере исполнителя')):'',false,provider,
      access.value==='full'&&!!computer?.id);
    if(restricted)access.title=tr('Исполнитель команды может прочитать задачу, задать вопрос и отправить отчёт.');
    const input=$('task-draft-text');
    if(input.readOnly!==draftSending){
      input.readOnly=draftSending;
      sizeComposer(input,!draftSending);
    }
    $('task-draft-add').disabled=draftSending||restricted;
    const attachmentProblem=composerAttachmentProblem(input);
    draftCanSend=!draftSending&&online&&!!name&&!!computer&&!!model;
    renderDraftAction();
    const sending=$('task-draft-sending'),sendingText=draftSending?tr('Отправляем задачу…'):'';
    if(sending.textContent!==sendingText)sending.textContent=sendingText;
    const status=$('task-draft-status');
    if(!draftSending){
      const caption=draftAttempt?.error||attachmentProblem||(missing?tr('Выбранный компьютер команды недоступен. Выберите другой компьютер или дождитесь подключения.'):!computer?tr('Для этого проекта нет доступных компьютеров с агентами.'):!models.length?tr('Включите модель в настройках агента.'):!online?tr('Клиент недоступен'):'');
      status.textContent=statusCaption(caption);
      status.classList.toggle('am-status-bad',!!(draftAttempt?.error||attachmentProblem));
    }
    composerDictation?.sync();
    syncSelects();
    syncComposerCommands.get(input)?.();
  }
  $('task-draft-access').addEventListener('click',event=>{
    const button=event.currentTarget,rect=button.getBoundingClientRect();
    const provider=$('task-draft-model').value.split(':')[0];
    const remote=!!$('task-draft-computer').value;
    const choices=composerAccessChoices(provider,remote);
    popMenu(rect.left,rect.bottom,choices.map(([value,text,detail])=>({text,detail,accessMode:value,selected:value===button.value,pick:()=>{button.value=value;renderTaskDraft();button.focus();}})),null,'',button);
  });
  function composerAccessChoices(provider,remote){
    const choices=[
      ['',tr('Как на компьютере исполнителя'),tr('Использовать доступ, заданный для этого агента.')],
      ['standard',tr('С ограничениями'),restrictedAccessDetail(provider)]
    ];
    if(remote||view?.agents?.some(a=>a.agent===provider&&a.full_access)){
      const detail=remote?tr('Полный доступ действует, только если его разрешил компьютер исполнителя.'):
        tr('Доступ к сети и файлам за пределами проекта без подтверждения.');
      choices.push(['full',tr('Полный доступ'),detail]);
    }
    return choices;
  }
  function closeTaskDraft(){
    draftAttachmentContext++;
    composerDictation?.cancel();
    draftOpen=false;
    $('task-new').setAttribute('aria-expanded','false');
    $('task-draft').hidden=true;
    if($('task-draft-add').getAttribute('aria-expanded')==='true')$('task-draft-add-menu').hidePopover();
    feedSignature='';
  }
  function openTaskDraft(focus=true,name,computer){
    draftOpen=true;
    $('task-new').setAttribute('aria-expanded','true');
    $('task-draft').hidden=false;
    if(!$('task-draft-text').value)$('task-draft-project').value=paneActive?.project||sidebarProject||project;
    renderThread();
    if(name){draftAttachmentContext++;renderTaskDraft(name,computer);}
    if(focus)$('task-draft-text').focus();
    renderMachines();renderTaskList();
  }
  const composerAttachments=new Map();
  const composerAttachmentCards=new WeakMap();
  const composerAttachmentBytes=112*1024;
  const composerImageTypes=new Map([
    ['png','image/png'],['jpg','image/jpeg'],['jpeg','image/jpeg'],
    ['webp','image/webp'],['gif','image/gif'],['avif','image/avif'],['bmp','image/bmp'],
  ]);
  const composerAttachmentLimit=tr('Вложения превышают лимит: 112 КБ или 64 файла и папки');
  let draftAttachmentContext=0;
  function composerMessage(input){
    return [input.value.trim(),...(composerAttachments.get(input)||[]).map(item=>item.text)].filter(Boolean).join('\n\n');
  }
  function teamDraftSelected(){return $('task-draft-computer').value.startsWith('team-');}
  function composerAttachmentProblem(input){
    const attachments=composerAttachments.get(input)||[];
    if(input.id==='task-draft-text'&&teamDraftSelected()&&attachments.length)return tr('Для задачи команды уберите вложения.');
    const files=attachments.flatMap(item=>item.files||[]);
    const bytes=files.reduce((sum,file)=>sum+(file.data?atob(file.data).length:0),0);
    if(files.length>64||bytes>composerAttachmentBytes)return composerAttachmentLimit;
    if(input.id==='task-draft-text'&&attachments.some(item=>item.computer!==undefined&&item.computer!==$('task-draft-computer').value))return tr('Вложения находятся на другом компьютере');
    const text=input.id==='answer-text'?replyContent(input).text:taskDraftMessage(input);
    return text.length>input.maxLength?tr('Сообщение с вложениями слишком длинное'):'';
  }
  function updateComposerAttachments(input,items){
    composerAttachments.set(input,items);
    const field=input.closest('.am-compose-field');
    let bar=field.querySelector('.am-composer-attachments');
    if(!bar){
      bar=el('div',undefined,'am-composer-attachments');
      bar.setAttribute('role','group');
      bar.setAttribute('aria-label',tr('Вложения'));
      field.prepend(bar);
    }
    bar.hidden=!items.length;
    const cards=new Set(items.map(item=>{
      if(!composerAttachmentCards.has(item))composerAttachmentCards.set(item,composerAttachmentCard(input,item));
      return composerAttachmentCards.get(item);
    }));
    for(const card of [...bar.children])if(!cards.has(card))card.remove();
    for(const card of cards)if(card.parentNode!==bar)bar.append(card);
  }
  function composerAttachmentCard(input,item){
    const card=el('div',undefined,'am-attachment');
    card.title=item.text||item.name;
    const file=item.files?.[0];
    const suffix=item.name.match(/\.([a-z0-9]{1,8})$/i)?.[1].toLowerCase();
    const kind=file?.dir?tr('Папка'):file?suffix?.toUpperCase()||tr('Файл'):tr('Путь');
    const title=el('span',item.text||item.name,'am-attachment-name');
    const meta=el('span',kind,'am-attachment-kind');
    const info=el('div',undefined,'am-attachment-info');
    info.append(title,meta);
    const remove=iconButton(tr('Убрать вложение {name}').replace('{name}',()=>item.name),closeIconPaths,false,()=>{
      if(draftSending||answering)return;
      updateComposerAttachments(input,composerAttachments.get(input).filter(other=>other!==item));
      input.focus();input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    remove.classList.add('am-attachment-remove');
    card.append(info,remove);
    if(file?.dir||item.files?.length!==1||!file.data||file.data.length>4*Math.ceil(composerAttachmentBytes/3))return card;
    let bytes;
    try{bytes=Uint8Array.from(atob(file.data),character=>character.charCodeAt(0));}catch(_){return card;}
    const type=composerImageTypes.get(suffix);
    if(!type){
      const sample=bytes.subarray(0,1024);
      let text;
      try{text=new TextDecoder('utf-8',{fatal:true}).decode(sample,{stream:sample.length<bytes.length});}catch(_){return card;}
      if(!text.trim()||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text))return card;
      const preview=el('pre',text.split(/\r\n?|\n/).slice(0,5).join('\n'),'am-attachment-text');
      card.classList.add('am-attachment-with-text');
      card.prepend(preview);
      return card;
    }
    const url=URL.createObjectURL(new Blob([bytes],{type}));
    const preview=el('img',undefined,'am-attachment-preview');
    preview.hidden=true;preview.alt=item.name;
    card.classList.add('am-attachment-with-preview');
    preview.addEventListener('load',()=>{
      URL.revokeObjectURL(url);info.hidden=true;preview.hidden=false;
    },{once:true});
    preview.addEventListener('error',()=>{
      URL.revokeObjectURL(url);preview.remove();card.classList.remove('am-attachment-with-preview');
    },{once:true});
    card.prepend(preview);
    preview.src=url;
    return card;
  }
  function addComposerReferences(input,items){
    if(input.id==='task-draft-text'&&teamDraftSelected())return tr('Задачи команды отправляются без вложений.');
    const current=composerAttachments.get(input)||[];
    const next=[...current];
    for(const item of items){
      if(item.files&&next.some(other=>other.files&&other.name.toLowerCase()===item.name.toLowerCase()))
        return tr('Вложения с таким именем уже добавлены');
      if(item.files||!next.some(other=>other.text===item.text&&other.computer===item.computer))next.push(item);
    }
    if(next.length>16)return tr('В одно сообщение можно добавить до 16 вложений');
    updateComposerAttachments(input,next);
    input.focus();input.dispatchEvent(new Event('input',{bubbles:true}));
    return '';
  }
  function pathAttachment(path,computer){
    const parts=path.replace(/[\\/]+$/,'').split(/[\\/]/);
    return {text:path,name:parts.at(-1)||path,computer};
  }
  function setupComposerPaths(){
    const menu=$('task-draft-add-menu'),pathInput=$('task-draft-path'),manual=$('task-draft-manual-path');
    const status=$('task-draft-path-status'),insertButton=$('task-draft-insert-path'),showPath=$('task-draft-show-path');
    const draftComputer=$('task-draft-computer');
    const folderPicker=$('task-draft-folder');
    folderPicker.prepend(svgIcon(closedProjectFolder));
    const pickers=[['file',$('task-draft-file')],['folder',folderPicker]];
    const isOpen=()=>menu.matches(':popover-open');
    let target,busy=false;
    function valid(current){
      if(!current||current!==target||tab!=='tasks'||paneActive!==current.pane)return false;
      return current.isDraft?draftOpen&&!draftSending&&draftAttachmentContext===current.draftContext&&
        draftComputer.value===current.computer&&$('task-draft-project').value===current.project:
        !draftOpen&&!answering&&!$('compose').hidden&&!current.input.disabled&&selectedTask===current.task&&project===current.project;
    }
    const place=trigger=>positionPopover(menu,trigger,manual.hidden?280:320);
    function insert(path,current){
      if(!path||!isOpen()||!valid(current))return;
      const {input,trigger}=current;
      if(/[\r\n\0]/.test(path)){status.textContent=tr('Этот путь нельзя добавить');return;}
      const error=addComposerReferences(input,[pathAttachment(path,current.isDraft?current.computer:undefined)]);
      if(error){status.textContent=error;place(trigger);return;}
      menu.hidePopover();
    }
    for(const [trigger,input,isDraft] of [[$('task-draft-add'),$('task-draft-text'),true],[$('answer-add'),$('answer-text'),false]]){
      trigger.addEventListener('click',()=>{
        if(isOpen()){menu.hidePopover();return;}
        if(busy)return;
        target={trigger,input,isDraft,computer:draftComputer.value,task:selectedTask,pane:paneActive,
          project:isDraft?$('task-draft-project').value:project,draftContext:draftAttachmentContext};
        manual.hidden=true;showPath.setAttribute('aria-expanded','false');
        status.textContent='';pathInput.value='';insertButton.disabled=true;
        menu.showPopover();trigger.setAttribute('aria-expanded','true');place(trigger);
        pickers[0][1].focus({preventScroll:true});
      });
    }
    menu.addEventListener('toggle',()=>{
      if(!isOpen())target?.trigger.setAttribute('aria-expanded','false');
    });
    window.addEventListener('resize',()=>menu.hidePopover());
    draftComputer.addEventListener('change',()=>{draftAttachmentContext++;menu.hidePopover();});
    showPath.addEventListener('click',()=>{
      manual.hidden=!manual.hidden;
      showPath.setAttribute('aria-expanded',String(!manual.hidden));
      place(target.trigger);
      if(!manual.hidden)pathInput.focus({preventScroll:true});
    });
    pathInput.addEventListener('input',()=>{insertButton.disabled=!pathInput.value.trim();});
    insertButton.addEventListener('click',()=>insert(pathInput.value.trim(),target));
    menu.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();menu.hidePopover();target.trigger.focus();}
      if(event.key==='Enter'&&event.target===pathInput){event.preventDefault();insert(pathInput.value.trim(),target);}
    });
    for(const [kind,button] of pickers)button.addEventListener('click',async()=>{
      const current=target;
      if(!isOpen()||!valid(current))return;
      busy=true;for(const [,picker] of pickers)picker.disabled=true;
      status.textContent='';
      const showPickerError=text=>{
        if(isOpen()){status.textContent=text;place(current.trigger);}
        else report(current.input,text);
      };
      try{
        const {attachments}=await choosePath('attach-'+kind,pathInput.value.trim());
        if(!valid(current)||!attachments?.length)return;
        const error=addComposerReferences(current.input,[{name:attachments[0].path.split('/')[0],files:attachments}]);
        if(error){showPickerError(error);return;}
        menu.hidePopover();
      }
      catch(error){if(valid(current))showPickerError(pickerError(error));}
      finally{busy=false;for(const [,picker] of pickers)picker.disabled=false;}
    });
    const chat=root.querySelector('.am-chat-body');
    const dropLabel=el('div',tr('Перетащите файлы или папку сюда'),'am-attachment-drop');
    dropLabel.hidden=true;
    chat.append(dropLabel);
    const reset=()=>{dropLabel.hidden=true;};
    const dropTarget=()=>{
      if(tab!=='tasks'||root.querySelector('dialog:modal'))return null;
      if(draftOpen)return !draftSending&&!teamDraftSelected()?$('task-draft-text'):null;
      if(!$('compose').hidden&&!$('answer-text').disabled&&!answering)return $('answer-text');
      return null;
    };
    const isLocal=input=>input.id==='task-draft-text'?!draftComputer.disabled&&!draftComputer.value:!selectedTaskRow()?.remote;
    const report=(input,text)=>{
      const node=$(input.id==='task-draft-text'?'task-draft-status':'answer-status');
      text||=composerAttachmentProblem(input);
      node.textContent=statusCaption(text);node.classList.toggle('am-status-bad',!!text);
    };
    function addPaths(input,paths){
      if(!input)return;
      if(!isLocal(input)){report(input,tr('Укажите путь на компьютере исполнителя через меню вложений'));return;}
      if(paths.length>16){report(input,tr('В одно сообщение можно добавить до 16 вложений'));return;}
      const eligible=paths.filter(path=>typeof path==='string'&&path.length>0&&path.length<=4096&&!/[\r\n\0]/.test(path));
      if(eligible.length!==paths.length){report(input,tr('Этот путь нельзя добавить'));return;}
      report(input,addComposerReferences(input,eligible.map(path=>pathAttachment(path,input.id==='task-draft-text'?'':undefined))));
    }
    window.messengerDropFiles=(paths,x,y)=>{
      const frame=document.elementFromPoint(x,y)?.closest('.am-pane-chat');
      if(frame){
        const rect=frame.getBoundingClientRect();
        frame.contentWindow?.messengerDropFiles?.(paths,x-rect.left,y-rect.top);
        return;
      }
      reset();
      if(Array.isArray(paths)&&chat.contains(document.elementFromPoint(x,y)))addPaths(dropTarget(),paths);
    };
    window.messengerDropAttachments=(result,context,x,y)=>{
      reset();
      const input=dropTarget();
      if(context!==draftAttachmentContext||input?.id!=='task-draft-text'||!chat.contains(document.elementFromPoint(x,y)))return;
      const error=result.error==='limit'?tr('Вложения превышают лимит: 112 КБ или 64 файла и папки'):
        result.error?tr('Не удалось прочитать выбранные вложения'):addComposerReferences(input,result.groups||[]);
      report(input,error);
    };
    const fileDrop=event=>['Files','text/uri-list'].some(type=>event.dataTransfer.types.includes(type));
    chat.addEventListener('dragover',event=>{
      if(!fileDrop(event)||!dropTarget())return;
      event.preventDefault();event.dataTransfer.dropEffect='copy';dropLabel.hidden=false;
    });
    chat.addEventListener('dragleave',event=>{if(!chat.contains(event.relatedTarget))reset();});
    chat.addEventListener('drop',async event=>{
      if(!fileDrop(event))return;
      event.preventDefault();reset();
      const input=dropTarget();
      if(!input)return;
      const data=event.dataTransfer;
      if(data.files.length||[...data.items].some(item=>item.kind==='file')){
        const context=draftAttachmentContext,task=selectedTask;
        const current=()=>input===dropTarget()&&(input.id==='task-draft-text'?context===draftAttachmentContext:task===selectedTask);
        try{
          const items=await readComposerDrop(data);
          if(items.length&&current())report(input,addComposerReferences(input,items));
        }catch(error){if(current())report(input,error.message||tr('Не удалось прочитать выбранные вложения'));}
        return;
      }
      const paths=data.getData('text/uri-list').split(/\r?\n/).flatMap(line=>{
        try{
          const url=new URL(line);
          if(url.protocol!=='file:'||url.hostname&&url.hostname!=='localhost')return [];
          return [decodeURIComponent(url.pathname).replace(/^\/([a-z]:\/)/i,'$1')];
        }catch(_){return [];}
      });
      if(paths.length&&isLocal(input)){addPaths(input,paths);return;}
      report(input,tr('Перетащите файл из Finder или выберите его через меню вложений'));
    });
  }
  async function readComposerDrop(data){
    const sources=[...data.items].filter(item=>item.kind==='file').flatMap(item=>{
      const entry=item.webkitGetAsEntry?.();
      const file=entry?.isDirectory?null:item.getAsFile();
      return file||entry?[{file,entry}]:[];
    });
    if(!sources.length)sources.push(...[...data.files].map(file=>({file})));
    let remaining=composerAttachmentBytes,count=0;
    const limit=()=>Error(tr('Вложения превышают лимит: 112 КБ или 64 файла и папки'));
    const encode=async(file,path)=>{
      if(file.size>remaining)throw limit();
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(bytes.length>remaining)throw limit();
      remaining-=bytes.length;
      let binary='';
      for(let start=0;start<bytes.length;start+=8192)binary+=String.fromCharCode(...bytes.subarray(start,start+8192));
      return {path,data:btoa(binary)};
    };
    const readEntry=async(entry,path,out)=>{
      if(++count>64)throw limit();
      if(entry.isFile){
        const file=await new Promise((resolve,reject)=>entry.file(resolve,reject));
        out.push(await encode(file,path));
      }else if(entry.isDirectory){
        out.push({path,dir:true});
        const reader=entry.createReader();
        for(;;){
          const children=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));
          if(!children.length)break;
          for(const child of children)await readEntry(child,path+'/'+child.name,out);
        }
      }
    };
    const items=[];
    for(const {file,entry} of sources){
      const name=file?.name||entry.name;
      const records=[];
      if(file){
        if(++count>64)throw limit();
        records.push(await encode(file,name));
      }else await readEntry(entry,name,records);
      if(records.length)items.push({name,files:records});
    }
    return items;
  }
  function setupComposerTokens(){
    const trigger=$('answer-tokens'),menu=$('answer-token-menu');
    trigger.addEventListener('click',()=>{
      if(menu.matches(':popover-open')){menu.hidePopover();return;}
      menu.showPopover({source:trigger});
      positionPopover(menu,trigger,null,true);
      menu.focus({preventScroll:true});
    });
    menu.addEventListener('toggle',()=>trigger.setAttribute('aria-expanded',String(menu.matches(':popover-open'))));
    menu.addEventListener('keydown',event=>{
      if(event.key!=='Escape')return;
      event.preventDefault();event.stopPropagation();menu.hidePopover();trigger.focus();
    });
    window.addEventListener('resize',()=>menu.hidePopover());
  }
  function setupComposerCommands(){
    const menu=el('div',undefined,'am-select-menu am-composer-commands');
    menu.setAttribute('popover','manual');
    menu.setAttribute('role','listbox');menu.setAttribute('aria-label',tr('Команды'));
    menu.id='composer-commands';
    root.append(menu);
    for(const input of [$('task-draft-text'),$('answer-text')]){
      input.setAttribute('aria-controls',menu.id);
      let choices=[],index=0,probe=null,routeKey,engaged=false;
      const draft=input.id==='task-draft-text';
      const modelSelect=$(draft?'task-draft-model':'answer-model');
      const hide=()=>{
        if(menu.matches(':popover-open'))menu.hidePopover();
        input.removeAttribute('aria-activedescendant');
        choices=[];
      };
      const close=()=>{
        probe?.controller.abort();
        probe=null;
        engaged=false;
        hide();
      };
      const highlight=()=>{
        [...menu.children].forEach((option,i)=>option.setAttribute('aria-selected',String(i===index)));
        input.setAttribute('aria-activedescendant',menu.children[index].id);
        menu.children[index].scrollIntoView({block:'nearest'});
      };
      function codexRoute(task){
        if(!online||input.disabled||input.readOnly)return null;
        if(draft){
          const computer=$('task-draft-computer');
          if(computer.disabled||computer.value||modelSelect.disabled||!modelSelect.value.startsWith('codex:'))return null;
        }else if(task?.agent!=='codex'||task.remote)return null;
        const agent=view?.agents?.find(a=>a.agent==='codex'&&a.cli&&!a.paused);
        if(!agent)return null;
        const payload=draft?{project:$('task-draft-project').value,model:modelSelect.value.slice('codex:'.length)}:{};
        const key=JSON.stringify([payload,task?.id,modelSelect.value,agent.cli,agent.environment,agent.profile,clientInfo?.client_version]);
        return {key,payload};
      }
      async function discover(current,payload){
        try{
          const response=await fetch('/api/codex-composer-commands',{
            method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
            body:JSON.stringify(payload),signal:current.controller.signal
          });
          if(response.ok){
            const data=await response.json();
            if(data.ok===true)current.result=data.result;
          }
        }catch(_){
          // A missing, old, or disconnected client provides no capability.
        }
        if(probe===current){
          current.pending=false;
          refresh();
        }
      }
      function refresh(){
        const query=input.value.match(/^\/([a-z-]*)$/i);
        if(!query){close();return;}
        engaged=true;
        const prefix='/'+query[1].toLowerCase();
        const task=draft?null:selectedTaskRow();
        const route=codexRoute(task);
        routeKey=route?.key;
        if(probe?.key!==route?.key){
          probe?.controller.abort();
          probe=null;
        }
        if(route&&!probe&&('/usage'.startsWith(prefix)||(draft&&'/reasoning'.startsWith(prefix)))){
          probe={key:route.key,controller:new AbortController(),pending:true};
          void discover(probe,route.payload);
        }
        const reasoning=new Set((probe?.result?.reasoning||[]).map(value=>'codex:'+value));
        const supported=[...modelSelect.options].filter(option=>!option.disabled&&reasoning.has(option.value));
        const selected=choices[index]?.[0];
        choices=[
          ...(probe?.result?.usage===true?[['/usage',tr('Обновить лимиты учётной записи Codex'),()=>refreshComposerCodexLimits(input)]]:[]),
          ...(draft&&supported.some(option=>option.value!==modelSelect.value)?[
            ['/reasoning',tr('Выбрать уровень рассуждений Codex'),()=>selectViews.get(modelSelect.id)?.open(false,reasoning)]
          ]:[]),
          ...(!draft||!teamDraftSelected()?[['/attach',tr('Добавить файл или папку'),()=>$(draft?'task-draft-add':'answer-add').click()]]:[]),
          ...(draft?[
            ...($('task-draft-model').disabled?[]:[['/model',tr('Выбрать модель'),()=>selectViews.get('task-draft-model')?.trigger.click()]])
          ]:[
            ['/new',tr('Открыть новую задачу'),()=>openTaskDraft()],
            ...($('answer-tokens').hidden?[]:[['/context',tr('Показать контекст и токены задачи'),()=>$('answer-tokens').click()]]),
            ...($('task-stop').hidden||$('task-stop').disabled?[]:[['/stop',tr('Остановить задачу'),stopSelectedTask]]),
            ...(task&&!task.remote?.from&&!task.archived&&finishedStates.includes(task.state)?[
              ['/archive',tr('Отправить в архив'),()=>changeTaskArchive(task,project,'archive')]
            ]:[])
          ])
        ].filter(([command])=>command.startsWith(prefix));
        if(!choices.length){hide();return;}
        index=Math.max(0,choices.findIndex(([command])=>command===selected));
        const pick=choice=>{
          if(route?.key!==codexRoute(draft?null:selectedTaskRow())?.key){refresh();return;}
          close();input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));choice[2]();
        };
        menu.replaceChildren(...choices.map((choice,i)=>{
          const row=el('div',undefined,'am-select-option');row.id='composer-command-'+i;row.setAttribute('role','option');
          row.append(el('code',choice[0]),el('span',choice[1],'am-muted'));
          row.addEventListener('mousedown',event=>event.preventDefault());
          row.addEventListener('click',()=>pick(choice));
          return row;
        }));
        if(!menu.matches(':popover-open'))menu.showPopover();
        const field=input.closest('.am-compose-field');
        positionPopover(menu,field,260,false,true);
        highlight();
      }
      syncComposerCommands.set(input,()=>{
        if(!engaged||document.activeElement!==input)return;
        if(routeKey!==codexRoute(draft?null:selectedTaskRow())?.key)refresh();
      });
      input.addEventListener('input',refresh);
      input.addEventListener('blur',close);
      input.addEventListener('keydown',event=>{
        if(event.isComposing)return;
        if(probe?.pending&&event.key==='Enter'&&!event.shiftKey&&['/usage','/reasoning'].includes(input.value.toLowerCase())){
          event.preventDefault();event.stopImmediatePropagation();return;
        }
        if(!choices.length)return;
        if(!['ArrowDown','ArrowUp','Enter','Tab','Escape'].includes(event.key)||event.shiftKey)return;
        event.preventDefault();event.stopImmediatePropagation();
        if(event.key==='Escape'){close();return;}
        if(event.key==='Enter'||event.key==='Tab'){menu.children[index].click();return;}
        index=(index+choices.length+(event.key==='ArrowDown'?1:-1))%choices.length;
        highlight();
      },true);
      window.addEventListener('resize',close);
    }
  }
  async function refreshComposerCodexLimits(input){
    try{
      await postAPI('/api/codex-account-limits',{},35000);
      await refresh();
      if(document.activeElement===input&&!input.value&&!limitsMenu.matches(':popover-open')){
        limitsTrigger.click();
      }
    }catch(error){showError(error);}
  }
  function renderComposerTokens(task,model,available){
    const trigger=$('answer-tokens'),menu=$('answer-token-menu');
    const current=task.state==='running'?task.quiet?.live_tokens:null;
    const {used_tokens:used,capacity_tokens:capacity}=task.context_window??{};
    const hasContext=Number.isSafeInteger(used)&&used>=0&&Number.isSafeInteger(capacity)&&capacity>0;
    const hidden=!available||(!model&&!hasContext&&current==null&&!task.usage);
    if(trigger.dataset.task!==task.id||hidden)menu.hidePopover();
    trigger.dataset.task=task.id;
    trigger.hidden=hidden;
    trigger.toggleAttribute('data-context-known',hasContext);
    const progress=$('answer-context-progress');
    progress.toggleAttribute('hidden',!hasContext);
    let occupancy=tr('нет данных'),count='';
    if(hasContext){
      const fraction=Math.min(used/capacity,1);
      const percent=fraction.toLocaleString(amLocale,{style:'percent'});
      progress.setAttribute('stroke-dasharray',fraction*100+' 100');
      occupancy=tr('{percent} заполнено').replace('{percent}',percent);
      count=tr('{used} / {capacity} токенов').replace('{used}',tokensText(used)).replace('{capacity}',tokensText(capacity));
    }else if(current!=null){
      count=tr('{tokens} за текущий ход').replace('{tokens}',tokensFull(current));
    }
    $('answer-context-summary').textContent=tr('Контекстное окно')+' '+occupancy;
    if(task.agent==='cursor'&&!hasContext)$('answer-context-summary').textContent=tr('Grok Build не передал замер контекстного окна.');
    const spent=$('answer-task-total');
    spent.hidden=!task.usage;
    spent.textContent=spent.hidden?'':tr('{tokens} по задаче').replace('{tokens}',tokensFull(task.usage.input_tokens+task.usage.output_tokens));
    const details=$('answer-context-count');
    details.textContent=count;
    details.hidden=!count;
    if(menu.matches(':popover-open'))positionPopover(menu,trigger,null,true);
  }
  async function sendTaskDraft(event){
    event?.preventDefault();
    if(!draftOpen||$('task-draft-send').disabled)return;
    if(composerDictation?.finishFor($('task-draft-text'),sendTaskDraft))return;
    const originPane=paneActive;
    const selection=$('task-draft-model').value;
    const split=selection.indexOf(':');
    const payload={
      project:$('task-draft-project').value,computer:$('task-draft-computer').value,
      agent:selection.slice(0,split),model:selection.slice(split+1),text:taskDraftMessage($('task-draft-text'))
    };
    if($('task-draft-access').value)payload.access=$('task-draft-access').value;
    const files=(composerAttachments.get($('task-draft-text'))||[]).flatMap(item=>item.files||[]);
    if(files.length)payload.attachments=files;
    const key=JSON.stringify(payload);
    if(draftAttempt?.key!==key)draftAttempt={key,op:'window-'+crypto.randomUUID()};
    const at=new Date().toISOString();
    const message={kind:'task',author:'owner',text:payload.text,at,verified:true,
      attachments:files.map(({path,dir})=>({path,dir}))};
    const body=el('div',undefined,'am-message-body');
    appendOutgoingBody(body,message);
    const bubble=el('div',undefined,'am-message am-outgoing');
    bubble.append(body);
    draftOutgoing=el('article',undefined,'am-message-group');
    draftOutgoing.append(bubble);
    draftSending=true;renderThread();
    try{
      const {result:id}=await postAPI('/api/task-start',{...payload,op_id:draftAttempt.op},10000);
      if(typeof id!=='string'||!id)throw Error(tr('Действие не подтверждено. Проверьте состояние и повторите.'));
      const composerFocused=$('task-draft').contains(document.activeElement);
      const firstLine=Array.from(payload.text.split('\n',1)[0].trim());
      const title=firstLine.length>120?firstLine.slice(0,119).join('')+'…':firstLine.join('');
      const peer=[...(server?.peers||[]),...teamPeers()].find(peer=>peer.id===payload.computer);
      const task={id,title,project:payload.project,agent:payload.agent,model:payload.model,
        state:'running',created_at:at,pending_launch:true};
      if(peer)task.remote={id:peer.id,name:peer.name,unaccepted:true};
      const initialFeed={task,provisional:true,items:[message]};
      draftAttempt=null;
      if(teamDraftSelected())$('task-draft-computer').selectedIndex=-1;
      $('task-draft-access').value='';
      const input=$('task-draft-text');input.value='';updateComposerAttachments(input,[]);sizeComposer(input);
      if(originPane&&taskPanes.get(originPane.id)===originPane&&!originPane.cell.hidden){
        const active=paneActive;
        if(active===originPane&&draftOpen){
          submittedTask=id;
          closeTaskDraft();
          selectedTask=id;selectedShared=null;feed=initialFeed;feedSignature='';
        }
        replacePaneTask(originPane,task,payload.project);
        if(active===originPane)selectProject(payload.project,id,'',null,title,initialFeed);
        else activatePane(active);
      }else if(!originPane&&draftOpen){
        submittedTask=id;
        if(sidebarProject)sidebarProject=payload.project;
        selectProject(payload.project,id,'',null,title,initialFeed);
        if(tab!=='tasks')show('tasks');
      }else await refresh();
      if(composerFocused&&feed?.task.id===id&&!$('compose').hidden)$('answer-text').focus({preventScroll:true});
    }catch(error){
      if(draftAttempt)draftAttempt.error=error.message;
    }finally{
      draftSending=false;
      draftOutgoing=null;
      if(draftOpen)renderThread();
    }
  }
  function renderThread(prependHistory=false){
    if(paneBoard)syncTaskPanes();
    syncHistoryLoading();
    if(historyAnchorRoom&&historyAnchorRoute!==historyScrollRoute())clearHistoryAnchorRoom();
    const thread=$('thread'),head=$('task-head');
    const panelOpen=!!view?.project&&$('list-toggle').getAttribute('aria-expanded')==='true';
    $('task-panel').hidden=!panelOpen;$('task-layout').classList.toggle('am-queue-collapsed',!panelOpen);
    syncPaneExpansion();
    $('list-toggle').hidden=!view?.project||(!taskSidebarPreview&&tab!=='tasks');
    if(draftOpen){
      setChatOpening();
      closeSharedChat();
      if($('answer-add').getAttribute('aria-expanded')==='true')$('task-draft-add-menu').hidePopover();
      $('answer-token-menu').hidePopover();
      $('compose').hidden=true;$('lost-bar').hidden=true;$('to-bottom').hidden=true;
      if(thread.dataset.draft!=='true'){
        thread.dataset.draft='true';thread.replaceChildren();thread.setAttribute('aria-busy','false');
        head.replaceChildren(conversationTitle(tr('Новая задача')));
        feedShown='';feedSignature='';feedNeedsPosition=false;
      }
      renderTaskDraft();
      if(thread.firstElementChild!==draftOutgoing){
        thread.replaceChildren(...(draftOutgoing?[draftOutgoing]:[]));
        if(draftOutgoing)followFeedEnd(thread);
      }
      return;
    }
    if(thread.dataset.draft==='true'){delete thread.dataset.draft;head.replaceChildren();}
    const sameProject=view?.project===project;
    const selected=selectedTask?selectedTaskRow():null;
    const task=feed?.task.id===selectedTask?selected:null;
    const shared=sameProject?sharedSelection():null;
    const pending=(!sameProject&&!task)||!!(selectedTask&&!task)||!!(selectedShared&&!shared);
    const failed=chatOpenFailure?.scope===windowWatchScope()?chatOpenFailure:null;
    thread.setAttribute('aria-busy',String(pending&&!failed));
    $('compose').inert=pending;$('lost-bar').inert=pending;
    composerDictation?.sync();
    if(!shared?.t.chat)closeSharedChat();
    if(pending){
      if($('answer-add').getAttribute('aria-expanded')==='true')$('task-draft-add-menu').hidePopover();
      $('answer-token-menu').hidePopover();
      $('compose').hidden=true;$('lost-bar').hidden=true;$('to-bottom').hidden=true;
      feedShown='';feedSignature='';feedNeedsPosition=false;
      const title=selected?.title||(openingChat?.project===project&&openingChat.task===selectedTask&&openingChat.shared===selectedShared?openingChat.title:'');
      if(title){
        if(selectedTask&&taskSidebarPreview&&!paneLocation&&!paneBoard)showPrimaryTaskTab(selected||{id:selectedTask,title},!!selected);
        else if(head.textContent!==title)head.replaceChildren(conversationTitle(title));
      }else if(!paneBoard&&head.firstChild)head.replaceChildren();
      if(failed){
        showPane(thread,'load-error',failed.retry);
        setChatOpening();
      }else{
        if(thread.childElementCount)thread.replaceChildren();
        setChatOpening(tr('Загрузка…'));
      }
      return;
    }
    if(task){renderFeed({...task,quiet:feed.task.quiet,context_window:feed.task.context_window},prependHistory);restoreRecalledNotes();return;}
    $('answer-token-menu').hidePopover();
    $('compose').hidden=true;$('lost-bar').hidden=true;feedSignature='';$('to-bottom').hidden=true;
    feedShown='';feedNeedsPosition=false;
    if(shared){renderSharedTask(shared.t,shared.p);return;}
    setChatOpening();
    head.replaceChildren();
    if(!view.project){
      showPane(thread,'welcome');return;
    }
    if(taskSidebarPreview&&tab==='tasks'&&canDraftTask(sidebarProject||project)){
      openTaskDraft(false);return;
    }
    showPane(thread,showWelcome()?'welcome':'empty');
  }
  // The welcome explains the setup until this computer has seen its first
  // task or serves the network; afterwards an empty project just says so
  // (owner, 2026-11-23).
  let welcomeDone=recall('messenger-welcome-done')==='1';
  const welcomePeerCount=()=>(server?.peers||[]).filter(peerFresh).length;
  const setupPaneShown=()=>['welcome','empty'].includes($('thread').firstElementChild?.dataset.pane);
  function noteWelcomeDone(){
    if(welcomeDone)return;
    if((view?.tasks||[]).length||(view?.shared||[]).some(p=>(p.tasks||[]).length)||server?.host?.running){welcomeDone=true;remember('messenger-welcome-done','1');}
  }
  function showWelcome(){noteWelcomeDone();return !welcomeDone;}
  function showChatOpenFailure(retry){
    const scope=windowWatchScope();
    chatOpenFailure={scope,retry:()=>{
      if(windowWatchScope()!==scope)return;
      chatOpenFailure=null;renderThread();retry();
    }};
    renderThread();
  }
  function showPane(thread,kind,retry){

    if(kind!=='welcome'&&thread.firstElementChild?.dataset.pane===kind&&thread.childElementCount===1)return;
    let pane;
    if(kind==='welcome')pane=welcome();
    else if(kind==='load-error'){
      pane=el('div',undefined,'am-pane-empty am-chat-open-error');
      pane.append(el('p',tr('Не удалось загрузить чат.'),'am-muted'));
      const button=el('button',tr('Повторить'));
      button.type='button';button.onclick=retry;
      pane.append(button);
    }else{
      pane=el('div',undefined,'am-pane-empty');
      pane.append(el('p',tr('Задач пока нет'),'am-pane-empty-title am-muted'));
    }
    pane.dataset.pane=kind;thread.replaceChildren(pane);
  }
  // The feed and the window list can observe different commits. Use the
  // newer task for composer actions, keeping the list on a timestamp tie.
  function selectedTaskRow(){
    const current=feed?.task.id===selectedTask?feed.task:null;
    if(view?.project!==project)return current;
    const row=view.tasks?.find(t=>t.id===selectedTask)||currentTaskHistory(view)?.rows.get(selectedTask);
    // Server timestamps are UTC and may carry sub-millisecond precision.
    const feedAt=current?.updated_at?.replace(/Z$/,'')||'';
    const rowAt=row?.updated_at?.replace(/Z$/,'')||'';
    if(current&&row&&feedAt===rowAt&&(current.archive_version||0)>(row.archive_version||0))return current;
    return !row||feedAt>rowAt?current:row;
  }
  // The chosen task of another computer, if it is still in the lists.
  function sharedSelection(){
    if(!selectedShared)return null;
    const p=(view?.shared||[]).find(x=>x.peer===selectedShared.peer),t=p?.tasks.find(x=>x.id===selectedShared.id);
    return t?{t,p}:null;
  }
  function conversationTitle(title){
    const heading=el('h3',title,'am-conversation-title');
    heading.title=title;
    return heading;
  }
  function conversationDate(task,snapshot){
    if(!taskSidebarPreview)return null;
    const at=[
      task?.created_at,snapshot?.task?.created_at,
      snapshot?.items?.find(item=>item.kind==='task')?.at,
      task?.started_at,snapshot?.task?.started_at
    ].map(value=>Date.parse(value)).find(Number.isFinite);
    if(at===undefined)return null;
    const date=el('time',undefined,'am-chat-date am-small am-muted');
    date.id='conversation-date';
    const day=new Date(at);
    const options={weekday:'short',day:'numeric',month:'short'};
    if(day.getFullYear()!==new Date().getFullYear())options.year='numeric';
    date.dateTime=day.toISOString();
    date.textContent=day.toLocaleDateString(amLocale,options)+tr(' в ')+day.toLocaleTimeString(amLocale,{hour:'2-digit',minute:'2-digit'});
    return date;
  }
  function sharedTaskHeader(t,p){
    const title=el('div',undefined,'am-task-head');title.append(el('h3',t.title));
    title.append(el('p',(names[t.agent]||t.agent)+(t.model?' ('+modelName(t.model)+')':'')+tr(' на «')+sharedComputer(t,p)+tr('», задачу дал компьютер «')+p.name+'»','am-small am-muted'));
    const [statusText,statusCls,statusTip,from]=sharedStatus(t,p);
    const when=waitingForStartTime(t)?'':t.finished_at?', '+clock(taskStart(t))+'–'+clock(t.finished_at):tr(', начата в ')+clock(taskStart(t));
    const line=el('p',undefined,'am-small');line.append(statusLabel(statusText,statusCls,from),el('span',when,'am-muted'));
    if(statusTip)line.append(el('span',', '+statusTip,'am-muted'));
    if(t.tokens)line.append(el('span',', '+tokensText(t.tokens)+tr(' токенов'),'am-muted'));
    title.append(line);
    const headRow=el('div',undefined,'am-task-head-row');headRow.append(title);
    return headRow;
  }
  // Another computer's task (T-111): the window has only what that computer
  // shares, so the card shows it and says where the full history is.
  function renderSharedTask(t,p){
    t=sharedDisplayTask(t);
    const thread=$('thread'),head=$('task-head');
    if(taskSidebarPreview&&!paneHost&&!paneBoard)showPrimaryTaskTab(t,false);
    else head.replaceChildren(taskSidebarPreview?conversationTitle(t.title):sharedTaskHeader(t,p));
    if(t.chat){
      const key=JSON.stringify([project,p.peer,t.id]);
      if(sharedChat?.key!==key||sharedChat.thread!==thread||!thread.contains(sharedChat.list)){
        closeSharedChat();
        const status=el('div',undefined,'am-shared-chat-status');
        const list=el('div',undefined,'am-shared-chat-messages');
        const notice=el('div',undefined,'am-shared-chat-status');
        const draftKey='kotel-shared-note:'+key;
        let draft;
        try{draft=JSON.parse(recall(draftKey));}catch(_){}
        $('shared-note-text').value=draft?.text||'';
        sharedChat={key,thread,status,list,notice,peerOnline:p.age>=0&&p.age<45,peer:p.peer,task:t,parts:[],nodes:new Map(),start:0,before:'',known:'',due:0,followEnd:true,draftKey,attempt:draft?.attempt};
        if(sharedChat.attempt)sharedChat.sendStatus='unconfirmed';
        thread.replaceChildren(status,list,notice);
        loadSharedChat(sharedChat);
      }else{
        const peerOnline=p.age>=0&&p.age<45;
        const reconnected=peerOnline&&!sharedChat.peerOnline;
        const resumed=finishedStates.includes(sharedChat.task.state)&&!finishedStates.includes(t.state);
        sharedChat.task=t;sharedChat.peerOnline=peerOnline;
        if(reconnected||resumed)resumeSharedChatRead();
      }
      renderSharedComposer(sharedChat);
      toBottomState();
      return;
    }
    const history=tr('Полная история задачи на {computer}').replace('{computer}',()=>p.name);
    const summary=t.report?el('div',undefined,'am-settings'):chatStatus(tr('Отчёта пока нет.')+' '+history);
    if(t.report)summary.append(el('h3',tr('Начало отчёта')),el('p',t.report,'am-shared-report'),chatStatus(history));
    const date=conversationDate(t);
    thread.replaceChildren(...(date?[date,summary]:[summary]));
    setChatOpening();
    $('compose').hidden=true;$('lost-bar').hidden=true;
  }
  function closeSharedChat(){
    sharedChat?.pending?.abort();
    sharedChat=null;
    $('shared-compose').hidden=true;
  }
  function sharedChatCurrent(chat){
    const selected=sharedSelection();
    return sharedChat===chat&&tab==='tasks'&&!draftOpen&&view?.project===project&&
      selected?.t.id===chat.task.id&&selected?.p.peer===chat.peer&&chat.thread.contains(chat.list);
  }
  function renderSharedComposer(chat){
    const form=$('shared-compose'),status=$('shared-note-status'),input=$('shared-note-text');
    const running=chat.task.state==='running'&&!chat.task.archived;
    const show=chat.loaded&&chat.task.chat_write&&(running||!!chat.attempt||!!chat.sendStatus||!!input.value);
    const revealed=form.hidden&&show;
    form.hidden=!show;
    if(!show)return;
    input.readOnly=!!chat.sending;
    const label={
      sending:tr('Отправляем…'),
      queued:tr('Поставлено в очередь для исполнителя'),
      unconfirmed:tr('Отправка не подтверждена. Можно повторить без дубликата.'),
      refused:chat.refusal,
    }[chat.sendStatus]||(!running?tr('Задача сейчас не принимает сообщения.'):'');
    status.hidden=!label;status.textContent=statusCaption(label);
    status.classList.toggle('am-bad-text',chat.sendStatus==='refused');
    const text=input.value.trim();
    $('shared-note-send').disabled=!!chat.sending||!text||(!running&&chat.attempt?.text!==text);
    if(revealed)sizeComposer(input);
  }
  function saveSharedDraft(chat,text){
    remember(chat.draftKey,text||chat.attempt?JSON.stringify({text,attempt:chat.attempt}):'');
  }
  async function sendSharedNote(){
    const chat=sharedChat,input=$('shared-note-text');
    if(!chat||!sharedChatCurrent(chat)||$('shared-compose').hidden||$('shared-note-send').disabled)return;
    const text=input.value.trim();
    if(chat.attempt?.text!==text)chat.attempt={text,id:'window-'+crypto.randomUUID()};
    const attempt=chat.attempt;
    saveSharedDraft(chat,input.value);
    chat.sending=true;chat.sendStatus='sending';renderSharedComposer(chat);
    let result;
    try{
      ({result}=await postAPI('/api/shared-task-note',{peer:chat.peer,task:chat.task.id,op_id:attempt.id,text},12000));
    }catch(_){}
    chat.sending=false;
    // A reload or tab change while the request was pending can create a new
    // view of this draft. Never replace that view's newer text or attempt.
    const current=sharedChat?.key===chat.key?sharedChat:null;
    let saved;
    try{saved=JSON.parse(recall(chat.draftKey));}catch(_){}
    if(current!==chat&&saved?.attempt?.id!==attempt.id)return;
    const target=current||chat;
    const accepted=result?.state==='queued',refused=result?.state==='refused';
    target.sendStatus=accepted?'queued':refused?'refused':'unconfirmed';
    target.refusal=result?.reason?tr(result.reason):tr('Задача сейчас не принимает сообщения.');
    const value=current?input.value:saved?.text||text;
    const clear=accepted&&value.trim()===text;
    if(accepted||refused)target.attempt=undefined;
    saveSharedDraft(target,clear?'':value);
    if(!current)return;
    if(clear){input.value='';sizeComposer(input);}
    renderSharedComposer(target);
    if(accepted){target.due=0;loadSharedChat(target);}
  }
  function sharedChatStatus(target,label,action){
    const content=action?el('button',label,'am-plain'):el('span',label,'am-muted');
    if(action){content.type='button';content.addEventListener('click',action);}
    target.replaceChildren(content);
  }
  function activityMark(){
    const mark=el('span',undefined,'am-activity-mark');
    mark.setAttribute('aria-hidden','true');
    return mark;
  }
  function activityLoader(className,label){
    const loader=el('div',undefined,className);
    loader.setAttribute('role','status');
    loader.setAttribute('aria-label',label);
    loader.append(activityMark());
    return loader;
  }
  function setChatOpening(label=''){
    if(paneHost){
      paneHost.messengerPanePresented?.(window.frameElement,!label);
      return;
    }
    chatOpening.hidden=!label;
    if(label)chatOpening.setAttribute('aria-label',label);
  }
  let historyLoading=null,historyAnchorRoom=0,historyAnchorRoute='';
  function syncHistoryLoading(){
    if(historyLoading)
      historyLoading.loader.hidden=historyLoading.route!==historyScrollRoute()||taskThread.scrollTop>1;
  }
  function showHistoryLoading(){
    historyLoading?.loader.remove();
    const loader=activityLoader('am-history-loader-top',tr('Загружаем предыдущие сообщения…'));
    const loading={loader,route:historyScrollRoute()};
    historyLoading=loading;
    syncHistoryLoading();
    taskThread.after(loader);
    return ()=>{
      loader.remove();
      if(historyLoading===loading)historyLoading=null;
    };
  }
  function clearHistoryAnchorRoom(){
    historyAnchorRoom=0;
    historyAnchorRoute='';
    taskThread.style.removeProperty('--am-history-anchor-room');
  }
  function restoreHistoryOffset(offset){
    const top=taskThread.scrollTop+offset;
    const end=taskThread.scrollHeight-taskThread.clientHeight;
    if(top>end){
      // A short opening page can have blank space below the last message.
      // Keep that space until the reader scrolls into the normal range.
      historyAnchorRoom+=Math.ceil(top-end);
      historyAnchorRoute=historyScrollRoute();
      taskThread.style.setProperty('--am-history-anchor-room',historyAnchorRoom+'px');
    }
    taskThread.scrollTop=top;
  }
  function sharedHistoryUnavailable(chat,refresh){
    chat.olderFailed=true;
    sharedChatStatus(chat.status,tr('Повторить'),()=>loadSharedChat(chat,!refresh,refresh));
    chat.status.prepend(chatStatus(tr('Предыдущие сообщения пока недоступны')));
  }
  function updateSharedHistoryStatus(chat){
    if(chat.before||chat.start===0){
      chat.olderFailed=false;
      chat.status.replaceChildren();
    }else sharedHistoryUnavailable(chat,true);
  }
  function showSharedChatEmpty(chat){
    chat.notice.replaceChildren(...(chat.parts.length?[]:[chatStatus(tr('Сообщений пока нет'))]));
  }
  const messageAvatar=provider=>{
    const avatar=el('div',undefined,'am-avatar');
    avatar.append(providerIcon(provider));
    return avatar;
  };
  const messageAuthor=(name,model,role='',detail='')=>{
    const author=el('span',undefined,'am-meta-author');
    if(taskSidebarPreview&&role){
      author.append(name);
      if(model){
        const label=el('span',model);
        if(detail)label.title=detail;
        author.append(' ',label);
      }
      author.append(el('span',', '+role,'am-muted am-inline-role'));
      return author;
    }
    author.append(el('strong',name));
    if(model){
      const label=el('span',model,'am-meta-model');
      if(detail)label.title=detail;
      author.append(' ',label);
    }
    if(role)author.append(el('span',', '+role,'am-muted am-inline-role'));
    return author;
  };
  function renderSharedChatMessages(chat){
    const date=(chat.prefixes?.[0]?.start??chat.start)===0&&chat.parts.length?conversationDate(chat.task):null;
    const messages=[],seen=new Set();
    for(const segment of [...(chat.prefixes||[]),chat]){
      if(messages.length)messages.push({gap:true});
      for(const part of segment.parts){
        const last=messages.at(-1);
        const source=part.id||String(part.message);
        if(last?.source===source){
          last.text+=part.item.text;last.key+=part.key;
        }else{
          // A long message can appear on both sides of an unread gap.
          const id=seen.has(source)?source+'@'+segment.start:source;
          seen.add(source);
          messages.push({source,id,key:part.key,item:part.item,text:part.item.text});
        }
      }
    }
    const nodes=new Map(),ordered=date?[date]:[];
    for(const message of messages){
      if(message.gap){
        const status=el('div',undefined,'am-shared-chat-status');
        sharedChatStatus(status,tr('Загрузить пропущенные сообщения'),()=>loadSharedChat(chat,true));
        ordered.push(status);continue;
      }
      const {item,id,key,text}=message;
      let node=chat.nodes.get(id);
      if(node?.dataset.chatKey!==key){
        node=el('article',undefined,'am-message-group');
        node.dataset.chatKey=key;node.dataset.chatMessage=String(id);
        const worker=item.author==='worker';
        const row=el('div',undefined,'am-message'+(worker?'':' am-outgoing'));
        const body=el('div',undefined,'am-message-body');
        const meta=el('div',undefined,'am-meta');
        const provider=worker?chat.task.agent:item.sender_agent;
        const name=worker?(names[provider]||provider):item.sender_computer||(item.author==='owner'?tr('Владелец'):(shortNames[provider]||tr('Координатор')));
        const model=worker?chat.task.model:item.sender_model;
        if(provider&&shortNames[provider])meta.append(messageAvatar(provider));
        meta.append(messageAuthor(name,model?modelName(model):''));
        const time=el('time',clock(item.at),'am-small am-muted');
        if(item.at)time.dateTime=item.at;
        meta.append(time);
        if(item.sender_computer&&item.kind==='note'){
          const state={
            pending:[tr('В очереди'),'am-status-wait'],sent:[tr('В очереди'),'am-status-wait'],
            undelivered:[tr('Не передано исполнителю'),'am-status-bad'],
          }[item.state];
          if(state)meta.append(el('span',state[0],'am-small '+state[1]));
        }
        const content=el('div',undefined,'am-message-content');
        content.append(richText(text,undefined,undefined,false));body.append(meta,content);row.append(body);node.append(row);
      }
      nodes.set(id,node);ordered.push(node);
    }
    // Reconcile by message so an incoming page leaves existing message nodes
    // (including text selection and opened disclosures) in place.
    let cursor=chat.list.firstChild;
    for(const node of ordered){
      if(node===cursor)cursor=cursor.nextSibling;
      else chat.list.insertBefore(node,cursor);
    }
    while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next;}
    chat.nodes=nodes;
  }
  function applySharedChatPage(chat,page,older,snapshot=false){
    const {thread}=chat;
    const atEnd=chat.followEnd,previousBefore=chat.before;
    const tailBottom=older?chat.list.lastElementChild?.getBoundingClientRect().bottom:undefined;
    const rect=thread.getBoundingClientRect();
    const anchor=[...chat.nodes.values()].find(node=>{
      const bounds=node.getBoundingClientRect();
      return bounds.bottom>rect.top&&bounds.top<rect.bottom;
    });
    const anchorRect=anchor?.getBoundingClientRect();
    // Older clients can omit Before while still supplying the boundary key.
    const before=page.before||(page.start>0&&page.previous?page.start+'.'+page.previous:'');
    if(older){
      chat.followEnd=false;
      chat.parts.unshift(...(page.parts||[]));chat.start=page.start;chat.before=before;
    }else{
      const prefix=page.start-chat.start;
      if(!snapshot&&prefix>0&&page.previous&&chat.parts[prefix-1]?.key===page.previous){
        chat.parts.splice(prefix,chat.parts.length-prefix,...(page.parts||[]));
      }else{
        if(!snapshot&&chat.parts.length&&page.start>chat.start+chat.parts.length){
          (chat.prefixes??=[]).push({start:chat.start,parts:chat.parts,before:chat.before});
        }else chat.prefixes=[];
        chat.parts=page.parts||[];chat.start=page.start;chat.before=before;
      }
      chat.known=page.known||'';chat.after=page.after||'';
    }
    while(chat.prefixes?.length){
      const prefix=chat.prefixes.at(-1);
      if(chat.start>prefix.start+prefix.parts.length)break;
      const overlap=chat.start-prefix.start;
      if(overlap>0){
        const boundary=chat.start+'.'+prefix.parts[overlap-1]?.key;
        if(chat.before!==boundary){chat.prefixes=[];break;}
        chat.parts=prefix.parts.slice(0,overlap).concat(chat.parts);
        chat.start=prefix.start;chat.before=prefix.before;
      }
      chat.prefixes.pop();
    }
    renderSharedChatMessages(chat);
    if(older||!chat.olderFailed||snapshot||chat.start===0||chat.before!==previousBefore)updateSharedHistoryStatus(chat);
    showSharedChatEmpty(chat);
    const retained=anchor&&chat.nodes.get(anchor.dataset.chatMessage);
    if(!older&&atEnd){
      thread.scrollTop=thread.scrollHeight;
    }else if(retained){
      const newRect=retained.getBoundingClientRect();
      if(older)restoreHistoryOffset(anchor!==retained?newRect.bottom-anchorRect.bottom:newRect.top-anchorRect.top);
      else thread.scrollTop+=newRect.top-anchorRect.top;
    }else if(tailBottom!==undefined&&chat.list.lastElementChild){
      restoreHistoryOffset(chat.list.lastElementChild.getBoundingClientRect().bottom-tailBottom);
    }
    chat.scrollTop=thread.scrollTop;
    toBottomState();
  }
  async function loadSharedChat(chat,older=false,refresh=false){
    if(!sharedChatCurrent(chat)||document.hidden||(older&&!chat.before))return;
    if(chat.pending){
      if((older||refresh)&&!chat.loadingOlder){
        chat.queuedHistory={older,refresh};
        chat.pending.abort();
      }
      return;
    }
    chat.loadingOlder=older||refresh;
    const queued=chat.sendStatus==='queued';
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),20000);
    chat.pending=controller;
    const target=chat.notice;
    const computer=sharedSelection().p.name;
    const stopLoading=older||refresh?showHistoryLoading():null;
    if(!older&&!refresh&&!chat.loaded&&!chat.parts.length){
      target.replaceChildren();
      setChatOpening(tr('Загружаем переписку с {computer}…').replace('{computer}',()=>computer));
    }
    const params=new URLSearchParams({peer:chat.peer,task:chat.task.id});
    if(older)params.set('before',chat.before);
    else if(!refresh&&(!chat.start||chat.before)){
      if(chat.known){params.set('known',chat.known);params.set('watch','1');}
      if(chat.after)params.set('after',chat.after);
    }
    let retryable=true;
    let failureMessage=tr('Переписка недоступна');
    try{
      if(older){
        try{
          const cached=await api('/api/shared-task-chat-cache?'+params,800);
          if(!sharedChatCurrent(chat)||controller.signal.aborted)return;
          if(cached.state==='ready'){
            applySharedChatPage(chat,cached,true);
            return;
          }
        }catch(_){}
        if(!sharedChatCurrent(chat)||controller.signal.aborted)return;
      }
      const response=await fetch('/api/shared-task-chat?'+params,{
        headers:{Authorization:'Bearer '+token},cache:'no-store',signal:controller.signal
      });
      if(!response.ok){
        retryable=response.status>=500||[408,429].includes(response.status);
        throw Error('chat unavailable');
      }
      const page=await response.json();
      if(!sharedChatCurrent(chat)||chat.queuedHistory)return;
      if(page.state==='ready'){
        if(!older)chat.loaded=true;
        applySharedChatPage(chat,page,older,refresh);
        if(older&&chat.before===params.get('before')){
          sharedHistoryUnavailable(chat,true);
          return;
        }
      }else if(page.state==='unchanged'&&!older&&!refresh){
        chat.loaded=true;
        showSharedChatEmpty(chat);
      }else if(page.state==='changed'&&older){
        sharedHistoryUnavailable(chat,true);
        return;
      }else{
        if(!older&&!refresh&&['unavailable','unsupported'].includes(page.state)){
          chat.loaded=false;renderSharedComposer(chat);
          chat.prefixes=[];chat.parts=[];chat.nodes.clear();chat.list.replaceChildren();chat.status.replaceChildren();
          chat.before='';chat.known='';chat.after='';chat.start=0;
        }
        retryable=['timeout','busy','offline'].includes(page.state);
        if(page.state==='timeout'||page.state==='offline')failureMessage=tr('Нет ответа от {computer}').replace('{computer}',()=>computer);
        throw Error('chat unavailable');
      }
      if(queued&&!older&&chat.sendStatus==='queued')chat.sendStatus='';
      renderSharedComposer(chat);
      if(chat.followEnd)positionSharedEnd(chat);
      if(!older&&!refresh)setChatOpening();
      if(!older)chat.retryDelay=0;
      chat.due=finishedStates.includes(chat.task.state)?Infinity:
        page.watch&&!older?0:Date.now()+(activeStates.includes(chat.task.state)?3000:10000);
      if(!chat.due)setTimeout(()=>loadSharedChat(chat),0);
    }catch(_){
      if(!sharedChatCurrent(chat)||chat.queuedHistory)return;
      if(older||refresh){
        sharedHistoryUnavailable(chat,refresh);
      }else{
        // Show a saved copy only when the first read from the source fails.
        if(retryable&&!chat.loaded&&!chat.parts.length&&!chat.triedCache){
          chat.triedCache=true;
          try{
            const saved=await api('/api/shared-task-chat-cache?'+params,800);
            if(sharedChatCurrent(chat)&&saved.state==='ready')applySharedChatPage(chat,saved,false);
          }catch(_){}
          if(!sharedChatCurrent(chat)||chat.queuedHistory)return;
        }
        sharedChatStatus(target,tr('Повторить'),()=>loadSharedChat(chat));
        target.prepend(chatStatus(failureMessage));
        if(chat.followEnd)positionSharedEnd(chat);
        setChatOpening();
        const delay=Math.min(30000,2*(chat.retryDelay||500));
        chat.retryDelay=retryable?delay:0;
        chat.due=retryable?Date.now()+delay:Infinity;
      }
    }finally{
      stopLoading?.();
      clearTimeout(timeout);
      chat.pending=null;
      chat.loadingOlder=false;
      const next=chat.queuedHistory;
      chat.queuedHistory=null;
      if(next)loadSharedChat(chat,next.older,next.refresh);
    }
  }
  function pollSharedChat(){
    const chat=sharedChat;
    if(chat&&!chat.pending&&Date.now()>=chat.due)loadSharedChat(chat);
  }
  function resumeSharedChatRead(){
    if(sharedChat)sharedChat.due=0;
    pollSharedChat();
  }
  // Agent text: fenced ``` blocks become code blocks and `inline` spans become
  // code; everything else stays plain text. Built from DOM nodes, never HTML.
  function inlineCode(p,text){
    const parts=text.split(/(`[^`\n]+`)/);
    for(const part of parts){
      if(part.length>2&&part.startsWith('`')&&part.endsWith('`'))p.append(el('code',part.slice(1,-1),'am-code'));
      else if(part)p.append(document.createTextNode(part));
    }
    return p;
  }
  function taskFileSource(t){
    if(!t)return undefined;
    return {
      scope:t.id,
      remote:t.remote&&!t.remote.from?(t.remote.name||t.remote.id||tr('Другой компьютер')):'',
      request:async(ref,action)=>{
        const response=await fetch('/api/task-file',{
          method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:JSON.stringify({task:t.id,path:ref.path,action}),cache:'no-store',signal:AbortSignal.timeout(4500),
        });
        if(response.status===502)throw outdatedMessage();
        if(!response.ok){
          const error=Error(tr('Файл недоступен в локальной папке этой задачи.'));
          error.fileMissing=response.status===404;
          throw error;
        }
        return response.json();
      },
    };
  }
  function richText(text,cls,fileSource,previewHTML=true){
    const box=el('div',undefined,'am-rich'+(cls?' '+cls:''));
    const pieces=String(text||'').split(/^```([^\n]*)\n?/m);
    pieces.forEach((piece,i)=>{
      if(i%2===1)return;
      if(i%4===2){
        const code=piece.replace(/\n$/,'');
        const completeHTML=i+1<pieces.length&&!pieces[i+1].trim()&&pieces[i-1].trim().toLowerCase()==='html';
        box.append(previewHTML&&completeHTML&&window.taskFiles?window.taskFiles.htmlSnippet(code):el('pre',code,'am-code-block'));
        return;
      }
      for(const para of piece.split(/\n{2,}/)){
        if(!para.trim())continue;
        const paragraph=el('p'),body=para.replace(/^\n+|\n+$/g,'');
        box.append(fileSource&&window.taskFiles?window.taskFiles.paragraph(paragraph,body,fileSource,true):inlineCode(paragraph,body));
      }
    });
    return box;
  }
  // The command itself, without the shell that runs it.
  function commandText(line){
    const m=line.match(/^"?[^"]*(?:powershell|pwsh)(?:\.exe)?"?\s+-Command\s+([\s\S]*)$/i)||line.match(/^"?\S*\/(?:ba|z)?sh"?\s+-l?c\s+([\s\S]*)$/);
    if(!m)return line;
    const c=m[1].trim(),q=c[0];
    return (q==="'"||q==='"')&&c.endsWith(q)&&c.length>1?c.slice(1,-1):c;
  }
  // Each view box centers the painted mark within the activity icon slot.
  const actionKinds={
    search:{
      viewBox:'1.567 1.486 20.615 20.154',
      outline:'M4.4 10.2a5.9 5.9 0 1 0 11.8 0a5.9 5.9 0 1 0 -11.8 0Z M14.8 14.5l4.6 4.4',
    },
    webSearch:{
      viewBox:'1.567 1.486 20.615 20.154',
      outline:'M4.4 10.2a5.9 5.9 0 1 0 11.8 0a5.9 5.9 0 1 0 -11.8 0Z M14.8 14.5l4.6 4.4 M10.3 6.2c-1.9 2-1.9 6 0 8m-3.5-4h7',
    },
    webPage:{
      viewBox:'1.135 1.649 21.231 21.077',
      outline:'M10.4 5.4H6.3A2.3 2.3 0 0 0 4 7.7v9.9a2.3 2.3 0 0 0 2.3 2.3h10a2.3 2.3 0 0 0 2.3-2.3v-4.2 M13.8 4.5h5.7v5.7m-8 2.3 7.8-7.8',
    },
    read:{
      viewBox:'0.462 1.538 23.077 20.923',
      outline:'M12 6c-1.5-1.4-4.3-2-7.3-1.3-.7.2-1.2.8-1.2 1.5v10.4c0 .9.8 1.6 1.7 1.4 2.9-.5 5.1.2 6.8 1.6 1.7-1.4 3.9-2.1 6.8-1.6.9.2 1.7-.5 1.7-1.4V6.2c0-.7-.5-1.3-1.2-1.5-3-.7-5.8-.1-7.3 1.3Zm0 0v13 M6.7 8.5h2.2',
    },
    folder:{
      viewBox:'0 0 24 24',
      outline:closedProjectFolder.join(' '),
    },
    edit:{
      viewBox:'1.01 1.745 21.231 21.385',
      outline:'M5 15.4l9.8-10a2.5 2.5 0 0 1 3.6 0l.2.2a2.5 2.5 0 0 1 0 3.6l-9.8 10-4.9 1z M13.7 6.5l3.8 3.8',
      solid:'M4 20l1-4.5 3.8 3.7z',
    },
    test:{
      viewBox:'2.615 0.769 18.769 22.462',
      outline:'M9 3.8h6m-4.6 0v6.1l-4.8 7.4c-.8 1.3.1 2.9 1.7 2.9h9.4c1.6 0 2.5-1.6 1.7-2.9l-4.8-7.4V3.8',
      solid:'M8.2 15.4h7.6l2.2 3.5H6z M10.9 12.6a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0Z',
    },
    subtask:{
      viewBox:'0.659 0.817 22.308 20.615',
      outline:'M6.5 5.5h10.7A2.8 2.8 0 0 1 20 8.3v4.5a2.8 2.8 0 0 1-2.8 2.8H9.4l-3.8 3v-3.2a2.8 2.8 0 0 1-1.9-2.6V8.3a2.8 2.8 0 0 1 2.8-2.8ZM14 5.3V3.6',
      solid:'M8.55 9h0.6a0.75 0.75 0 0 1 0.75 0.75v1.3a0.75 0.75 0 0 1 -0.75 0.75h-0.6a0.75 0.75 0 0 1 -0.75 -0.75v-1.3a0.75 0.75 0 0 1 0.75 -0.75Z M14.45 9h0.6a0.75 0.75 0 0 1 0.75 0.75v1.3a0.75 0.75 0 0 1 -0.75 0.75h-0.6a0.75 0.75 0 0 1 -0.75 -0.75v-1.3a0.75 0.75 0 0 1 0.75 -0.75Z',
    },
    plan:{
      viewBox:'2.308 0.615 19.385 22.769',
      outline:'M7.5 3.6h9a2.5 2.5 0 0 1 2.5 2.5v11.8a2.5 2.5 0 0 1 -2.5 2.5h-9a2.5 2.5 0 0 1 -2.5 -2.5v-11.8a2.5 2.5 0 0 1 2.5 -2.5Z M8 9.2l1 1 2-2.2m2.2 1.1h2.8m-7.2 6.2h.1m4.3 0h2.8',
    },
    integration:{
      viewBox:'0.461 0.462 23.077 23.077',
      outline:'M15.2 6h-3.5v12H15.2m-3.5-6h-3.1 M19.35 3.5h-2.7a1.15 1.15 0 0 0 -1.15 1.15v2.7a1.15 1.15 0 0 0 1.15 1.15h2.7a1.15 1.15 0 0 0 1.15 -1.15v-2.7a1.15 1.15 0 0 0 -1.15 -1.15Z M19.35 15.5h-2.7a1.15 1.15 0 0 0 -1.15 1.15v2.7a1.15 1.15 0 0 0 1.15 1.15h2.7a1.15 1.15 0 0 0 1.15 -1.15v-2.7a1.15 1.15 0 0 0 -1.15 -1.15Z M7.35 9.5h-2.7a1.15 1.15 0 0 0 -1.15 1.15v2.7a1.15 1.15 0 0 0 1.15 1.15h2.7a1.15 1.15 0 0 0 1.15 -1.15v-2.7a1.15 1.15 0 0 0 -1.15 -1.15Z',
    },
    group:{
      viewBox:'-0.014 0.769 24.154 22.462',
      outline:'M7 4.3h14M7 12h14M7 19.7h14',
      solid:'M2.25 4.3a1.35 1.35 0 1 0 2.7 0a1.35 1.35 0 1 0 -2.7 0Z M2.25 12a1.35 1.35 0 1 0 2.7 0a1.35 1.35 0 1 0 -2.7 0Z M2.25 19.7a1.35 1.35 0 1 0 2.7 0a1.35 1.35 0 1 0 -2.7 0Z',
    },
    command:{
      viewBox:'0.462 2.308 23.077 19.385',
      outline:'M6.6 5h10.8a3.1 3.1 0 0 1 3.1 3.1v7.8a3.1 3.1 0 0 1 -3.1 3.1h-10.8a3.1 3.1 0 0 1 -3.1 -3.1v-7.8a3.1 3.1 0 0 1 3.1 -3.1Z M3.8 9h16.4 M7.8 12.5l2 1.9-2 1.9m5.4 0h3.1',
    },
    context:{
      viewBox:'0.462 1.538 23.077 20.923',
      outline:'M7 5H4v14h3m10-14h3v14h-3M8 12h8m-6-2 2 2-2 2m4-4-2 2 2 2',
    },
  };
  function actionIcon(kind){
    const {viewBox,outline,solid}=actionKinds[kind];
    const icon=svgIcon(solid?[outline,solid]:[outline]);
    icon.setAttribute('viewBox',viewBox);
    icon.setAttribute('preserveAspectRatio','none');
    if(solid){
      icon.lastElementChild.setAttribute('fill','currentColor');
      icon.lastElementChild.setAttribute('stroke','none');
    }
    icon.classList.add('am-action-icon','am-activity-glyph');
    return icon;
  }
  function actionFile(path){
    return (path||'').replace(/#cs:\d+$/,'').split(/[\\/]/).filter(Boolean).pop()||'';
  }
  function actionTitle(prefix,target){
    return prefix+(target?' '+target:'');
  }
  // Recognize a few common forms. Anything ambiguous keeps a neutral label.
  // The text is display data only and is never evaluated.
  function commandAction(raw,activity){
    const [,operation,target]=/^(read|search|list):(.*)$/.exec(activity||'')||[];
    if(operation==='read')return ['read',actionTitle(tr('Прочитать файл'),actionFile(target))];
    if(operation==='search')return ['search',actionTitle(tr('Поиск по запросу'),target)];
    if(operation==='list')return ['folder',actionTitle(tr('Посмотреть файлы в папке'),target)];
    const first=commandText(raw.trim()).split(/\r?\n/,1)[0].trim();
    const words=(first.match(/'(?:[^']*)'|"(?:\\.|[^"\\])*"|&&|\|\||[|;&]|[^\s"'|;&]+/g)||[])
      .map(word=>/^(?:'[^']*'|"(?:\\.|[^"\\])*")$/.test(word)?word.slice(1,-1):word);
    const executable=actionFile(words[0]).replace(/\.exe$/i,'');
    if(/^(?:pwsh|powershell)$/i.test(executable)||/^\$[\w:]+\s*=/.test(first)){
      return ['command',tr('Скрипт PowerShell')];
    }
    if(/^(?:python(?:3(?:\.\d+)?)?|node|ruby)$/i.test(executable)){
      const lang=/^python/i.test(executable)?'Python':executable==='node'?'Node.js':'Ruby';
      return ['command',tr('Запустить скрипт {language}').replace('{language}',lang)];
    }
    if((executable==='go'&&words[1]==='test')||(executable==='pytest')){
      return ['test',tr('Запустить тесты')];
    }
    if(words.some(word=>['&&','||',';', '&'].includes(word))){
      return ['command',actionTitle(tr('Выполнить команду'),executable)];
    }
    const pipe=words.indexOf('|'), reader=executable==='cm'&&words[1]==='cat';
    if(executable==='rg'&&words[1]==='--files'){
      const filter=pipe===2&&words[3]==='rg'&&words.length===5?words[4].replace(/\\\./g,'.').replace(/\$$/,''):'';
      return ['search',/^[\w.-]+$/.test(filter)?actionTitle(tr('Найти файл'),filter):tr('Найти файлы')];
    }
    if((executable==='rg'&&pipe<0)||(reader&&words[pipe+1]==='rg'&&pipe===3)){
      const args=words.slice(reader?pipe+2:1);
      while(args[0]?.startsWith('-')){
        const option=args.shift();
        if(option==='--')break;
        if(/^-(?:C|A|B|m|g)$/.test(option))args.shift();
      }
      const candidate=reader?words[2]:args[1];
      const file=candidate?.startsWith('-')?'':actionFile(candidate);
      const terms=args[0]?.split('|');
      const shown=terms?.every(term=>/^[\p{L}\p{N}_ -]{1,32}$/u.test(term))&&terms.length<=3
        ? new Intl.ListFormat(amLocale).format(terms):'';
      if(shown)return ['search',actionTitle(tr('Найти упоминания'),shown)+(file?tr(' в файле ')+file:'')];
      return ['search',file?actionTitle(tr('Найти совпадения в'),file):tr('Поиск по содержимому')];
    }
    if(pipe<0&&(reader||executable==='cat')){
      const target=words.find((word,i)=>i>=(reader?2:1)&&!word.startsWith('-'))||'';
      const revision=target.match(/#cs:(\d+)$/)?.[1];
      const label=actionTitle(tr('Прочитать файл'),actionFile(target));
      return ['read',revision?label+tr(' из версии ')+revision:label];
    }
    if(executable==='ls'&&pipe<0){
      const path=words.find((word,i)=>i>0&&!word.startsWith('-'));
      const folder=path?.split(/[\\/]/).filter(Boolean).slice(-2).join('/');
      return ['folder',folder?actionTitle(tr('Посмотреть файлы в папке'),folder):tr('Посмотреть файлы в папке')];
    }
    return ['command',actionTitle(tr('Выполнить команду'),executable)];
  }
  function commandCaption(command,activity,active){
    const recognized=/^(read|search|list):(.*)$/.exec(activity||'');
    if(recognized){
      const labels=active?{read:tr('Читает файл'),search:tr('Ищет'),list:tr('Смотрит папку')}:
        {read:tr('Прочитал файл'),search:tr('Выполнил поиск'),list:tr('Просмотрел папку')};
      const name=recognized[1]==='read'?actionFile(recognized[2]):recognized[2];
      return actionTitle(labels[recognized[1]],name);
    }
    const line=command.split(/\r?\n/,1)[0];
    const short=line===command?line:line+'…';
    return (active?tr('Выполняется {command}'):tr('Выполнено {command}')).replace('{command}',()=>short);
  }
  function isCommandTool(name){return ['bash',"команда",'shell'].includes(name);}
  const coordinatorToolCaptions={
    list_agents:()=>tr('Список агентов'), agent_version:()=>tr('Версия агента'),
    start_task:()=>tr('Запустить задачу'), review_task:()=>tr('Проверить задачу'),
    wait:()=>tr('Ожидание события'), tasks:()=>tr('Список задач'), answer:()=>tr('Ответить исполнителю'),
    continue_task:()=>tr('Продолжить задачу'), archive_task:()=>tr('Архивировать задачу'),
    note_task:()=>tr('Сообщение исполнителю'), task_images:()=>tr('Изображения задачи'),
    task_output:()=>tr('Результат задачи'), task_messages:()=>tr('Сообщения задачи'),
    cancel:()=>tr('Отменить задачу'), report_feedback:()=>tr('Отправить отзыв'),
    export_feedback:()=>tr('Экспорт отзывов'), clear_feedback:()=>tr('Очистить отзывы'),
    update_messenger:()=>tr('Обновить Kotel'), cancel_messenger_update:()=>tr('Отменить обновление Kotel'),
  };
  function toolAction(it,activity){
    const name=(it.title||'').toLowerCase();
    const raw=it.text||'';
    const target=raw.split('\n',1)[0];
    let kind,label,coordinatorTool,source;
    // Names in old feed records include fixed Russian titles.
    if(isCommandTool(name)){
      [kind,label]=commandAction(raw,activity);
    }else if(name==='read'||name==='readfile'){
      kind='read';label=actionTitle(tr('Прочитать файл'),actionFile(target));
    }else if(['edit','multiedit','write',"изменение файлов","applied_file_change"].includes(name)){
      kind='edit';label=actionTitle(tr('Изменить файл'),actionFile(target));
      if(raw.includes('\n'))label=tr('Изменить файлы');
    }else if(['grep','glob'].includes(name)){
      kind='search';label=actionTitle(name==='glob'?tr('Найти файлы'):tr('Поиск по запросу'),target);
    }else if(['websearch','web_search',"поиск в интернете"].includes(name)){
      kind='webSearch';label=actionTitle(tr('Поиск по запросу'),target);
    }else if(['webfetch','web_fetch'].includes(name)){
      kind='webPage';label=actionTitle(tr('Открыть страницу'),target);
    }else if(['task','agent'].includes(name)){
      kind='subtask';label=actionTitle(tr('Запустить подзадачу'),target);
    }else if(name==='todowrite'){
      kind='plan';label=tr('Обновить план');
    }else if(name==='context_compaction'){
      kind='context';label=tr('Контекст сжат');
    }else{
      const call=/^mcp__([\w-]+)__([\w.-]+)$/i.exec(it.title||'')||/^([\w-]+)\.([\w.-]+)$/i.exec(it.title||'');
      kind=call||name.startsWith('mcp__')?'integration':'command';
      if(call){
        const [,server,tool]=call;
        if(['kotel','messenger','kotel_task','messenger_task'].includes(server.toLowerCase()))coordinatorTool=tool.toLowerCase();
        const caption=Object.hasOwn(coordinatorToolCaptions,coordinatorTool)&&coordinatorToolCaptions[coordinatorTool]();
        label=caption||tool.replace(/[_-]+/g,' ').replace(/^./,first=>first.toLocaleUpperCase(amLocale));
        source=it.title;
      }else label=it.title||tr('Вызвать инструмент');
    }
    const caption=name==='applied_file_change'||coordinatorTool?label:(it.description?.trim()||label);
    return {kind,label:caption,coordinatorTool,source};
  }
  // This is a display-only tokenizer. Keep the original command intact
  // for selection and copying, including quotes, spaces and line breaks.
  function highlightCommand(pre,text){
    pre.textContent='';
    const tokens=/"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\$\{[^}\r\n]*\}|\$[\w?#!@*]+|[;|&()<>\n]+|[\t\r ]+|\\[^\n]|[^"'\$;|&()<>\s\\]+|[\s\S]/g;
    let commandStart=true;
    for(const [value] of text.matchAll(tokens)){
      let style;
      if(/^[;|&()\n]/.test(value))commandStart=true;
      else if(!/^\s|^[<>]/.test(value)){
        if(/^\$./.test(value))style='variable';
        else if(/^['"]/.test(value))style=commandStart?'name':'literal';
        else if(/^\d+(?:\.\d+)?$/.test(value))style='number';
        else if(commandStart)style='name';
        else if(/^-[\w-]/.test(value))style='literal';
        if(!/^[A-Za-z_]\w*=/.test(value))commandStart=false;
      }
      pre.append(style?el('span',value,'am-syntax-'+style):value);
    }
  }
  function toolLine(it,action){
    const isShell=isCommandTool((it.title||'').toLowerCase());
    const icon=actionIcon(action.kind);
    const row=el(it.text?'details':'div',undefined,'am-tool');
    const label=el(it.text?'summary':'div',undefined,'am-action-label');
    label.dataset.tooltip=action.source||'';
    label.append(icon,el('span',action.label,'am-tool-name am-activity-caption'));
    row.append(label);
    if(it.text){
      const body=el('pre',it.text);
      row.append(body);
      if(isShell)row.addEventListener('toggle',function showSyntax(){
        if(!row.open)return;
        highlightCommand(body,it.text);
        if(row.dataset.revealCommand){
          delete row.dataset.revealCommand;
          revealCommand(body);
        }
        row.removeEventListener('toggle',showSyntax);
      });
    }
    return row;
  }
  function revealCommand(element){
    if(!matchMedia('(prefers-reduced-motion:reduce)').matches){
      element.animate?.([{opacity:.45,clipPath:'inset(0 30% 0 0)'},{opacity:1,clipPath:'inset(0)'}],
        {duration:240,easing:'ease-out'});
    }
  }
  function actionCount(count,forms){
    const form=new Intl.PluralRules(amLocale).select(count);
    return count+' '+forms[form==='one'?0:form==='few'?1:2];
  }
  function commandElapsed(start,end=Date.now()){
    const seconds=Math.max(0,Math.floor((end-start)/1000));
    const minutes=Math.floor(seconds/60);
    return (minutes?minutes+tr(' мин')+' ':'')+(seconds%60)+tr(' с');
  }
  const messageAgeFormat=new Intl.RelativeTimeFormat(amLocale);
  function messageAge(sent,now){
    if(!Number.isFinite(sent))return '';
    const minutes=Math.max(0,Math.floor((now-sent)/60000));
    if(!minutes)return tr('Только что');
    if(minutes<60)return messageAgeFormat.format(-minutes,'minute');
    if(minutes<1440)return messageAgeFormat.format(-Math.floor(minutes/60),'hour');
    if(minutes<10080)return messageAgeFormat.format(-Math.floor(minutes/1440),'day');
    return stamp(sent);
  }
  let lastMessageAgeMinute=-1;
  function updateTimers(){
    // T-275: a hidden window draws nothing; it catches up when shown.
    if(document.hidden)return;
    const now=Date.now();
    for(const label of root.querySelectorAll('[data-elapsed-from]')){
      const text=label.dataset.elapsedPrefix+minutes(label.dataset.elapsedFrom,null,now);
      if(text!==label.textContent)label.textContent=text;
    }
    const thread=$('thread');
    for(const notice of root.querySelectorAll('[data-show-after][hidden]')){
      if(now>=Number(notice.dataset.showAfter))notice.hidden=false;
    }
    for(const status of thread.querySelectorAll('[data-hide-after]:not([hidden])')){
      if(now>=Number(status.dataset.hideAfter))status.hidden=true;
    }
    for(const timer of root.querySelectorAll('[data-command-start]')){
      timer.textContent=' '+commandElapsed(Number(timer.dataset.commandStart));
    }
    const minute=Math.floor(now/60000);
    if(minute!==lastMessageAgeMinute){
      lastMessageAgeMinute=minute;
      for(const label of thread.querySelectorAll('.am-message-actions .am-message-time')){
        const age=messageAge(Date.parse(label.dateTime),now);
        if(age!==label.textContent)label.textContent=age;
      }
    }
  }
  // Stop, like in a chat: a square button in the input field, or Esc.
  const stopSubmissions=new Map();
  function taskUnreachable(t){
    return !!t.remote&&!t.remote.from&&(t.state==='blocked'||t.state==='interrupted'||(activeStates.includes(t.state)&&(!!t.remote.lost||!!t.remote.silent)));
  }
  function canStopTask(t){return activeStates.includes(t.state)&&!taskUnreachable(t);}
  function stopProgress(t){return activeStates.includes(t.state)?t.remote?.cancel_state||stopSubmissions.get(t.id):'';}
  function stopMessage(progress){
    return {
      sending:tr('Отправляем запрос на остановку…'),
      queued:tr('Запрос на остановку в очереди, ждём завершения задачи…'),
      sent:tr('Запрос на остановку отправлен, ждём завершения задачи'),
    }[progress]||'';
  }
  function renderStopControls(t){
    const status=$('task-stop-status');
    const canStop=canStopTask(t),progress=canStop?stopProgress(t):'';
    const text=stopMessage(progress);
    if(status.textContent!==text)status.textContent=text;
    answerControls();
  }
  function closeHere(row=selectedTaskRow(),name=project){
    if(!row)return;
    const t=taskRows(taskListView(name)).find(task=>task.id===row.id);
    if(!t||(!taskUnreachable(t)&&!['interrupted','blocked'].includes(t.state)))return;
    if(!t.remote||t.remote.from){
      if(t.state!=='blocked'&&t.state!=='interrupted')return;
      askConfirm(tr('Закрыть задачу?'),tr('Kotel проверит, что процесса исполнителя на этом компьютере нет, и закроет задачу. Если процесс ещё есть, задача останется как была.')+(t.remote?.from?' '+tr('Компьютер «')+t.remote.name+tr('» узнает, что задача закрыта.'):''),tr('Закрыть'),async()=>{
        await postAPI('/api/task-cancel',{task:t.id});feedSignature='';await refresh();loadProjectActivity();
      });
      return;
    }
    askConfirm(tr('Закрыть задачу?'),(!t.remote.silent&&!t.remote.lost?tr('Выполнение задачи было прервано на компьютере «')+t.remote.name+'».':t.remote.silent&&!t.remote.lost?tr('Компьютер «')+t.remote.name+tr('» не отвечает по этой задаче.'):tr('С компьютером «')+t.remote.name+tr('» нет связи.'))+' '+tr('Задача закроется в этом окне, а что с ней на том компьютере, неизвестно. Если связь вернётся, ему придёт отмена.'),tr('Закрыть'),async()=>{
      await postAPI('/api/task-cancel',{task:t.id});feedSignature='';await refresh();loadProjectActivity();
    });
  }
  function stopSelectedTask(){
    const task=selectedTaskRow();
    if(task&&!$('compose').hidden&&!$('compose').inert&&canStopTask(task)&&!stopProgress(task))void stopTask(task);
  }
  async function stopTask(row,name=project){
    if(!row)return;
    const t=taskRows(taskListView(name)).find(task=>task.id===row.id)||(name===project&&selectedTask===row.id?selectedTaskRow():null);
    if(!t||!canStopTask(t)||stopProgress(t))return;
    stopSubmissions.set(t.id,'sending');
    if(selectedTask===t.id)renderStopControls(t);
    if(taskSidebarPreview&&isCoordinatorChat(t))renderMachines();
    renderTaskList();
    try{
      await postAPI('/api/task-cancel',{task:t.id});
      stopSubmissions.set(t.id,t.remote&&!t.remote.from?'queued':'sent');
      if(selectedTask===t.id)showError(null);
    }catch(error){
      if(selectedTask===t.id)showError(error);
      else addNotice('task-stop-'+t.id+'-'+Date.now(),'bad',tr('Не удалось подтвердить остановку')+' «'+t.title+'»',capital(error.message));
    }finally{
      if(stopSubmissions.get(t.id)==='sending')stopSubmissions.delete(t.id);
      if(selectedTask===t.id)renderStopControls(selectedTaskRow()||t);
      if(taskSidebarPreview&&isCoordinatorChat(t))renderMachines();
      renderTaskList();
      feedSignature='';
      await refresh();loadProjectActivity();
    }
  }
  // T-175: the worker's pictures. The page asks for them with its key and
  // shows them from memory; a click opens the viewer (T-268).
  const pictureURLs=new Map();
  async function loadPicture(id){
    if(pictureURLs.has(id))return pictureURLs.get(id);
    try{
      const response=await fetch('/api/task-image?id='+encodeURIComponent(id),{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
      if(!response.ok)return '';
      const url=URL.createObjectURL(await response.blob());pictureURLs.set(id,url);return url;
    }catch(_){return '';}
  }
  // T-268: a picture opens in a large viewer. The wheel, the buttons or a
  // click zoom in; a zoomed picture is dragged; arrows step through the
  // pictures of the same message; Escape or a click beside it closes it.
  const viewer={list:[],at:0,scale:1,x:0,y:0};
  let pictureCopyPending=false;
  function viewerApply(){
    const img=$('picture-image');
    if(viewer.scale<=1){viewer.scale=1;viewer.x=0;viewer.y=0;}
    img.style.transform=`translate(${viewer.x}px,${viewer.y}px) scale(${viewer.scale})`;
    $('picture-stage').classList.toggle('am-zoomed',viewer.scale>1);
    $('picture-zoom-reset').textContent=Math.round(viewer.scale*100)+'%';
    $('picture-zoom-out').disabled=viewer.scale<=1;
    $('picture-zoom-in').disabled=viewer.scale>=8;
  }
  // Zoom keeps the point under the cursor (or the centre) in place.
  function viewerZoom(scale,cx,cy){
    const next=Math.min(8,Math.max(1,scale));
    const box=$('picture-stage').getBoundingClientRect();
    const px=(cx??box.left+box.width/2)-(box.left+box.width/2),py=(cy??box.top+box.height/2)-(box.top+box.height/2);
    viewer.x=px-(px-viewer.x)*next/viewer.scale;viewer.y=py-(py-viewer.y)*next/viewer.scale;
    viewer.scale=next;viewerApply();
  }
  function viewerShow(at){
    const n=viewer.list.length;if(!n)return;
    viewer.at=(at+n)%n;viewer.scale=1;
    const p=viewer.list[viewer.at],img=$('picture-image');
    img.alt=p.name||'';img.removeAttribute('src');
    $('picture-copy').disabled=true;
    $('picture-copy-status').textContent='';
    $('picture-name').textContent=p.name||tr('Картинка');
    $('picture-count').textContent=n>1?tr('{n} из {total}').replace('{n}',viewer.at+1).replace('{total}',n):'';
    $('picture-prev').hidden=$('picture-next').hidden=n<2;
    if(viewer.fileURL)URL.revokeObjectURL(viewer.fileURL);
    viewer.fileURL=p.blob?URL.createObjectURL(p.blob):'';
    const known=viewer.fileURL||pictureURLs.get(p.id);
    if(known)img.src=known;else loadPicture(p.id).then(url=>{if(url&&viewer.list[viewer.at]===p)img.src=url;});
    viewerApply();
  }
  function openPicture(list,at){
    if(paneHost){paneHost.messengerOpenPicture?.(list,at);return;}
    viewer.list=list;viewerShow(at);
    const d=$('picture-dialog');if(!d.open)d.showModal();
  }
  if(!paneHost)window.messengerOpenPicture=openPicture;
  async function copyPicture(){
    const img=$('picture-image'),button=$('picture-copy'),status=$('picture-copy-status');
    if(pictureCopyPending||!img.complete||!img.naturalWidth)return;
    const source=img.src;
    pictureCopyPending=true;
    button.disabled=true;
    status.textContent='';
    let message=tr('Скопировано');
    try{
      const canvas=document.createElement('canvas');
      canvas.width=img.naturalWidth;
      canvas.height=img.naturalHeight;
      canvas.getContext('2d').drawImage(img,0,0);
      // WebKit requires write() to start within the click, before PNG encoding finishes.
      const clipboard=navigator.clipboard,Item=window.ClipboardItem;
      if(!clipboard?.write||!Item)throw new Error('Image clipboard unavailable');
      const png=new Promise((resolve,reject)=>canvas.toBlob(blob=>{
        if(blob)resolve(blob);
        else reject(new Error('PNG encoding failed'));
      },'image/png'));
      await clipboard.write([new Item({'image/png':png})]);
    }catch(_){
      message=tr('Не удалось скопировать');
    }finally{
      pictureCopyPending=false;
      button.disabled=!img.complete||!img.naturalWidth;
      if(img.src===source)status.textContent=message;
    }
  }
  function setupPictureViewer(){
    const d=$('picture-dialog'),stage=$('picture-stage'),img=$('picture-image');
    $('picture-close').addEventListener('click',()=>d.close());
    $('picture-copy').addEventListener('click',copyPicture);
    img.addEventListener('load',()=>{$('picture-copy').disabled=pictureCopyPending;});
    img.addEventListener('error',()=>{
      if(d.open&&img.hasAttribute('src'))$('picture-copy-status').textContent=tr('Не удалось открыть картинку.');
    });
    $('picture-prev').addEventListener('click',()=>viewerShow(viewer.at-1));
    $('picture-next').addEventListener('click',()=>viewerShow(viewer.at+1));
    $('picture-zoom-in').addEventListener('click',()=>viewerZoom(viewer.scale*1.5));
    $('picture-zoom-out').addEventListener('click',()=>viewerZoom(viewer.scale/1.5));
    $('picture-zoom-reset').addEventListener('click',()=>viewerZoom(1));
    d.addEventListener('close',()=>{
      viewer.list=[];img.removeAttribute('src');
      if(viewer.fileURL)URL.revokeObjectURL(viewer.fileURL);
      viewer.fileURL='';
    });
    d.addEventListener('keydown',e=>{
      if(e.key==='ArrowLeft'){e.preventDefault();viewerShow(viewer.at-1);}
      else if(e.key==='ArrowRight'){e.preventDefault();viewerShow(viewer.at+1);}
      else if(e.key==='+'||e.key==='='){e.preventDefault();viewerZoom(viewer.scale*1.5);}
      else if(e.key==='-'){e.preventDefault();viewerZoom(viewer.scale/1.5);}
      else if(e.key==='0'){e.preventDefault();viewerZoom(1);}
    });
    // A click on the dimmed area outside the window closes it.
    d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}});
    let wheelFrame=0,wheelZoom=0,wheelX=0,wheelY=0;
    stage.addEventListener('wheel',event=>{
      event.preventDefault();
      const unit=event.deltaMode===1?16:event.deltaMode===2?stage.clientHeight:1;
      wheelZoom-=event.deltaY*unit*(event.ctrlKey?0.01:0.002);
      wheelX=event.clientX;wheelY=event.clientY;
      if(wheelFrame)return;
      wheelFrame=requestAnimationFrame(()=>{
        if(d.open)viewerZoom(viewer.scale*Math.exp(wheelZoom),wheelX,wheelY);
        wheelFrame=wheelZoom=0;
      });
    },{passive:false});
    d.addEventListener('close',()=>{
      cancelAnimationFrame(wheelFrame);
      wheelFrame=wheelZoom=0;
    });
    let drag=null;
    stage.addEventListener('pointerdown',e=>{
      if(e.button!==0||e.target.closest('button'))return;
      drag={id:e.pointerId,sx:e.clientX,sy:e.clientY,x:viewer.x,y:viewer.y,moved:false,onImage:e.target===img};
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove',e=>{
      if(!drag||drag.id!==e.pointerId)return;
      const dx=e.clientX-drag.sx,dy=e.clientY-drag.sy;
      if(!drag.moved&&Math.hypot(dx,dy)<4)return;
      drag.moved=true;
      if(viewer.scale>1){stage.classList.add('am-dragging');viewer.x=drag.x+dx;viewer.y=drag.y+dy;viewerApply();}
    });
    const end=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      const was=drag;drag=null;stage.classList.remove('am-dragging');
      if(e.type!=='pointerup'||was.moved)return;
      // A plain click: on the picture it zooms in or back; beside it, closes.
      if(was.onImage)viewerZoom(viewer.scale>1?1:2.5,e.clientX,e.clientY);
      else if(viewer.scale<=1)d.close();
    };
    stage.addEventListener('pointerup',end);
    stage.addEventListener('pointercancel',end);
  }
  function pictures(list){
    const box=el('div',undefined,'am-pictures');
    for(const p of list){
      const img=document.createElement('img');img.className='am-picture';img.alt=p.name;img.title=p.name;
      img.addEventListener('click',()=>openPicture(list,list.indexOf(p)));
      const known=pictureURLs.get(p.id);
      if(known)img.src=known;else loadPicture(p.id).then(url=>{if(url)img.src=url;});
      box.append(img);
    }
    return box;
  }
  function sentAttachments(files){
    const box=el('div',undefined,'am-sent-attachments');
    box.setAttribute('role','group');
    box.setAttribute('aria-label',tr('Вложения'));
    const images=files.filter(file=>file.image_id).map(file=>({id:file.image_id,name:file.path}));
    for(const file of files){
      const label=el('span',file.path,'am-attachment-name');
      if(file.image_id){
        const button=el('button',undefined,'am-attachment am-attachment-with-preview am-sent-image');
        button.type='button';button.title=file.path;button.setAttribute('aria-label',file.path);
        const img=el('img',undefined,'am-attachment-preview');
        img.alt='';img.hidden=true;
        button.append(img,label);
        img.addEventListener('load',()=>{img.hidden=false;label.hidden=true;},{once:true});
        button.addEventListener('click',()=>openPicture(images,images.findIndex(image=>image.id===file.image_id)));
        const known=pictureURLs.get(file.image_id);
        if(known)img.src=known;
        else loadPicture(file.image_id).then(url=>{if(url)img.src=url;});
        box.append(button);
      }else{
        const card=el('div',undefined,'am-attachment');
        card.title=file.path;
        const suffix=file.path.match(/\.([a-z0-9]{1,8})$/i)?.[1];
        const info=el('div',undefined,'am-attachment-info');
        info.append(label,el('span',file.dir?tr('Папка'):suffix?.toUpperCase()||tr('Файл'),'am-attachment-kind'));
        if(file.preview){
          card.classList.add('am-attachment-with-text');
          card.append(el('pre',file.preview,'am-attachment-text'));
        }
        card.append(info);
        box.append(card);
      }
    }
    return box;
  }
  function sentMessageText(item){
    const text=item.text||'',files=item.attachments;
    if(!files?.length)return text;
    const separator=text.lastIndexOf('\n\n');
    const [heading,...paths]=text.slice(separator<0?0:separator+2).split('\n');
    const names=new Set(files.map(file=>file.path.split('/')[0]));
    if(/^(?:Вложения|Attachments)$/.test(heading)&&paths.length===names.size&&
        paths.every(path=>names.delete(path)))return separator<0?'':text.slice(0,separator);
    return text;
  }
  function appendOutgoingBody(body,item,reportFiles){
    if(item.attachments?.length)body.append(sentAttachments(item.attachments));
    const message=sentMessageText(item);
    if(message||!item.attachments?.length){
      const content=el('div',undefined,'am-message-content');
      content.append(richText(message,undefined,reportFiles));
      body.append(content);
    }
  }
  // T-172: a run of this computer whose worker went quiet, or wrote its
  // final message while its process kept running. Only described: the run
  // ends on an observed exit, never on this (D-021, Q-030).
  function quietLine(t){
    const q=t.quiet;if(!q||t.state!=='running')return null;
    if(q.final_at){
      const p=chatStatus();
      const at=Date.parse(q.final_at);
      if(!Number.isFinite(at))return null;
      p.dataset.showAfter=at+60000;
      p.hidden=Date.now()<Number(p.dataset.showAfter);
      p.append(el('span',tr('Ответ получен, исполнитель ещё завершает работу'),'am-status-wait'));
      const left=(q.processes||[]).map(x=>(x.name||'?')+' ('+x.pid+')'+(x.worker?tr(' — сам исполнитель'):''));
      p.append(el('span','. '+(left.length?tr('Ещё работают: ')+left.join(', ')+'. ':'')+tr('Закройте лишнее на этом компьютере или остановите задачу.'),'am-muted'));
      return p;
    }
    const at=Date.parse(q.output_at||'');if(!at)return null;
    const minutes=Math.floor((Date.now()-at)/60000);if(minutes<10)return null;
    return chatStatus(tr('Исполнитель ничего не пишет уже ')+minutes+tr(' мин'));
  }
  function taskFeedHeader(t,displayModel,quiet){
    const title=el('div',undefined,'am-task-head');title.append(el('h3',t.title));
    const where=t.remote&&!t.remote.from?tr(' на компьютере «')+t.remote.name+'»':tr(' на ')+(view.computer_name||tr('этом компьютере'))+(t.remote?.from?tr(', по заданию компьютера «')+t.remote.name+'»':'');
    title.append(el('p',(names[t.agent]||t.agent)+(displayModel?' ('+displayModel+')':'')+where+tr(', папка ')+(t.folder||tr('ещё не известна'))+(t.remote&&!t.remote.from?'':t.full_access?tr(', любые команды разрешены'):tr(', без «Любых команд»')),'am-small am-muted'));
    const [statusText,statusCls,statusTip,from]=taskStatus(t);
    const when=waitingForStartTime(t)?'':t.finished_at?', '+clock(taskStart(t))+'–'+clock(t.finished_at):tr(', начата в ')+clock(taskStart(t));
    const line=el('p',undefined,'am-small');line.append(statusLabel(statusText,statusCls,from),el('span',when,'am-muted'));
    if(statusTip)line.append(el('span',', '+statusTip,'am-muted'));
    if(t.usage){const used=el('span',', '+usageShort(t.usage),'am-muted');used.title=usageLong(t.usage);line.append(used);}
    title.append(line);
    if(quiet)title.append(quiet);
    const headRow=el('div',undefined,'am-task-head-row');headRow.append(title);
    return headRow;
  }
  function addFileChange(files,path,description){
    const file=files.get(path)||{added:0,removed:0,counted:true};
    const counts=/^\+(\d+) −(\d+)$/.exec(description||'');
    if(counts){file.added+=Number(counts[1]);file.removed+=Number(counts[2]);}
    else file.counted=false;
    files.set(path,file);
  }
  const fileAvailability=new Map();
  const missingPathMeasure=document.createElement('canvas').getContext('2d');
  const pathGraphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
  let missingPathFrame=0;
  function layoutMissingFilePaths(){
    if(missingPathFrame)return;
    missingPathFrame=requestAnimationFrame(()=>{
      missingPathFrame=0;
      for(const node of root.querySelectorAll('.am-file-path-missing')){
        const width=node.getBoundingClientRect().width;
        if(!width)continue;
        const path=node.dataset.filePath,ellipsis=node.firstElementChild,label=node.lastElementChild;
        missingPathMeasure.font=getComputedStyle(node).font;
        const fits=missingPathMeasure.measureText(path).width<=width;
        ellipsis.hidden=fits;
        let caption=path;
        if(!fits){
          const available=width-missingPathMeasure.measureText('…').width;
          const offsets=Array.from(pathGraphemes.segment(path),part=>part.index);
          offsets.push(path.length);
          let left=0,right=offsets.length-1;
          while(left<right){
            const middle=Math.floor((left+right)/2);
            if(missingPathMeasure.measureText(path.slice(offsets[middle])).width<=available)right=middle;
            else left=middle+1;
          }
          caption=path.slice(offsets[left]);
        }
        if(label.textContent!==caption)label.textContent=caption;
      }
    });
  }
  root.addEventListener('toggle',event=>{
    if(event.target.tagName==='DETAILS'&&event.target.open)layoutMissingFilePaths();
  },true);
  document.fonts.ready.then(layoutMissingFilePaths);
  function markMissingFiles(source,links){
    const now=Date.now();
    const unchecked=new Set();
    const fileKey=path=>JSON.stringify([source.scope,path]);
    for(const link of links){
      const path=link.title;
      if(!path||path.length>4096)continue;
      const cached=fileAvailability.get(fileKey(path));
      if(cached?.until>now)continue;
      unchecked.add(path);
    }
    const paths=[...unchecked];
    for(let start=0;start<paths.length;start+=32){
      const batch=paths.slice(start,start+32);
      const result=postAPI('/api/task-file-status',{task:source.scope,paths:batch})
        .then(result=>new Set(result.missing),()=>new Set());
      for(const path of batch){
        fileAvailability.set(fileKey(path),{until:now+10000,missing:result.then(missing=>missing.has(path))});
      }
    }
    for(const link of links){
      const path=link.title;
      fileAvailability.get(fileKey(path))?.missing.then(missing=>{
        if(!missing||!link.isConnected)return;
        const target=link.closest('.am-html-preview')||link;
        const row=target.closest('.am-file-change-row');
        if(!row)return;
        const hint=tr('Файл отсутствует на этом компьютере');
        const text=el('span',undefined,'am-file-path am-file-path-missing am-muted');
        const ellipsis=el('span','…');
        ellipsis.hidden=true;
        ellipsis.setAttribute('aria-hidden','true');
        text.dataset.filePath=path;
        text.setAttribute('aria-description',hint);
        text.append(ellipsis,...link.childNodes);
        text.addEventListener('contextmenu',event=>window.taskFiles.pathMenu(event,text,path));
        row.dataset.tooltip=hint;
        target.replaceWith(text);
        layoutMissingFilePaths();
      });
    }
    while(fileAvailability.size>1024)fileAvailability.delete(fileAvailability.keys().next().value);
  }
  function fileChangeCard(files,key,fileSource,reported=false){
    const card=el('section',undefined,'am-card am-card-compact am-file-changes');
    const header=el('div',undefined,'am-card-head');
    header.append(el('span',(reported?tr('Файлы из отчёта'):tr('Изменённые файлы'))+' ('+files.size+')'));
    const counts=(added,removed)=>{
      const pair=el('span',undefined,'am-file-counts');
      pair.append(el('span','+'+added,'am-status-good'),el('span','−'+removed,'am-status-bad'));
      return pair;
    };
    const values=[...files.values()];
    if(values.every(file=>file.counted)){
      header.append(counts(values.reduce((n,file)=>n+file.added,0),values.reduce((n,file)=>n+file.removed,0)));
    }
    const rows=el('div',undefined,'am-file-change-list');
    card.append(header,rows);
    const more=el('details',undefined,'am-file-changes-more');
    more.dataset.key='changes-'+key;
    const disclosure=el('summary');
    disclosure.append(el('span',tr('Показать ещё')+' ('+(files.size-3)+')','am-file-more-label'),
      el('span',tr('Свернуть список'),'am-file-less-label'),svgIcon(['M3 6l6 6-6 6','M3 15l6-6 6 6']));
    more.append(disclosure);
    let index=0;
    const links=[];
    for(const [path,file] of files){
      const row=el('div',undefined,'am-file-change-row am-small');
      const label=file.raw||path;
      const fileLink=fileSource&&window.taskFiles?.link(label,label,fileSource);
      const link=fileLink?.nodeType===Node.ELEMENT_NODE?fileLink:el('span');
      const pathLabel=link.classList?.contains('am-html-preview')?link.firstElementChild:link;
      pathLabel.classList.add('am-file-path');
      const isolated=el('bdi',label);
      isolated.dir='ltr';
      pathLabel.replaceChildren(isolated);
      if(!pathLabel.title)pathLabel.title=label;
      if(pathLabel.tagName==='BUTTON')links.push(pathLabel);
      const name=el('div',undefined,'am-file-change-name');
      name.append(link);
      row.append(name);
      if(file.counted)row.append(counts(file.added,file.removed));
      (index++<3?rows:more).append(row);
    }
    if(files.size>3)rows.append(more);
    if(links.length)markMissingFiles(fileSource,links);
    return card;
  }
  const commandIdentity=it=>JSON.stringify([it.run||0,it.title]);
  const isTurnBoundary=it=>['task','answer','report','question','outcome'].includes(it.kind);
  function commandResults(raw){
    const pending=new Map(),results=new Map(),paired=new Set();
    let previous;
    const isCommandResult=it=>it?.kind==='tool'&&isCommandTool((it.title||'').toLowerCase());
    const sameCommand=(start,result)=>start.text===result.text&&start.run===result.run;
    for(const it of raw){
      if(isTurnBoundary(it))pending.clear();
      // Codex includes the command text at launch and emits the detailed tool
      // row immediately before the corresponding end, which carries the ID.
      if(it.kind==='command_start'&&it.text)pending.set(commandIdentity(it),it);
      if(it.kind==='command_end'){
        const key=commandIdentity(it),start=pending.get(key);
        if(start&&isCommandResult(previous)&&sameCommand(start,previous)){
          results.set(start,previous);
          paired.add(previous);
        }
        pending.delete(key);
      }
      // Owner notes can be merged by timestamp between the two provider events.
      if(it.kind!=='note')previous=it;
    }
    // A refresh can stop between the tool row and its end. The existing
    // launch row covers that command until the end identifies its exact slot.
    if(isCommandResult(previous)&&[...pending.values()].some(start=>sameCommand(start,previous)))paired.add(previous);
    return {results,paired};
  }
  // Older workers were asked to write the same answer in commentary and in
  // their report. Compare adjacent copies only. A multi-paragraph copy can
  // have a one-word edit in its body while retaining the entire opening.
  function repeatedReply(a,b){
    const prose=text=>text.trim().replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/\r\n/g,'\n');
    const left=prose(a),right=prose(b);
    if(left===right)return true;
    const opening=left.indexOf('\n\n');
    if(opening<0||right.indexOf('\n\n')!==opening||left.slice(0,opening)!==right.slice(0,opening))return false;
    const tokens=text=>text.slice(opening).match(/[\p{L}\p{N}_]+|[^\s]/gu)||[];
    const l=tokens(left),r=tokens(right);
    const [short,long]=l.length<r.length?[l,r]:[r,l];
    if(long.length!==short.length+1)return false;
    const mismatch=short.findIndex((word,i)=>word!==long[i]);
    const skip=mismatch<0?short.length:mismatch;
    return /^\p{L}+$/u.test(long[skip])&&short.slice(skip).every((word,i)=>word===long[skip+i+1]);
  }
  // A provider snapshot replaces the preview of the same text. Keep an
  // interrupted preview when no completed text arrived for it.
  function visibleFeedItems(raw){
    const items=[];
    const thinking=new Map();
    const {results,paired}=commandResults(raw);
    let preview=null,lastTextIndex=-1,textPosition=0;
    const appendText=item=>{
      lastTextIndex=items.length;
      const block={...item,textPosition:textPosition++};
      items.push(block);
      return block;
    };
    // A completed text can be a progress update. Only its own stream or an
    // explicit final message identifies a replacement candidate without an
    // exact match. Intervening tool activity keeps earlier progress in history.
    let terminalStream=false;
    for(const [sourceIndex,item] of raw.entries()){
      if((item.kind==='text'||item.kind==='text_delta')&&item.description==='after_report')continue;
      if(item.kind==='thinking_start'){
        if(!thinking.has(item.title)){
          thinking.set(item.title,{start:Date.parse(item.at),index:items.length,sourceIndex});
          items.push(null);
        }
        continue;
      }
      if(item.kind==='thinking_end'){
        const interval=thinking.get(item.title),end=Date.parse(item.at);
        if(interval&&(end-interval.start>=1000||item.text?.trim())){
          items[interval.index]={...item,kind:'thought',start:interval.start,end,sourceIndex:interval.sourceIndex};
        }
        thinking.delete(item.title);
        continue;
      }
      if(item.kind==='tool'&&item.title==='work_plan')continue;
      if(isTurnBoundary(item))thinking.clear();
      if(item.kind==='command_end'){items.push(item);continue;}
      if(paired.has(item))continue;
      if(item.kind==='text_delta'){
        if(!preview||preview.run!==item.run)preview=appendText({...item,kind:'text',text:'',streaming:true});
        preview.text+=item.text;
        preview.at=item.at;
        terminalStream=true;
        continue;
      }
      const text=(item.kind==='report'||item.kind==='outcome')&&item.text
        ? item.text.replace(/(?:^|\r?\n)\[Messenger\] Tokens of this task so far:[^\r\n]*/g,'')
        : item.text;
      if(item.kind==='text'&&preview&&preview.run===item.run){
        items[lastTextIndex]={...item,textPosition:preview.textPosition};
        preview=null;
        continue;
      }
      if(preview&&item.kind==='question'&&item.audience!=='owner')items[lastTextIndex]=null;
      preview=null;
      const previous=items[lastTextIndex];
      const clippedCopy=previous?.kind==='text'&&previous.title!=='commentary'&&previous.text.length>=1000&&previous.text.endsWith('…')&&
         text?.startsWith(previous.text.slice(0,-1));
      if(item.kind==='question'&&item.verified&&item.audience==='owner'&&item.run>0&&text){
        // Keep the recorded question for its status and attachments. Only
        // replace a matching public message within this turn.
        let question=item;
        for(let i=items.length-1;i>=0;i--){
          const candidate=items[i];
          if(!candidate)continue;
          if(isTurnBoundary(candidate))break;
          if(candidate.kind==='text'&&candidate.run===item.run&&candidate.text===text){
            items[i]=null;
            question={...item,textPosition:candidate.textPosition};
            break;
          }
        }
        items.push(question);
      }else if(item.kind==='report'&&previous&&previous.run===item.run&&text?.trim()&&
         (terminalStream||previous.title==='final_answer'||previous.text.trim()===text.trim()||clippedCopy)){
        // The report is authoritative while the worker is still exiting.
        // The public reply preceding the report tool can itself be commentary.
        // Retain a distinct progress message inside the work disclosure.
        const keepProgress=previous.title==='commentary'&&!text.trim().startsWith(previous.text.trim())&&!repeatedReply(previous.text,text);
        if(!keepProgress){
          // Some older feeds contain both the pre-report message and a native
          // final answer. Only inspect the adjacent text in this run.
          let i=lastTextIndex-1;
          while(i>=0&&(!items[i]||items[i].kind==='thought'))i--;
          const earlier=items[i];
          if(earlier?.kind==='text'&&earlier.run===item.run&&repeatedReply(earlier.text,previous.text))items[i]=null;
        }
        items[lastTextIndex]=keepProgress?{...previous,textPosition:'progress-'+previous.textPosition}:null;
        items.push({...item,text,textPosition:previous.textPosition});
      }else if(item.kind==='text'){
        appendText(item);
        terminalStream=false;
      }else if(item.kind==='command_start')items.push({...item,sourceIndex,commandResult:results.get(item)});
      else if(item.kind==='tool')items.push({...item,sourceIndex});
      else items.push(text===item.text?item:{...item,text});
      if(item.kind!=='text')terminalStream=false;
      if(isTurnBoundary(item)||item.kind==='note')lastTextIndex=-1;
    }
    return items.filter(Boolean);
  }
  function completedChatWork(items,t){
    const history=new Map();
    let steps=[],start;
    for(const it of items){
      if(it.kind==='task'||it.kind==='answer'){
        steps=[];
        start=Date.parse(it.kind==='task'?(t.started_at||it.at):it.at);
      }else if(it.kind==='accepted'&&t.remote&&!t.remote.from&&steps.length===0){
        start=Date.parse(it.at);
      }else if(it.kind==='report'||it.kind==='question'||it.kind==='outcome'||it.kind==='note'){
        // An outgoing note stays where it appeared in the transcript.
        if(it.kind==='report'&&(it.verified||it.state==='running')&&it.audience!=='held'&&it.text?.trim()){
          const work={start,end:it.verified?Date.parse(it.at):NaN};
          history.set(it,work);
          for(const step of steps)history.set(step,work);
        }
        steps=[];
        if(it.kind!=='note')start=undefined;
      }else if(it.kind==='text'&&it.title==='final_answer'){
        const work={start,end:Date.parse(it.at)};
        history.set(it,work);
        for(const step of steps)history.set(step,work);
        steps.push(it);
      }else steps.push(it);
    }
    return history;
  }
  let filePress=null;
  const taskThread=$('thread');
  const chatBody=taskThread.parentElement,chatFooter=chatBody.querySelector('.am-chat-footer');
  const chatOpening=activityLoader('am-pane-loading',tr('Загрузка…'));
  chatOpening.hidden=true;taskThread.after(chatOpening);
  let messagePointer=null,hoveredMessage=null;
  function setMessageHover(target){
    const message=taskThread.contains(target)?target.closest('.am-message-group'):null;
    if(message===hoveredMessage)return;
    hoveredMessage?.removeAttribute('data-pointer-over');
    hoveredMessage=message;
    hoveredMessage?.setAttribute('data-pointer-over','');
  }
  function clearMessageHover(){messagePointer=null;setMessageHover(null);}
  taskThread.addEventListener('pointermove',event=>{
    if(event.pointerType==='touch')return;
    messagePointer=[event.clientX,event.clientY];
    setMessageHover(event.target);
  });
  taskThread.addEventListener('pointerleave',clearMessageHover);
  window.addEventListener('blur',clearMessageHover);
  taskThread.addEventListener('pointerdown',event=>{
    if(event.button===0&&event.target.closest('.am-file-changes-more > summary,.am-file-link'))filePress=event.pointerId;
  });
  function releaseFilePress(event){
    if(event.type!=='blur'&&filePress!==event.pointerId)return;
    const pressed=filePress;
    if(pressed===null)return;
    setTimeout(()=>{
      if(filePress!==pressed)return;
      filePress=null;
      renderThread();
    },0);
  }
  for(const event of ['pointerup','pointercancel','blur'])window.addEventListener(event,releaseFilePress);
  // Keep unchanged elements mounted when new rows are added around them.
  function updateFeedChildren(host,next,keep,keyOf=child=>child.dataset.feedKey||child.dataset.key){
    const old=[...host.children];
    const keyed=new Map(old.filter(keyOf).map(child=>[keyOf(child),child]));
    const ordered=next.map((child,index)=>{
      const key=keyOf(child);
      const previous=key?keyed.get(key):old[index];
      if(previous&&keyOf(previous)===key&&(previous.isEqualNode(child)||keep?.(previous,child)))return previous;
      return child;
    });
    const retained=new Set(ordered);
    for(const child of old)if(!retained.has(child))child.remove();
    let cursor=host.firstElementChild;
    for(const child of ordered){
      if(child===cursor)cursor=cursor.nextElementSibling;
      else host.insertBefore(child,cursor);
    }
  }
  function keepFeedContent(previous,next){
    if(previous.tagName!==next.tagName)return false;
    if(window.taskFiles?.sameHTMLPreviewContent(previous,next))return true;
    if(next.classList.contains('am-work-history')){
      const summary=next.firstElementChild,current=previous.firstElementChild;
      if(!current.isEqualNode(summary))current.replaceChildren(...summary.childNodes);
      updateFeedChildren(previous.lastElementChild,[...next.lastElementChild.children],keepFeedContent);
      return true;
    }
    if(next.classList.contains('am-turn-progress')){
      const label=previous.lastElementChild;
      const mark=label.previousElementSibling;
      const nextMark=next.lastElementChild.previousElementSibling;
      if(mark&&!nextMark)mark.remove();
      else if(!mark&&nextMark)previous.insertBefore(nextMark,label);
      label.className=next.lastElementChild.className;
      if(label.textContent!==next.lastElementChild.textContent){
        label.textContent=next.lastElementChild.textContent;
        label.getAnimations?.().forEach(animation=>animation.cancel());
        if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
          label.animate?.([{opacity:.25},{opacity:1}],{duration:150,easing:'ease-out'});
      }
      if(next.dataset.hideAfter)previous.dataset.hideAfter=next.dataset.hideAfter;
      else delete previous.dataset.hideAfter;
      previous.hidden=next.hidden;
      return true;
    }
    if(next.matches('details.am-tool')){
      return previous.className===next.className&&previous.firstChild.isEqualNode(next.firstChild)&&
        previous.lastChild.textContent===next.lastChild.textContent;
    }
    if(next.classList.contains('am-tool-group')){
      updateFeedChildren(previous,[...next.children],(old,child)=>{
        // Tool disclosures retain focus and their open state when only the
        // group heading or another command changes.
        if(old.matches('summary')&&child.matches('summary')){
          const icon=old.firstElementChild,newIcon=child.firstElementChild;
          if(!icon.isEqualNode(newIcon))icon.replaceWith(newIcon);
          const heading=old.lastElementChild,updated=child.lastElementChild;
          const title=heading.firstElementChild,newTitle=updated.firstElementChild;
          title.className=newTitle.className;
          if(title.textContent!==newTitle.textContent){
            title.textContent=newTitle.textContent;
            if(streamMotion())title.animate?.([{opacity:.45},{opacity:1}],{duration:150,easing:'ease-out'});
          }
          if(newTitle.hasAttribute('role'))title.setAttribute('role','status');
          else title.removeAttribute('role');
          const timer=title.nextElementSibling,newTimer=newTitle.nextElementSibling;
          if(!newTimer)timer?.remove();
          else if(!timer)heading.append(newTimer);
          else if(timer.dataset.commandStart!==newTimer.dataset.commandStart)timer.replaceWith(newTimer);
          return true;
        }
        return keepFeedContent(old,child);
      });
      return true;
    }
    if(next.classList.contains('am-tool-group-steps')){
      updateFeedChildren(previous,[...next.children],keepFeedContent);
      return true;
    }
    if(next.matches('.am-rich[data-feed-key]')){
      previous.className=next.className;
      previous.toggleAttribute('data-streaming',next.hasAttribute('data-streaming'));
      updateFeedChildren(previous,[...next.children],(old,child)=>{
        if(window.taskFiles?.sameHTMLPreviewContent(old,child))return true;
        if(old.matches('p')&&child.matches('p')&&!old.attributes.length&&!child.attributes.length&&
           [...old.childNodes].every(node=>node.nodeType===Node.TEXT_NODE||node.classList?.contains('am-live-text'))&&
           child.childNodes.length===1&&child.firstChild.nodeType===Node.TEXT_NODE){
          if(old.textContent!==child.textContent)old.textContent=child.textContent;
          return true;
        }
        if(old.querySelector('.am-live-text')){
          const settled=old.cloneNode(true);
          for(const fragment of settled.querySelectorAll('.am-live-text'))
            fragment.replaceWith(document.createTextNode(fragment.textContent));
          settled.normalize();
          if(settled.isEqualNode(child))return true;
        }
        if(old.tagName!==child.tagName||old.attributes.length||child.attributes.length||
           old.childNodes.length!==1||child.childNodes.length!==1||
           old.firstChild.nodeType!==Node.TEXT_NODE||child.firstChild.nodeType!==Node.TEXT_NODE)return false;
        old.firstChild.data=child.firstChild.data;
        return true;
      });
      return true;
    }
    return false;
  }
  function streamMotion(){
    return matchMedia('(prefers-reduced-motion:no-preference) and (forced-colors:none)').matches;
  }
  const streamGraphemes=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
  let streamTypingFrame=0,streamTyping=[];
  function finishStreamTyping(){
    cancelAnimationFrame(streamTypingFrame);
    streamTypingFrame=0;
    for(const {fragment,text} of streamTyping){
      const parent=fragment.parentNode;
      if(!parent)continue;
      fragment.replaceWith(document.createTextNode(text));
      parent.normalize();
    }
    streamTyping=[];
  }
  function typeStreamSuffix(thread,previous){
    const rows=[];
    for(const block of thread.querySelectorAll('.am-rich[data-streaming]')){
      const priorRows=previous.get(block.dataset.feedKey)||[];
      for(const [i,row] of [...block.children].entries()){
        const prior=priorRows[i]||'',text=row.textContent;
        if(row.matches('p,pre')&&text.length>prior.length&&text.startsWith(prior)&&text.slice(prior.length).trim())
          rows.push({row,offset:prior.length});
      }
    }
    if(!rows.length){
      if(streamTyping.length&&!streamTyping.some(({fragment})=>fragment.closest('.am-rich[data-streaming]')&&fragment.isConnected))
        finishStreamTyping();
      return;
    }
    finishStreamTyping();
    let length=0;
    for(const {row,offset} of rows){
      const walker=document.createTreeWalker(row,NodeFilter.SHOW_TEXT);
      const tails=[];
      let remaining=offset;
      for(let node=walker.nextNode();node;node=walker.nextNode()){
        if(remaining<node.length&&!node.parentElement.closest('button')){
          const segments=streamGraphemes.segment(node.data);
          // A new delta may extend the last grapheme already on screen.
          const cluster=segments.containing(remaining);
          const from=cluster.index===remaining?remaining:cluster.index+cluster.segment.length;
          if(node.data.slice(from).trim())tails.push({node,from});
        }
        remaining=Math.max(0,remaining-node.length);
      }
      for(const {node,from} of tails){
        const tail=from?node.splitText(from):node,text=tail.data;
        const fragment=el('span',undefined,'am-live-text'),visible=document.createTextNode('');
        // Keep the unread tail in flow so each frame uses the same wrapping.
        const pending=el('span',text,'am-live-text-pending');
        fragment.append(visible,pending);
        tail.replaceWith(fragment);
        streamTyping.push({fragment,visible,pending,text,segments:streamGraphemes.segment(text),start:length});
        length+=text.length;
      }
    }
    if(!length)return;
    const started=performance.now(),duration=Math.min(180,length*12);
    const first=streamTyping[0].text.search(/\S/u)+1;
    function advanceStreamTyping(now){
      if(now>=started+duration||!streamMotion()||
         !streamTyping.some(({fragment})=>fragment.isConnected&&fragment.closest('.am-rich[data-streaming]'))){
        finishStreamTyping();
        return;
      }
      const remaining=1-Math.max(0,now-started)/duration;
      const count=Math.max(first,Math.floor(length*(1-remaining**1.35)));
      for(const {visible,pending,text,segments,start} of streamTyping){
        const cluster=count>start&&segments.containing(count-start-1);
        const offset=count<=start?0:cluster?cluster.index+cluster.segment.length:text.length;
        if(visible.length===offset)continue;
        visible.data=text.slice(0,offset);
        pending.textContent=text.slice(offset);
      }
      streamTypingFrame=requestAnimationFrame(advanceStreamTyping);
    }
    advanceStreamTyping(started);
  }
  const feedActionText=new WeakMap();
  function keepWorkerArticle(previous,next){
    const oldContent=previous.querySelector('.am-message-content');
    const content=next.querySelector('.am-message-content');
    const actions=next.querySelector('.am-message-actions');
    updateFeedChildren(oldContent,[...content.children],keepFeedContent);
    const time=previous.querySelector(':scope > .am-message-time'),nextTime=next.querySelector(':scope > .am-message-time');
    if(time&&nextTime&&!time.isEqualNode(nextTime))time.replaceWith(nextTime);
    const oldActions=previous.querySelector('.am-message-actions');
    if(!actions||!oldActions||feedActionText.get(actions)!==feedActionText.get(oldActions)||
       !actions.firstElementChild.isEqualNode(oldActions.firstElementChild)){
      oldActions?.remove();
      if(actions)previous.append(actions);
    }
    return true;
  }
  function keepOutgoingDelivery(previous,next){
    const bubble=previous.firstElementChild,nextBubble=next.firstElementChild;
    const footer=bubble.nextElementSibling,nextFooter=nextBubble.nextElementSibling;
    if(!previous.classList.contains('am-message-with-delivery')&&!next.classList.contains('am-message-with-delivery'))return false;
    if(!bubble.isEqualNode(nextBubble)&&!window.taskFiles?.sameHTMLPreviewContent(bubble,nextBubble))return false;
    if(!footer?.isEqualNode(nextFooter)){
      footer?.remove();
      if(nextFooter)previous.append(nextFooter);
    }
    previous.className=next.className;
    return true;
  }
  function renderFeed(t,prependHistory=false){
    if(filePress!==null&&feedShown===t.id)return;
    const thread=$('thread'),head=$('task-head');
    // The coordinator writes from the task origin, even when the worker is remote.
    const coordinatorComputer=t.remote?.from?t.remote.name:view?.computer_name;
    const signature=JSON.stringify([t,feed.task.created_at,feed.task.started_at,feed.history_version?[feed.history_version,feed.history_before]:feed.items,online,coordinatorComputer]);if(signature===feedSignature)return;
    const raw=feed.items||[];
    const queuedNotes=raw.filter(item=>inAnswerQueue(item)&&!recallInProgress(item));
    const items=visibleFeedItems(raw).filter(item=>!recallInProgress(item)&&!inAnswerQueue(item));
    const openOwnerQuestion=t.state==='waiting_owner'
      ?items.findLast(it=>it.kind==='question'&&it.verified&&it.audience==='owner'):null;
    const workHistory=completedChatWork(items,t);
    const count=items.filter(it=>it.kind!=='command_end'&&it.kind!=='accepted'&&(it.kind!=='thought'||workHistory.has(it))).length,fresh=feedShown!==t.id;
    const scrollTop=thread.scrollTop;
    const tailBottom=prependHistory?thread.lastElementChild?.getBoundingClientRect().bottom:undefined;
    const atBottom=fresh||(!prependHistory&&nearBottom(thread)),grew=!prependHistory&&!atBottom&&count>feedCount;
    feedShown=t.id;feedCount=count;feedSignature=signature;
    const displayModel=taskModelLabel(t),quiet=quietLine(t);
    const header=taskSidebarPreview?conversationTitle(t.title):taskFeedHeader(t,displayModel,quiet);
    const frame=paneHost?window.frameElement:null;
    if(frame&&t.title&&frame.title!==t.title){
      frame.title=t.title;
      paneHost.messengerPaneTitle?.(frame,t.title);
    }
    const opened=new Set(fresh?[]:[...thread.querySelectorAll('details[open][data-key]')].map(d=>d.dataset.key));
    const seenCommands=new Set(fresh?[]:[...thread.querySelectorAll('.am-tool[data-key]')].map(d=>d.dataset.key));
    const arrivingCommands=[];
    const addToolLine=(it,key,action=toolAction(it))=>{
      const line=toolLine(it,action);
      line.dataset.key=key;
      if(!fresh&&t.state==='running'&&!seenCommands.has(key)&&it.text?.length>=40&&isCommandTool((it.title||'').toLowerCase())){
        line.dataset.revealCommand='true';
        arrivingCommands.push(line);
      }
      return line;
    };
    const direct=feed.history_version?!!feed.owner_thread:items[0]?.author==='owner';
    const out=[];let group=null,lastWorkerContent=null,tools=null;
    const appliedFiles=new Map();
    const pending=new Map(), unfinished=new Set(), commandIssues=new Map();
    for(const [index,it] of items.entries()){
      if(it.kind==='command_start'){pending.set(commandIdentity(it),index);unfinished.add(index);}
      if(it.kind==='command_end'){
        const key=commandIdentity(it);
        const start=pending.get(key);
        if(start!==undefined&&['failed','declined'].includes(it.text))commandIssues.set(start,it.text);
        unfinished.delete(start);pending.delete(key);
      }
      if(isTurnBoundary(it))pending.clear();
    }
    const running=t.state==='running'&&!t.pending_launch&&!t.remote?.unaccepted&&!taskUnreachable(t)&&!stopProgress(t)&&!t.quiet?.final_at&&online;
    const live=new Set(running?pending.values():[]);
    const lastLive=[...live].at(-1);
    const collectTools=key=>tools??={key,lines:[],counts:new Map(),commandsOnly:true,reads:0,searches:0,unfinished:0,active:0,start:0,tracked:0,issues:0};
    const countAction=(counts,kind)=>counts.set(kind,(counts.get(kind)||0)+1);
    const actionSummary=counts=>{
      const names={
        read:()=>tr('чтение файлов'), search:()=>tr('поиск'), webSearch:()=>tr('поиск в интернете'),
        webPage:()=>tr('открытие страниц'), folder:()=>tr('просмотр папок'), edit:()=>tr('редактирование файлов'),
        test:()=>tr('запуск тестов'), subtask:()=>tr('подзадачи'), plan:()=>tr('обновление плана'),
        integration:()=>tr('инструменты'), kotel:()=>tr('действия в Kotel'), wait:()=>tr('ожидание события'),
      };
      return [...counts].map(([kind,count])=>{
        if(kind==='command')return actionCount(count,[tr('команда'),tr('команды'),tr('команд')]);
        if(kind==='tool')return actionCount(count,[tr('действие'),tr('действия'),tr('действий')]);
        return names[kind]?.();
      }).filter(Boolean).join(', ').replace(/^./,first=>first.toLocaleUpperCase(amLocale));
    };
    const appendTool=(batch,it,key,activity)=>{
      const action=toolAction(it,activity);
      batch.at??=it.at;
      const kind=action.coordinatorTool==='wait'?'wait':action.coordinatorTool?'kotel':action.kind;
      batch.latestAction=action;
      batch.latestKind=kind;
      batch.icon=batch.counts.size===0||batch.icon===action.kind?action.kind:null;
      countAction(batch.counts,kind);
      batch.lines.push(addToolLine(it,'t'+key,action));
      if(action.kind==='read')batch.reads++;
      if(action.kind==='search'||action.kind==='webSearch')batch.searches++;
      batch.commandsOnly&&=isCommandTool((it.title||'').toLowerCase());
      if(batch.commandsOnly&&!batch.command)batch.command=commandText((it.text||'').trim());
      return action;
    };
    const flushTools=(tail=false)=>{
      if(tools?.counts.size||tools?.tracked){
        const {key,lines,commandsOnly,reads,searches,unfinished,active,start,tracked}=tools;
        const host=workerGroup(tools.at);
        if(!tracked&&lines.length===1){host.append(lines[0]);}
        else{
          const box=el(lines.length?'details':'div',undefined,'am-tool-group');
          box.dataset.key='g'+key;
          const summary=el(lines.length?'summary':'div');
          const count=Math.max([...tools.counts.values()].reduce((sum,n)=>sum+n,0),tracked);
          const commandCount=n=>actionCount(n,[tr('команда'),tr('команды'),tr('команд')]);
          let label=commandsOnly?commandCount(count):actionCount(count,[tr('действие'),tr('действия'),tr('действий')]);
          const completedCommands=tracked>0&&tracked===count&&commandsOnly&&!unfinished;
          const latest=tail&&running&&!completedCommands&&(!active||tools.latestKind==='wait')&&!tools.issues
            ?tools.latestAction:undefined;
          const liveCommand=active&&!latest;
          if(latest){
            label=latest.label;
          }else if(active){
            const current=tools.activeCommand;
            label=active===1&&current
              ?commandCaption(current,tools.activity,true)
              :(active===1?tr('Выполняется {commands}'):tr('Выполняются {commands}')).replace('{commands}',commandCount(active));
          }else if(tools.issues){
            label=count===1?(tools.issue==='declined'?tr('Команда отклонена'):tr('Ошибка команды')):(actionSummary(tools.counts)||label)+', '+actionCount(tools.issues,[tr('ошибка'),tr('ошибки'),tr('ошибок')]);
          }else if(!unfinished&&count===1&&tools.command){
            label=commandCaption(tools.command,tools.activity,false);
          }else if(!unfinished&&reads+searches===count){
            label=[
              reads&&actionCount(reads,[tr('файл'),tr('файла'),tr('файлов')]),
              searches&&actionCount(searches,[tr('поиск'),tr('поиска'),tr('поисков')])
            ].filter(Boolean).join(', ');
          }else if(commandsOnly&&!unfinished&&tools.counts.size===1&&tools.counts.has('command')){
            label=count===1?tr('Выполнена 1 команда'):tr('Выполнено {commands}').replace('{commands}',commandCount(count));
          }else if(!unfinished){
            label=actionSummary(tools.counts)||label;
          }
          const heading=el('span',undefined,'am-tool-group-title');
          const caption=el('span',label,'am-activity-caption'+(liveCommand&&tools.current?' am-activity-sweep':''));
          if(liveCommand&&tools.current)caption.setAttribute('role','status');
          if(tools.issues)box.dataset.commandIssue='';
          heading.append(caption);
          if(start&&liveCommand&&tools.current){
            const timer=el('span',' '+commandElapsed(start),'am-tool-timer');
            timer.dataset.commandStart=start;
            heading.append(timer);
          }
          const currentKind=liveCommand&&active===1?tools.activeKind:undefined;
          const notable=['edit','read','search','webSearch','webPage','folder','test','subtask','plan'].find(kind=>tools.counts.has(kind));
          const usesIntegration=['integration','kotel','wait'].some(kind=>tools.counts.has(kind));
          const iconKind=currentKind||latest?.kind||tools.icon||notable||(usesIntegration?'integration':commandsOnly?'command':'group');
          const icon=actionIcon(iconKind);
          summary.className='am-tool-group-label';
          summary.dataset.tooltip='';
          summary.append(icon,heading);
          box.append(summary);
          if(lines.length){
            const steps=el('div',undefined,'am-tool-group-steps');
            steps.append(...lines);
            box.append(steps);
          }
          host.append(box);
        }
      }
      tools=null;
    };
    const messageAvatar=provider=>{
      const avatar=el('div',undefined,'am-avatar');
      avatar.append(providerIcon(provider));
      return avatar;
    };
    const appendDelivery=(group,delivery,actions)=>{
      const [caption,style,alignEnd]=delivery;
      const footer=el('div',undefined,'am-message-delivery-footer');
      if(alignEnd)footer.classList.add('am-message-queue-actions');
      const label=el('span',caption,'am-chat-status am-message-delivery '+style);
      if(caption)label.title=caption;
      if(actions&&alignEnd)footer.append(actions);
      footer.append(label);
      if(actions&&!alignEnd)footer.append(actions);
      group.classList.add('am-message-with-delivery');
      group.append(footer);
    };
    const appendMessageTime=(group,meta,at,text,readable=false,delivery=null,awaitingDelivery=false)=>{
      if(awaitingDelivery&&!delivery)return;
      const showTime=!awaitingDelivery;
      let time;
      if(showTime){
        time=el('time',taskSidebarPreview?messageAge(Date.parse(at),Date.now()):clock(at),'am-message-time');
        if(at)time.dateTime=at;
      }
      if(taskSidebarPreview||!showTime){
        const actions=el('div',undefined,'am-message-actions');
        feedActionText.set(actions,text);
        const copy=el('button',undefined,'am-quiet-button');copy.type='button';
        const label=tr('Скопировать сообщение');copy.title=label;copy.setAttribute('aria-label',label);
        const copyPaths=['M10.5 8h7a2.5 2.5 0 0 1 2.5 2.5v7a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 8 17.5v-7A2.5 2.5 0 0 1 10.5 8Z','M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8'];
        copy.append(svgIcon(copyPaths));
        const status=el('span',undefined,'am-visually-hidden');status.setAttribute('role','status');
        let reset;
        copy.addEventListener('click',async()=>{
          clearTimeout(reset);
          try{
            await navigator.clipboard.writeText(text);
            status.textContent=tr('Скопировано');
            copy.dataset.copied='';
            copy.replaceChildren(svgIcon(['M5 12l4 4L19 6']));
          }catch(_){
            delete copy.dataset.copied;
            status.textContent=tr('Не удалось скопировать');
            copy.replaceChildren(svgIcon(copyPaths));
          }
          copy.title=status.textContent;
          reset=setTimeout(()=>{delete copy.dataset.copied;copy.title=label;copy.replaceChildren(svgIcon(copyPaths));status.textContent='';},1500);
        });
        if(time){
          time.title=connectionTimestamp(at);
          actions.append(time);
        }
        actions.append(copy);
        if(showTime&&readable&&text?.trim()&&conversationAudio){
          actions.append(conversationAudio.readButton(JSON.stringify([t.id,at]),text));
        }
        actions.append(status);
        if(delivery)appendDelivery(group,delivery,actions);
        else group.append(actions);
      }else{
        (meta||group).append(time);
        if(delivery)appendDelivery(group,delivery,null);
      }
    };
    const reportFiles=taskFileSource(t);
    const previousOutgoing=new Set(fresh?[]:[...thread.querySelectorAll('[data-feed-key^="outgoing-"]')].map(message=>message.dataset.feedKey));
    const outgoingOccurrences=new Map(),incomingOwnerMessages=[];
    const outgoingMessage=(it,delivery=null)=>{
      group=lastWorkerContent=null;const g=el('article',undefined,'am-message-group');const row=el('div',undefined,'am-message am-outgoing');
      const body=el('div',undefined,'am-message-body');
      const coordinator=it.author==='coordinator';
      const sender=coordinator?shortNames[it.sender_agent]:'';
      let meta;
      if(sender||it.sender_computer||coordinator&&!taskSidebarPreview){
        meta=el('div',undefined,'am-meta');
        if(sender){
          const role=coordinatorComputer
            ?tr('координатор с {computer}').replace('{computer}',()=>coordinatorComputer)
            :tr('координатор');
          const model=it.sender_model?modelName(it.sender_model):'';
          meta.append(messageAvatar(it.sender_agent),messageAuthor(sender,model,role,it.sender_model));
        }else{
          meta.append(el('span',it.sender_computer||tr('Координатор'),'am-meta-author'));
        }
        body.append(meta);
      }
      appendOutgoingBody(body,it,reportFiles);
      row.append(body);g.append(row);
      const identity=JSON.stringify([it.kind,it.at,it.author]);
      const occurrence=outgoingOccurrences.get(identity)||0;
      outgoingOccurrences.set(identity,occurrence+1);
      g.dataset.feedKey='outgoing-'+identity+'-'+occurrence;
      if(!fresh&&it.author==='owner'&&it.kind!=='task'&&!previousOutgoing.has(g.dataset.feedKey))incomingOwnerMessages.push(g);
      const ownerNote=it.kind==='note'&&it.author==='owner';
      const awaitingDelivery=ownerNote&&['pending','queued_remote','steer_requested','steer_inflight',
        'steer_deferred','steer_unknown','deleting','delete_refused','delete_unknown','undelivered'].includes(it.state);
      appendMessageTime(g,meta,it.at,it.text,!!sender,delivery,awaitingDelivery);
      out.push(g);
    };
    const workerGroup=at=>{
      if(group)return group;
      const g=el('article',undefined,'am-message-group');const row=el('div',undefined,'am-message');
      const body=el('div',undefined,'am-message-body');
      const content=el('div',undefined,'am-message-content');body.append(content);row.append(body);g.append(row);
      if(!taskSidebarPreview)appendMessageTime(g,null,at);
      g.dataset.feedKey='worker-'+out.length;
      out.push(g);group=lastWorkerContent=content;return content;
    };
    const workerStatusHost=at=>lastWorkerContent||workerGroup(at);
    const workerMessages=new Map(),arrivingText=[];
    const streamRows=new Map();
    const animateIncoming=!prependHistory&&!fresh&&streamGraphemes&&streamMotion();
    if(animateIncoming){
      for(const block of thread.querySelectorAll('.am-rich[data-streaming]'))
        streamRows.set(block.dataset.feedKey,[...block.children].map(row=>row.textContent));
    }
    function appendWorkerText(it,cls,text=it.text,key){
      const content=workerGroup(it.at),block=richText(text,cls,reportFiles);
      if(key!=null)block.dataset.feedKey='worker-text-'+key;
      if(it.streaming&&it.kind==='text'&&!workHistory.has(it)){
        block.setAttribute('data-streaming','');
      }else if(!fresh&&activeStates.includes(t.state)&&(it.kind==='report'&&key==null||it.kind==='text'&&!workHistory.has(it)))arrivingText.push(block);
      content.append(block);
      if(taskSidebarPreview&&it.text&&(cls||!workHistory.has(it))){
        const article=content.closest('article');
        const message=workerMessages.get(article)||{parts:[]};
        message.at=it.at;
        message.parts.push(it.text);
        workerMessages.set(article,message);
      }
      return content;
    }
    let waitingQuestion=false;
    function foldWork(host,turn,work){
      if(!host?.childElementCount)return;
      const details=el('details',undefined,'am-tool am-work-history');
      details.dataset.key='progress-compact-'+turn;
      const steps=el('div',undefined,'am-work-history-steps');
      const summary=el('summary');
      const duration=work.end>=work.start?commandElapsed(work.start,work.end):'';
      summary.textContent=tr('Ход работы')+(duration?' '+duration:'');
      steps.append(...host.children);
      details.append(summary,steps);
      host.append(details);
    }
    for(const [index,it] of items.entries()){
      if(it.kind==='command_end')continue;
      if(it.kind==='command_start'){
        const batch=collectTools(it.sourceIndex);
        batch.tracked++;
        if(commandIssues.has(index)){batch.issues++;batch.issue=commandIssues.get(index);}
        batch.at??=it.at;
        if(unfinished.has(index))batch.unfinished++;
        const active=live.has(index);
        const action=it.text?appendTool(batch,it.commandResult||{title:'Bash',text:it.text},it.sourceIndex,it.description):undefined;
        if(it.text&&commandIssues.has(index)){
          const issue=commandIssues.get(index);
          batch.lines.at(-1).firstElementChild.append(el('span',issue==='declined'?tr('Команда отклонена'):tr('Ошибка команды'),'am-bad-text'));
        }
        if(active||batch.tracked===1)batch.activity=it.description;
        if(active){
          batch.active++;
          batch.activeKind=action?.kind;
          batch.activeCommand=commandText(it.text||'');
          batch.current=index===lastLive;
          const started=Date.parse(it.at);
          if(Number.isFinite(started))batch.start=batch.start?Math.min(batch.start,started):started;
        }
        continue;
      }
      if(it.kind==='thought'){
        const hasSummary=!!it.text?.trim();
        if(hasSummary)flushTools();
        const thought=chatStatus(it.end-it.start>=1000
          ?tr('Думал {duration}').replace('{duration}',commandElapsed(it.start,it.end))
          :tr('Резюме рассуждения'),'am-thought-summary');
        if(it.text?.trim())thought.append(' ',el('p',it.text));
        thought.dataset.feedKey='thought-'+it.sourceIndex;
        if(hasSummary){
          workerGroup(it.at).append(thought);
        }else{
          const batch=collectTools(it.sourceIndex);
          batch.at??=it.at;
          batch.lines.push(thought);
        }
        continue;
      }
      if(it.kind!=='tool')flushTools();
      if(it.kind==='task'){
        outgoingMessage(it);continue;
      }
      if(it.kind==='note'){
        const delivery={
          pending:null,
          queued_remote:null,
          steer_requested:[tr('Отправляем…'),'am-status-wait',true],
          steer_inflight:[tr('Отправляем…'),'am-status-wait',true],
          steer_deferred:[tr('В очереди'),'am-status-wait'],
          steer_unknown:[tr('Доставка не подтверждена'),'am-status-bad',true],
          steered:null,
          deleting:null,
          delete_refused:[tr('Сообщение уже нельзя вернуть'),'am-status-bad'],
          delete_unknown:[tr('Отзыв не подтверждён'),'am-status-bad'],
          delivered:null,
          sent:null,
          undelivered:[tr('Не передано исполнителю'),'am-status-bad'],
        };
        const status=it.state in delivery?delivery[it.state]:[it.state,'am-muted'];
        outgoingMessage(it,it.author==='owner'&&status?[status[0],status[1],true]:status);continue;
      }
      if(it.kind==='answer'){
        outgoingMessage(it);continue;
      }
      if(it.kind==='accepted')continue;
      if(it.kind==='text'){
        if(it.title==='final_answer'&&workHistory.has(it)&&!group?.querySelector('.am-work-history')){
          foldWork(group,it.run||it.at,workHistory.get(it));
        }
        appendWorkerText(it,undefined,it.text,it.textPosition);
        continue;
      }
      if(it.kind==='tool'){
        if(it.title==='context_compaction'){
          flushTools();
          workerGroup(it.at).append(addToolLine(it,'t'+it.sourceIndex));
          continue;
        }
        const batch=collectTools(it.sourceIndex);
        if(it.title==='applied_file_change'&&it.run>0&&it.text){
          const files=appliedFiles.get(it.run)||new Map();
          addFileChange(files,it.text,it.description);
          appliedFiles.set(it.run,files);
        }
        if(batch.active&&!batch.activeCommand&&isCommandTool((it.title||'').toLowerCase()))
          batch.activeCommand=commandText(it.text||'');
        appendTool(batch,it,it.sourceIndex);
        continue;
      }
      if(it.kind==='report'||it.kind==='question'){
        const finalReport=it.verified&&it.kind==='report'&&it.audience!=='held';
        let changes=finalReport?appliedFiles.get(it.run):null;
        if(finalReport&&it.file_changes?.length){
          changes=new Map();
          for(const change of it.file_changes)addFileChange(changes,change.path,change.counts);
        }
        const listed=finalReport?window.taskFiles?.reportFileList(it.text):null;
        if(listed&&changes)for(const path of changes.keys())listed.files.delete(path);
        if(workHistory.has(it))foldWork(group,it.run||it.at,workHistory.get(it));
        const c=appendWorkerText(it,'am-disposition',listed?.text??it.text,it.textPosition);
        if(it.images?.length)c.append(pictures(it.images));
        const fileKey=it.run||it.at||index;
        if(changes){
          c.append(fileChangeCard(changes,fileKey,reportFiles));
          appliedFiles.delete(it.run);
        }
        if(listed?.files.size)c.append(fileChangeCard(listed.files,'report-'+fileKey,reportFiles,true));
        let note;
        if(!it.verified&&['intent','launching','running'].includes(it.state)){group=null;continue;}
        if(!it.verified)note=chatStatus(it.kind==='report'?tr('Отчёт сохранён без подтверждения запуска'):tr('Не опубликовано: запуск не прошёл проверку'),'am-status-bad');
        else if(it.kind==='report'&&it.audience==='held')note=chatStatus(tr('Промежуточный отчёт: исполнитель продолжает с вашим сообщением'),'am-status-wait');
        else if(it.kind==='report'){
          if(direct){group=null;continue;}
          note=chatStatus(tr('Отчёт отправлен координатору'));
        }
        else if(it===openOwnerQuestion){
          note=chatStatus(direct?tr('Ожидает ответа'):tr('Ожидает ответа, координатор не видит вопрос'),'am-status-wait am-question-wait');
        }else if(it.audience==='owner')note=chatStatus(direct?tr('Вопрос вам'):tr('Вопрос вам, координатор его не видит'),'am-status-wait');
        else note=chatStatus(tr('Вопрос координатору'),'am-status-wait');
        if(it.verified&&it.kind==='question'&&index===items.length-1){
          waitingQuestion=t.state===(it.audience==='owner'?'waiting_owner':'waiting_coordinator');
        }
        if(it.verified){
          if(taskSidebarPreview)note.title=relativeWhen(it.at,true);
          else appendEventTime(note,it.at,t.remote&&!t.remote.from);
        }
        c.append(note);
        group=null;continue;
      }
      if(it.kind==='outcome'){
        const host=workerStatusHost(it.at);
        group=null;
        const cancelled=it.state==='cancelled';
        const overloaded=it.state==='failed'&&capacityFailure(it.text);
        const failedTitle=overloaded?tr('Завершение запуска не подтверждено'):!direct&&t.remote&&!t.remote.from?tr('Задача не выполнена'):tr('Запуск завершился с ошибкой');
        const text={failed:failedTitle,blocked:t.remote&&!t.remote.from?tr('Задача заблокирована: результат на другом компьютере неизвестен'):tr('Задача заблокирована: процесс не завершился полностью'),interrupted:restartLabel(),continue_refused:tr('Не удалось продолжить сессию')}[it.state]||it.state;
        const line=cancelled?chatStatus(tr('Работа остановлена')):chatStatus(text,'am-status-bad');
        if(taskSidebarPreview)line.title=connectionTimestamp(it.at);
        else appendEventTime(line,it.at,t.remote&&!t.remote.from);
        if(cancelled){host.append(line);continue;}
        const note=chatStatus(undefined,'am-status-outcome');
        note.append(line);
        const why=(t.remote&&!t.remote.from&&refusalText(it.text,t.remote.name))||failureText(it.text,direct);if(why)note.append(el('p',why));
        if(it.text&&it.text!==restartOutcome)note.append(el('p',it.text,'am-small am-muted'));
        host.append(note);
      }
    }
    flushTools(true);
    if(taskSidebarPreview){
      for(const [article,message] of workerMessages)appendMessageTime(article,null,message.at,message.parts.join('\n\n'),true);
    }
    const turnItems=raw.slice(raw.findLastIndex(it=>it.kind==='task'||it.kind==='answer')+1);
    let phase,thinking;
    for(const {kind,title,description} of turnItems){
      if(description==='after_report'||kind==='tool'&&title==='work_plan')continue;
      if(kind==='thinking_start'){thinking=title;phase=kind;}
      else if(kind==='thinking_end'){
        if(phase==='thinking_start'&&thinking===title)phase=kind;
      }else if(['text_delta','text','report','question','outcome'].includes(kind))phase=kind;
      else if(['command_start','tool'].includes(kind)&&phase!=='thinking_start')phase=kind;
    }
    const hasOutput=turnItems.some(it=>['command_start','tool','text_delta','text'].includes(it.kind)&&it.title!=='work_plan');
    const progress=turnProgress(t,phase,live.size>0,hasOutput,quiet,waitingQuestion);
    if(progress||taskSidebarPreview&&quiet){
      const host=workerStatusHost(t.started_at||t.created_at);
      if(progress)host.append(progress);
      if(taskSidebarPreview&&quiet)host.append(quiet);
    }
    if(detachedChat&&t.title&&document.title!==t.title){
      document.title=t.title;
      nativeHandlers?.taskWindow?.postMessage({action:'title',title:t.title});
    }
    if(taskSidebarPreview&&!paneLocation&&!paneBoard)showPrimaryTaskTab(t,true);
    else if(!head.firstElementChild?.isEqualNode(header))head.replaceChildren(header);
    const date=feed.history_before?null:conversationDate(t,feed);
    if(date)out.unshift(date);
    if(fresh)thread.replaceChildren(...out);
    else updateFeedChildren(thread,out,(previous,next)=>{
      if(next.dataset.feedKey?.startsWith('worker-'))return keepWorkerArticle(previous,next);
      return next.dataset.feedKey?.startsWith('outgoing-')&&
        (keepOutgoingDelivery(previous,next)||window.taskFiles?.sameHTMLPreviewContent(previous,next));
    });
    if(animateIncoming)typeStreamSuffix(thread,streamRows);
    else if(streamTyping.length)finishStreamTyping();
    if(!matchMedia('(prefers-reduced-motion:reduce)').matches){
      for(const block of arrivingText){
        if(block.isConnected)block.animate?.([{opacity:.55},{opacity:1}],{duration:150,easing:'ease-out'});
      }
      for(const message of incomingOwnerMessages){
        message.animate?.([{opacity:.45},{opacity:1}],{duration:160,easing:'ease-out'});
      }
      for(const line of arrivingCommands){
        if(line.isConnected)revealCommand(line.querySelector('.am-tool-name'));
      }
    }
    for(const d of thread.querySelectorAll('details[data-key]'))if(opened.has(d.dataset.key))d.open=true;
    // T-131: a task sent to another computer can be closed here also when
    // its outcome there is already unknown.
    // T-131: an unreachable task can be closed here. Sending waits for contact.
    const unreachable=taskUnreachable(t);
    // D-120: a stuck task of this computer is closed by hand once its worker
    // is certainly gone; the client checks that and refuses otherwise.
    const stuckHere=!unreachable&&(t.state==='blocked'||t.state==='interrupted');
    $('lost-bar').hidden=!unreachable&&!stuckHere;
    if(stuckHere)$('lost-text').textContent=(t.state==='interrupted'?tr('Клиент перезапустился во время работы, и исход задачи неизвестен.'):tr('Процесс исполнителя не завершился полностью, исход задачи неизвестен.'))+' '+tr('Закрыть её можно, когда исполнителя на этом компьютере точно нет.');
    if(unreachable){
      const since=t.remote.last_seen?stamp(t.remote.last_seen):'';
      if(t.remote.silent&&!t.remote.lost)$('lost-text').textContent='«'+t.remote.name+tr('» на связи, но не отвечает по этой задаче. Что с ней там, неизвестно: она могла и выполниться.');
      else if(!t.remote.lost&&['interrupted','blocked'].includes(t.state))$('lost-text').textContent=(t.state==='interrupted'?tr('Клиент перезапустился во время работы, и исход задачи неизвестен.'):tr('Процесс исполнителя не завершился полностью, исход задачи неизвестен.'));
      else $('lost-text').textContent=(since?tr('Связи с «')+t.remote.name+tr('» нет с ')+since+'. ':tr('Связи с «')+t.remote.name+tr('» нет. '))+tr('Что с задачей там, неизвестно.');
    }
    if(t.can_continue&&(unreachable||stuckHere))$('lost-text').textContent+=' '+tr('Новое сообщение продолжит сессию после проверки процесса.');
    const box=$('answer-text'),compose=$('compose');
    if(compose.dataset.task!==t.id&&$('answer-add').getAttribute('aria-expanded')==='true')$('task-draft-add-menu').hidePopover();
    const canDraft=canDraftTaskMessage(t);
    const liveTokens=$('answer-live-tokens'),reportedTokens=t.quiet?.live_tokens;
    liveTokens.hidden=taskSidebarPreview||reportedTokens==null||t.state!=='running';
    liveTokens.textContent=liveTokens.hidden?'':tokensText(reportedTokens)+tr(' т.');
    compose.hidden=false;
    if(taskSidebarPreview){
      const name=t.project||project;
      const computer=taskComputer(t);
      showComposerRoute($('answer-project'),closedProjectFolder,projectTitle(name),t.folder||projectTitle(name));
      showComposerRoute($('answer-computer'),serverIconPaths,computerName(computer)||t.remote?.name||computer);
      renderComposerTokens(t,displayModel,!compose.hidden);
      $('answer-context').hidden=false;
    }
    box.disabled=!canDraft;
    box.placeholder=taskMessagePlaceholder(t);
    $('answer-add').hidden=!taskSidebarPreview||!canDraft;
    if(compose.dataset.task!==t.id){
      discardRecallPreviews(box);
      compose.dataset.task=t.id;box.value='';updateComposerAttachments(box,[]);$('answer-status').textContent='';
    }
    renderStopControls(t);
    renderAnswerQueue(t,queuedNotes);
    sizeAnswer();
    const cachedTop=recentTaskFeeds.get(t.id)?.top??null;
    recentTaskFeeds.delete(t.id);
    const initialTop=feed.history_version||isArchiveTask(t)?null:cachedTop;
    recentTaskFeeds.set(t.id,{snapshot:feed,top:fresh?initialTop:atBottom?null:scrollTop});
    if(recentTaskFeeds.size>6)recentTaskFeeds.delete(recentTaskFeeds.keys().next().value);
    if(fresh){
      feedNeedsPosition=true;
      feedInitialTop=initialTop;
      layoutChatFooter(false);
      setChatOpening();
      return;
    }
    if(tailBottom!==undefined&&thread.lastElementChild){
      // The visible suffix stays in the same place even when the old page fit
      // inside the viewport and scrollHeight included unused space.
      restoreHistoryOffset(thread.lastElementChild.getBoundingClientRect().bottom-tailBottom);
    }else if(atBottom)followFeedEnd(thread);
    else{
      if(thread.scrollTop!==scrollTop)thread.scrollTop=scrollTop;
      if(grew)$('to-bottom').classList.add('am-has-new');
    }
    toBottomState();
  }
  function chatStatus(text,cls=''){
    return el('div',text,'am-chat-status '+cls);
  }
  function turnProgress(t,lastKind,commandVisible,hasOutput,quiet,waitingQuestion){
    if(!activeStates.includes(t.state)||taskUnreachable(t)||(waitingQuestion&&!stopProgress(t)))return null;
    let text,working=false,thinking=false;
    if(!online)text=tr('Клиент недоступен');
    else if(stopProgress(t)||t.state!=='running'||t.remote?.unaccepted||t.pending_launch){
      const [status,style]=taskStatus(t);
      if(t.remote?.unaccepted&&t.state==='running'&&!stopProgress(t)&&style==='am-status-wait')return null;
      text=status;
      working=t.state==='running'&&!stopProgress(t)&&style!=='am-status-bad';
    }else if(t.quiet?.final_at){
      if(quiet&&!quiet.hidden)return null;
      text=tr('Завершает работу');
      working=true;
    }else{
      working=true;
      if(commandVisible||lastKind==='text_delta'||quiet&&!quiet.hidden)return null;
      if(lastKind==='thinking_start'){
        text=tr('Размышляю');
        thinking=true;
      }else if(lastKind==='report'||lastKind==='question'||lastKind==='outcome')return null;
      else if(hasOutput)return null;
      else text=tr('Ожидаем ответ');
    }
    const progress=chatStatus(undefined,'am-turn-progress');
    progress.dataset.feedKey='phase';
    if(thinking)progress.append(activityMark());
    const phase=el('span',text,'am-turn-phase'+(working?' am-activity-sweep':''));
    phase.dataset.tooltip='';
    progress.append(phase);
    progress.setAttribute('role','status');
    if(t.quiet?.final_at&&quiet?.dataset.showAfter)progress.dataset.hideAfter=quiet.dataset.showAfter;
    return progress;
  }
  function nearBottom(thread){
    const range=thread.scrollHeight-thread.clientHeight;
    // The beginning remains reachable even when the whole scroll range is
    // smaller than the tolerance used for following the end of the feed.
    return range<=0||(thread.scrollTop>0&&range-thread.scrollTop<40);
  }
  function followFeedEnd(thread){
    const top=Math.max(0,thread.scrollHeight-thread.clientHeight);
    if(Math.abs(thread.scrollTop-top)>1)thread.scrollTop=top;
  }
  // The down button shows while the owner reads higher up in a task.
  function toBottomState(){
    const thread=$('thread'),b=$('to-bottom');feedPinned=nearBottom(thread);const show=(!!feed&&!!selectedTask||!!sharedChat?.parts.length&&sharedChatCurrent(sharedChat))&&!feedPinned;
    b.hidden=!show;if(!show)b.classList.remove('am-has-new');
    // The feed replaces its message elements while the pointer may be stationary.
    if(messagePointer)setMessageHover(document.elementFromPoint(...messagePointer));
  }
  // Why a run was not accepted (T-091), in the window's language.
  function capacityFailure(text){
    return /the model provider was overloaded before confirming the worker's turn|Codex (?:error|turn\.failed):[^\n]*Selected model is at capacity/i.test((text||'').split('\nUnverified text from the worker:',1)[0]);
  }
  function failureText(text,direct){
    text=text||'';const code=text.match(/stopped with an error \(exit code (\d+)\)/);
    if(capacityFailure(text))return tr('Модель перегружена. Провайдер не подтвердил завершение хода.');
    if(/not signed in/.test(text))return tr('Агент не вошёл в аккаунт на этом компьютере. Войдите на вкладке «Агенты».');
    if(/stopped at a provider limit/.test(text))return tr('Агент упёрся в лимит.');
    if(/different conversation/.test(text))return tr('Агент ответил не в той сессии, которую запустил Kotel; результату нельзя доверять.');
    if(code)return tr('Программа агента завершилась с ошибкой, код ')+code[1]+'.';
    if(/did not report a successful end/.test(text))return tr('Агент не сообщил об успешном окончании работы: возможно, упал или был остановлен.');
    if(/the agent finished without a final reply/.test(text))return tr('Агент завершил ход без ответа.');
    if(/ended without sending its report/.test(text))return direct?tr('Агент завершил ход, но Kotel не смог подтвердить ответ.'):tr('Исполнитель закончил, но не отправил отчёт через Kotel. Координатор может попросить его прислать отчёт в той же сессии.');
    return '';
  }
  // Known refusals of another computer, explained in the window's language.
  function refusalText(text,name){
    if(/does not run tasks of other computers/.test(text||''))return tr('Компьютер «')+name+tr('» не принимает задачи других компьютеров. Включите на нём «Принимать задачи других компьютеров» на вкладке «Сеть» и дайте задачу снова.');
    if(/has no project/.test(text||''))return tr('На компьютере «')+name+tr('» нет проекта с таким названием. Создайте его там и выберите папку.');
    if(/has no folder for the project|project folder is missing/.test(text||''))return tr('На компьютере «')+name+tr('» у проекта не выбрана папка или её нет. Выберите папку проекта там и дайте задачу снова.');
    if(/is not set up on this computer/.test(text||''))return tr('На компьютере «')+name+tr('» этот агент не настроен. Настройте его там на вкладке агентов.');
    return '';
  }
  let replyEndResize,replyEndTimer;
  function cancelReplyEndCheck(){
    clearTimeout(replyEndTimer);
    replyEndResize=null;
  }
  function restoreReplyEnd(){
    const resize=replyEndResize;
    if(resize&&feedShown===resize.task&&taskThread.scrollHeight-taskThread.clientHeight===resize.end&&
       Math.abs(taskThread.scrollTop-resize.oldEnd)<=1){
      followFeedEnd(taskThread);
    }
  }
  // The reply box is one line and grows only while its text does not fit;
  // the stop and send buttons stay at its bottom.
  function sizeAnswer(){
    const box=$('answer-text'),height=box.style.height;
    const follow=nearBottom(taskThread);
    const oldEnd=follow?taskThread.scrollHeight-taskThread.clientHeight:0;
    sizeComposer(box);
    if(box.style.height===height)return;
    cancelReplyEndCheck();
    // Apply the inset and follow the old end in the same input event.
    layoutChatFooter(follow);
    if(!follow)return;
    const end=taskThread.scrollHeight-taskThread.clientHeight;
    if(end<=oldEnd||Math.abs(taskThread.scrollTop-end)>1)return;
    // Browsers can deliver the old scroll limit after the synchronous write.
    // Reconcile that position on its scroll event while the resize settles.
    replyEndResize={task:feedShown,oldEnd,end};
    replyEndTimer=setTimeout(cancelReplyEndCheck,250);
  }
  function sizeComposer(input,expand=true){
    input.style.height='';input.style.overflowY='';
    if(!expand)return;
    const base=input.offsetHeight;
    const full=input.scrollHeight+(base-input.clientHeight);
    const expanded=!!input.value&&base>0&&full>base;
    if(expanded){
      input.style.height=Math.min(140,full)+'px';
      if(full>140)input.style.overflowY='auto';
    }
  }
  // Owner notes follow a task given here, including one running on a peer.
  function canNote(t){
    if(!t||t.owner_question)return false;
    if(t.can_continue)return true;
    if(!t.remote)return t.state==='running'||t.state==='waiting_coordinator';
    return t.state==='running'&&!t.remote.from&&!t.remote.lost&&!t.remote.silent;
  }
  function canDraftTaskMessage(t){
    return !!t&&!t.remote?.from;
  }
  function taskMessagePlaceholder(t){
    if(t?.remote?.from)return tr('Писать исполнителю можно на компьютере «')+t.remote.name+'»';
    if(t?.owner_question)return tr('Ответить исполнителю…');
    if(t?.can_continue)return tr('Продолжить в этой сессии…');
    if(t?.state==='waiting_coordinator'&&canNote(t))return tr('Ответить вместо координатора…');
    return tr('Написать исполнителю…');
  }
  const continuationSettings=paneHost?.messengerContinuationSettings||new Map();
  if(!paneHost)window.messengerContinuationSettings=continuationSettings;
  function continuationModels(t){
    const network=paneHost?paneHost.messengerPaneServer?.():server;
    const computer=t.remote&&!t.remote.from ? network?.peers?.find(p=>p.id===t.remote.id) : {agents:view?.agents};
    return taskDraftModels(computer).filter(([key])=>key.startsWith(t.agent+':'));
  }
  function canSelectContinuationSettings(t){
    return canDraftTaskMessage(t)&&!t.owner_question&&(t.can_continue||t.state==='running')&&!t.remote?.unaccepted;
  }
  function renderContinuationSettings(t){
    const pending=continuationSettings.get(t.id)||{};
    const model=$('answer-model'),access=$('answer-access');
    const editable=canSelectContinuationSettings(t)&&!answering&&!stopProgress(t);
    const current=t.ran_model||t.model||'';
    const key=t.agent+':'+current;
    const choices=continuationModels(t);
    const currentChoice=[key,(names[t.agent]||t.agent)+' '+(current?modelName(current):taskModelLabel(t))];
    const modelOptions=choices.some(([id])=>id===key)?choices:[currentChoice,...choices];
    const selectedKey=pending.model?t.agent+':'+pending.model:key;
    if(pending.model&&!modelOptions.some(([id])=>id===selectedKey)){
      modelOptions.push([selectedKey,(names[t.agent]||t.agent)+' '+modelName(pending.model)]);
    }
    projectOptions(model,modelOptions,selectedKey,!editable||!choices.some(([id])=>id!==key));
    const picker=selectViews.get(model.id);
    picker?.sync();
    if(picker)picker.trigger.title=model.disabled?taskModelDetail(t):tr('Модель следующего запуска');
    access.disabled=!editable;
    const remote=t.remote&&!t.remote.from?(t.remote.name||tr('компьютере исполнителя')):'';
    const inherits=!pending.access||pending.access==='default';
    showComposerAccess(access,inherits?!!t.full_access:pending.access==='full',inherits?remote:'',true,t.agent,pending.access==='full'&&!!remote,pending.access==='default');
    if(!access.disabled)access.title=tr('Уровень защиты следующего запуска')+': '+access.getAttribute('aria-label');
  }
  function setContinuationSetting(task,key,value){
    const next={...continuationSettings.get(task.id)};
    if(value)next[key]=value;
    else delete next[key];
    if(Object.keys(next).length)continuationSettings.set(task.id,next);
    else continuationSettings.delete(task.id);
    answerControls();
  }
  $('answer-model').addEventListener('change',event=>{
    const task=selectedTaskRow();
    if(!canSelectContinuationSettings(task))return;
    const model=event.currentTarget.value.slice(task.agent.length+1);
    setContinuationSetting(task,'model',model===(task.ran_model||task.model||'')?'':model);
  });
  $('answer-access').addEventListener('click',event=>{
    const task=selectedTaskRow(),button=event.currentTarget,rect=button.getBoundingClientRect();
    if(!canSelectContinuationSettings(task))return;
    const pending=continuationSettings.get(task.id);
    const choices=composerAccessChoices(task.agent,!!task.remote).map(([value,...labels])=>[value||'default',...labels]);
    const currentAccess=task.remote&&!task.remote.from?tr('Доступ задаётся на {computer}').replace('{computer}',()=>task.remote.name||tr('компьютере исполнителя')):
      task.full_access?tr('Полный доступ'):tr('С ограничениями');
    const entries=[['',tr('Оставить текущую настройку'),currentAccess],...choices].map(([value,text,detail])=>({
      text,detail,accessMode:value,selected:(pending?.access||'')===value,pick:()=>{
        setContinuationSetting(task,'access',value);
        button.focus();
      }
    }));
    popMenu(rect.left,rect.bottom,entries,null,'',button);
  });
  function settingsNeedStop(t){
    return !!t&&!t.owner_question&&continuationSettings.has(t.id)&&!t.can_continue;
  }
  function canSendTaskMessage(t){return canDraftTaskMessage(t)&&!stopProgress(t)&&!settingsNeedStop(t)&&(!taskUnreachable(t)||t.can_continue)&&!!(t.owner_question||canNote(t));}
  function answerControls(){
    const task=selectedTaskRow(),box=$('answer-text');
    const available=canSendTaskMessage(task);
    if(task&&taskSidebarPreview)renderContinuationSettings(task);
    syncComposerCommands.get(box)?.();
    box.title=box.disabled?box.placeholder:settingsNeedStop(task)?tr('Остановите текущий запуск, чтобы продолжить с новыми настройками.'):canDraftTaskMessage(task)&&!available?tr('Отправка пока недоступна. Черновик сохранится, пока открыта задача.'):'';
    const problem=composerAttachmentProblem(box);
    renderAnswerAction();
    const status=$('answer-status');
    if(problem)status.textContent=problem;
    else if(status.textContent===composerAttachmentLimit||status.textContent===tr('Сообщение с вложениями слишком длинное'))status.textContent='';
    composerDictation?.sync();
  }
  function renderAnswerAction(){
    const task=selectedTaskRow(),box=$('answer-text'),send=$('answer-send'),stop=$('task-stop');
    const dictation=composerDictation?.submissionState(box);
    const sending=!!task&&answering===task.id;
    const status=$('answer-sending'),caption=sending?tr('Отправляем сообщение…'):'';
    if(status.textContent!==caption)status.textContent=caption;
    box.readOnly=sending;
    const hasText=!!replyContent(box).text;
    const showStop=!!task&&canStopTask(task)&&!stopProgress(task)&&
      (!taskSidebarPreview||settingsNeedStop(task)||!hasText&&!dictation&&!answering);
    stop.hidden=!showStop;
    send.hidden=!canDraftTaskMessage(task)||(taskSidebarPreview&&!hasText&&!dictation&&!answering);
    const label=task?.state==='running'&&!task.owner_question?tr('В очередь'):tr('Отправить сообщение');
    send.title=box.title||label;
    send.setAttribute('aria-label',label);
    send.disabled=answering||hasRecallPreview(task?.id)||!canSendTaskMessage(task)||!!composerAttachmentProblem(box)||
      (dictation?dictation==='queued':!hasText);
  }
  function replyContent(input){
    const groups=(composerAttachments.get(input)||[]).filter(item=>item.files);
    const names=groups.length?tr('Вложения')+'\n'+groups.map(item=>item.name).join('\n'):'';
    const text=[composerMessage(input),names].filter(Boolean).join('\n\n');
    return {text,attachments:groups.flatMap(item=>item.files)};
  }
  function taskDraftMessage(input){
    return composerMessage(input)||replyContent(input).text;
  }
  const queueActions=new Map();
  let queueFlight,queueRenderSignature='';
  function inAnswerQueue(note){
    return note.kind==='note'&&note.author==='owner'&&note.note_id&&
      ['pending','queued_remote','steer_requested','steer_inflight',
       'steer_deferred','deleting'].includes(note.state);
  }
  async function actOnQueuedNote(task,note,steer){
    const id=note.note_id;
    if(queueActions.has(id))return;
    queueActions.set(id,task);
    feedSignature='';renderThread();
    try{
      await postAPI(steer?'/api/task-note-steer':'/api/task-note-delete',{task,note:steer?id:note.deletable_note});
    }catch(error){
      if(error.state!=='unconfirmed')queueActions.delete(id);
      if(selectedTask===task)$('answer-status').textContent=statusCaption(error.message);
    }
    if(selectedTask===task){
      await loadFeed(true);
      feedSignature='';renderThread();
    }
  }
  function renderAnswerQueue(task,notes){
    const panel=$('answer-queue'),list=panel.querySelector('ol');
    for(const [id,owner] of queueActions){
      if(owner===task.id&&!notes.some(note=>note.note_id===id&&note.deletable_note))queueActions.delete(id);
    }
    const signature=JSON.stringify([task.id,notes,online,document.documentElement.lang,hasRecallPreview(task.id),[...queueActions.keys()]]);
    if(signature===queueRenderSignature)return;
    queueRenderSignature=signature;
    if(panel.dataset.task!==task.id){
      panel.dataset.task=task.id;
      panel.open=true;
      queueFlight=queueFlight?.task===task.id?queueFlight:null;
    }
    panel.querySelector('[data-queue-label]').textContent=tr('В очереди');
    panel.querySelector('[data-queue-count]').textContent=notes.length;
    panel.querySelector('[data-queue-caption]').textContent=tr('уйдут после текущего хода');
    list.setAttribute('aria-label',tr('В очереди'));
    const active=document.activeElement?.dataset.queueAction;
    const old=new Set([...list.children].map(row=>row.dataset.note));
    panel.hidden=!notes.length;
    list.replaceChildren(...notes.map(note=>{
      const row=el('li',undefined,'am-answer-queue-row');
      row.dataset.note=note.note_id;
      const files=note.attachments?.length?note.attachments:note.note_files||[];
      const summary=sentMessageText({...note,attachments:files})||files.map(file=>file.path).join(', ');
      const text=el('span',summary,'am-answer-queue-text');
      text.title=summary;
      row.append(text);
      const status={
        steer_requested:tr('Отправляем…'),steer_inflight:tr('Отправляем…'),
        deleting:tr('Отзываем…'),
      }[note.state];
      if(status)row.append(el('span',status,'am-small am-muted'));
      if(note.deletable_note){
        const actions=el('div',undefined,'am-answer-queue-actions');
        const action=(label,paths,run)=>{
          const button=iconButton(label,paths,false,run);
          button.classList.add('am-quiet-button');
          button.dataset.queueAction=note.note_id+label;
          button.disabled=!online||hasRecallPreview(task.id)||queueActions.has(note.note_id);
          actions.append(button);
        };
        if(note.steerable_note)action(tr('Отправить сейчас'),['M4 12h15m-6-6 6 6-6 6'],()=>actOnQueuedNote(task.id,note,true));
        action(tr('Вернуть в поле ввода'),['M5 15v4h4L20 8l-4-4L5 15m8-8 4 4'],()=>recallQueuedNote(task.id,note));
        action(tr('Удалить'),['M4 7h16m-9-3h2m-6 3v13h10V7m-7 3v7m4-7v7'],()=>actOnQueuedNote(task.id,note,false));
        row.append(actions);
      }
      return row;
    }));
    if(active)[...list.querySelectorAll('[data-queue-action]')].find(button=>button.dataset.queueAction===active)?.focus({preventScroll:true});
    if(!queueFlight||!streamMotion())return;
    const row=notes.find(note=>!old.has(note.note_id)&&note.text===queueFlight.text);
    if(!row)return;
    const {from}=queueFlight;
    queueFlight=null;
    const target=[...list.children].find(item=>item.dataset.note===row.note_id);
    if(!panel.open){
      panel.querySelector('summary').animate([{opacity:.55},{opacity:1}],{duration:240});
      return;
    }
    list.scrollTop=list.scrollHeight;
    const text=target.firstElementChild,to=text.getBoundingClientRect();
    const flight=el('span',text.textContent,'am-answer-queue-flight');
    flight.setAttribute('aria-hidden','true');
    Object.assign(flight.style,{left:to.x+'px',top:to.y+'px',width:to.width+'px'});
    root.append(flight);
    const motion={duration:360,easing:'cubic-bezier(.25,.65,.2,1)'};
    text.animate([{opacity:0},{opacity:0,offset:.85},{opacity:1}],motion);
    flight.animate([
      {transform:'translate('+(from.x-to.x+8)+'px,'+(from.y-to.y+6)+'px)',opacity:.8},
      {transform:'none',opacity:1},
    ],motion).finished.then(()=>flight.remove(),()=>flight.remove());
  }
  const recallStorageKey='messenger-recalling-notes';
  function readRecallingNotes(){
    try{
      const saved=JSON.parse(sessionStorage.getItem(recallStorageKey)||'[]');
      return new Map(saved.map(([id,recall])=>[id,{...recall,waiting:false}]));
    }catch(_){return new Map();}
  }
  const recallingNotes=paneHost?.messengerRecallingNotes||readRecallingNotes();
  if(!paneHost)window.messengerRecallingNotes=recallingNotes;
  function saveRecallingNotes(){
    try{
      if(recallingNotes.size)sessionStorage.setItem(recallStorageKey,JSON.stringify(
        [...recallingNotes].map(([id,{task,note}])=>[id,{task,note}])
      ));
      else sessionStorage.removeItem(recallStorageKey);
    }catch(_){}
  }
  function hasRecallPreview(task){
    return [...recallingNotes.values()].some(recall=>recall.task===task&&recall.preview);
  }
  function discardRecallPreviews(input){
    for(const recall of recallingNotes.values())if(recall.preview?.input===input)delete recall.preview;
  }
  window.addEventListener('pagehide',()=>discardRecallPreviews($('answer-text')));
  function recallInProgress(item){
    return recallingNotes.get(item.note_id)?.preview&&['pending','queued_remote','deleting'].includes(item.state);
  }
  function insertRecalledNote(note,box){
    const groups=new Map();
    for(const file of note.note_files||[]){
      const name=file.path.split('/')[0];
      if(!groups.has(name))groups.set(name,{name,files:[]});
      groups.get(name).files.push(file);
    }
    const files=[...groups.values()];
    const before=box.value;
    box.value=[before,sentMessageText({...note,attachments:files.map(file=>({path:file.name}))})].filter(Boolean).join('\n\n');
    updateComposerAttachments(box,[...(composerAttachments.get(box)||[]),...files]);
    box.dispatchEvent(new Event('input',{bubbles:true}));
    box.focus({preventScroll:true});
    return {input:box,before,after:box.value,files};
  }
  function rollbackRecall(recall){
    const box=$('answer-text'),preview=recall.preview;
    delete recall.preview;
    if(preview?.input!==box||$('compose').dataset.task!==recall.task)return;
    if(box.value.startsWith(preview.after))box.value=preview.before+box.value.slice(preview.after.length);
    updateComposerAttachments(box,(composerAttachments.get(box)||[]).filter(item=>!preview.files.includes(item)));
    box.dispatchEvent(new Event('input',{bubbles:true}));
  }
  async function recallQueuedNote(task,note){
    const id=note.note_id;
    if(recallingNotes.get(id)?.waiting||hasRecallPreview(task))return;
    const recall={task,note,waiting:true};
    recallingNotes.set(id,recall);
    saveRecallingNotes();
    const compose=$('compose'),box=$('answer-text');
    if(compose.dataset.task===task&&!compose.hidden&&!compose.inert&&!box.disabled&&!box.readOnly){
      recall.preview=insertRecalledNote(note,box);
      renderAnswerAction();
      feedSignature='';renderThread();
    }
    try{
      await postAPI('/api/task-note-delete',{task,note:note.deletable_note});
    }catch(error){
      if(error.state==='unconfirmed'){
        rollbackRecall(recall);
        if($('compose').dataset.task===task)$('answer-status').textContent=statusCaption(error.message);
      }
      else{
        recallingNotes.delete(id);
        rollbackRecall(recall);
        saveRecallingNotes();
        if($('compose').dataset.task===task&&error.message!==tr('Сообщение уже нельзя вернуть'))$('answer-status').textContent=statusCaption(error.message);
      }
      if(selectedTask===task){feedSignature='';renderThread();}
    }
    if(selectedTask===task)await loadFeed(true);
  }
  function restoreRecalledNotes(){
    const task=selectedTask,compose=$('compose'),box=$('answer-text');
    if(!recallingNotes.size||!task||feed?.task.id!==task||answering===task||compose.hidden||compose.inert||compose.dataset.task!==task||box.disabled)return;
    const notes=feed.items||[];
    let changed=false;
    for(const [id,recall] of recallingNotes){
      if(recall.task!==task)continue;
      // The complete feed keeps every owner note with its ID until recall commits.
      const current=notes.find(item=>item.note_id===id);
      if(current){
        if(current.state==='delete_unknown'&&recall.preview){
          rollbackRecall(recall);
          changed=true;
        }else if(!['pending','queued_remote','deleting','delete_unknown'].includes(current.state)){
          recallingNotes.delete(id);
          rollbackRecall(recall);
          changed=true;
        }
        continue;
      }
      recallingNotes.delete(id);
      if(!recall.preview)insertRecalledNote(recall.note,box);
      changed=true;
    }
    if(changed){
      saveRecallingNotes();renderAnswerAction();
      renderAnswerQueue(feed.task,notes.filter(item=>inAnswerQueue(item)&&!recallInProgress(item)));
    }
  }
  let attachedReplyAttempt;
  async function sendAnswer(){
    const box=$('answer-text');
    const task=selectedTaskRow(),question=task?.owner_question?.id;
    if($('compose').inert||answering||hasRecallPreview(task?.id)||!canSendTaskMessage(task))return;
    if(composerAttachmentProblem(box))return;
    if(composerDictation?.finishFor(box,sendAnswer))return;
    const {text,attachments}=replyContent(box);
    if(!text)return;
    const settings=question?null:continuationSettings.get(task.id);
    const payload={task:task.id,text,...settings};
    if(question)payload.question=question;
    const storageKey=settings?'messenger-continue-op:'+JSON.stringify(payload):question?'messenger-answer-op:'+question:'messenger-note-op:'+task.id+':'+text;
    if(attachments.length){
      payload.attachments=attachments;
      const identity=JSON.stringify(payload);
      if(attachedReplyAttempt?.identity!==identity)attachedReplyAttempt={identity,op:'window-'+crypto.randomUUID()};
      payload.op_id=attachedReplyAttempt.op;
    }else{
      payload.op_id=recall(storageKey)||'window-'+(question||task.id)+'-'+crypto.randomUUID();
      remember(storageKey,payload.op_id);
    }
    answering=task.id;
    renderAnswerAction();
    composerDictation?.sync();
    const flight=task.state==='running'&&!question&&streamMotion()
      ?{task:task.id,text,from:box.getBoundingClientRect()}:null;
    if(flight)queueFlight=flight;
    try{
      await postAPI(question?'/api/task-answer':'/api/task-note',payload);
      if(settings)continuationSettings.delete(task.id);
      if(attachments.length)attachedReplyAttempt=null;
      else if(!question){try{localStorage.removeItem(storageKey);}catch(_){}}
      if(selectedTask===task.id){
        showError(null);$('answer-status').textContent='';box.value='';updateComposerAttachments(box,[]);sizeAnswer();
        await loadFeed();
      }
      await refresh();
    }
    catch(error){
      if(flight===queueFlight)queueFlight=null;
      if(selectedTask===task.id)$('answer-status').textContent='';
      const message=attachments.length?error.message:error.message+tr(' Повтор с тем же текстом безопасен.');
      showError({message,command:error.command,hint:error.hint});
    }
    finally{answering='';restoreRecalledNotes();renderAnswerAction();composerDictation?.sync();}
  }
  // Agent cards (T-061, D-070): the agent's name with a check, settings and
  // an on/off switch; four steps of the same height (program, sign-in, work
  // with Kotel, limit) with a mark on the left and one action on the
  // right; one «Задачи» button under them. Steps that cannot be checked yet
  // are grey and numbered.
  // The update mark: a down arrow.
  const downloadIconPaths=['M12 3v12m-5-5 5 5 5-5','M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4'];
  function appendUpdateGlyphs(node){node.append(svgIcon(downloadIconPaths));}
  function updateProgressIcon(){
    const icon=svgIcon(downloadIconPaths);
    icon.classList.add('am-update-progress-glyph');
    return icon;
  }
  const closeIconPaths=['M6 6l12 12M18 6L6 18'];
  function svgIcon(paths,circle){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
    if(circle){const c=document.createElementNS('http://www.w3.org/2000/svg','circle');c.setAttribute('cx','12');c.setAttribute('cy','12');c.setAttribute('r','3');svg.append(c);}
    for(const d of paths){const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',d);svg.append(p);}return svg;
  }
  function iconButton(label,paths,circle,fn){const b=el('button',undefined,'am-icon-btn am-card-icon');b.type='button';b.title=label;b.setAttribute('aria-label',label);b.append(svgIcon(paths,circle));b.addEventListener('click',fn);return b;}
  // The limit ring: green below 60%, yellow to 85%, red above (D-070).
  function limitLevel(l){
    if(!l)return '';
    if(typeof l.used_percent==='number')return l.used_percent>85?'bad':l.used_percent>=60?'wait':'good';
    return l.state==='exhausted'?'bad':l.state==='warning'?'wait':'good';
  }
  // Which limit the agent named: Claude's rateLimitType or Codex's window
  // length (T-080). Unknown names are left out.
  function limitWindow(w){
    if(!w)return '';
    if(w==='five_hour'||w==='5h')return tr('Лимит на 5 часов');
    if(w==='seven_day'||w==='7d')return tr('Недельный лимит');
    if(w==='seven_day_opus')return tr('Недельный лимит Opus');
    if(w==='seven_day_sonnet')return tr('Недельный лимит Sonnet');
    return '';
  }
  function limitPlan(limit){
    try{
      const plan=JSON.parse(limit.reported)?.planType;
      return typeof plan==='string'&&/^[\w -]{1,64}$/.test(plan)&&!/^unknown$/i.test(plan)
        ?plan.replace(/[_-]+/g,' ').replace(/\b[a-z]/g,c=>c.toUpperCase()):'';
    }catch(_){return '';}
  }
  function limitResetLabel(reset,now){
    const minutes=Math.max(1,Math.floor((reset-now)/60000));
    const hours=Math.floor(minutes/60),days=Math.floor(hours/24);
    const day=tr('{count}д').replace('{count}',days);
    const hour=tr('{count}ч').replace('{count}',hours%24);
    const minute=tr('{count}м').replace('{count}',minutes%60);
    const remaining=days
      ?day+(hours%24?' '+hour:'')
      :[hours&&hour,minutes%60&&minute].filter(Boolean).join(' ');
    return tr('Сброс через {duration}').replace('{duration}',remaining);
  }
  const limitsTrigger=$('limits-open'),limitsMenu=$('agent-limits'),limitsComputer=$('limits-computer'),limitsBody=$('agent-limits-body');
  const limitsFilter=enhanceSelect(limitsComputer,false,computerFilterIcon);
  function renderAgentLimits(){
    const now=Date.now(),scrollTop=limitsBody.scrollTop;
    const options=computerOptions(),requested=limitsComputer.value;
    const selected=options.some(([id])=>id===requested)?requested:'';
    projectOptions(limitsComputer,[['',tr('Все компьютеры')],...options],selected);
    const computers=[
      {id:'local',name:computerName('local'),agents:view?.agents,stale:!online},
      ...(server?.peers||[]).filter(peer=>peer.age>=0&&peer.age<120).map(peer=>({...peer,name:peer.name||peer.id,stale:!peerFresh(peer)}))
    ];
    const groups=[];
    for(const {id,name,agents,stale} of computers){
      if(selected&&id!==selected)continue;
      const reported=(agents||[]).filter(a=>{
        if(a.paused)return false;
        if(id!=='local')return a.authenticated===true;
        const check=agentChecks.get(a.agent);
        return check?.authentication?.state==='authenticated'&&
          check.selection?.cli===a.cli&&check.selection.environment===(a.environment||'');
      });
      if(!reported.length)continue;
      const group=el('section',undefined,'am-agent-limits-group');
      const heading=el('h3',name);
      if(stale)heading.append(el('span',tr('Устаревшие данные'),'am-small am-muted'));
      group.append(heading);
      for(const {agent,limit={}} of reported){
        const provider=el('section',undefined,'am-agent-limits-provider');
        const head=el('header'),plan=limitPlan(limit);
        const agentName=el('span',(names[agent]||agent)+(plan?',':''));
        if(plan)agentName.append(' ',el('span',plan,'am-small am-muted'));
        head.append(providerIcon(agent),agentName);
        provider.append(head);
        for(const window of limit.windows?.length?limit.windows:[limit]){
          const row=el('div'),meta=el('div',undefined,'am-agent-limits-meta');
          const name=limitWindow(window.window)||tr('Лимит использования');
          const reset=Date.parse(window.resets_at),expired=window.reset_passed||reset<=now;
          const used=expired?undefined:window.used_percent;
          const known=Number.isFinite(used)||Number.isFinite(reset)||expired||limit.state==='exhausted';
          meta.append(el('span',known?name:tr('Нет данных о лимите')));
          row.append(meta);
          provider.append(row);
          if(!known)continue;
          const detail=expired||Number.isFinite(reset)?el('span'):meta;
          if(detail!==meta){
            const resetLabel=expired?tr('Ожидаем новый замер'):limitResetLabel(reset,now);
            detail.append(el('span',resetLabel,'am-muted'));
            meta.append(detail);
          }
          const track=el('div',undefined,'am-agent-limits-track');
          track.setAttribute('aria-hidden','true');
          row.append(track);
          if(Number.isFinite(used)){
            const share=Math.min(100,Math.max(0,used));
            const percent=(used/100).toLocaleString(amLocale,{style:'percent',maximumFractionDigits:1});
            const usage=detail===meta?el('span'):detail;
            usage.append(el('span',detail===meta?tr('Исп. '):tr(', исп. '),'am-muted'));
            usage.append(el('span',percent,'am-agent-limits-percent'));
            if(detail===meta)meta.append(usage);
            const fill=el('span',undefined,'am-agent-limits-fill');
            fill.dataset.level=stale?'stale':limitLevel(window);
            fill.style.inlineSize=share+'%';
            track.append(fill);
          }else if(!expired&&limit.state==='exhausted'){
            meta.append(el('span',tr('Лимит исчерпан'),'am-muted'));
          }
        }
        group.append(provider);
      }
      groups.push(group);
    }
    limitsBody.replaceChildren(...(groups.length?groups:[el('p',tr('Нет включённых агентов с подтверждённым входом.'),'am-agent-limits-empty am-small am-muted')]));
    limitsBody.scrollTop=scrollTop;
  }
  limitsComputer.addEventListener('change',()=>{
    limitsBody.scrollTop=0;
    renderAgentLimits();
    limitsFilter.focus({preventScroll:true});
  });
  limitsTrigger.addEventListener('click',()=>{
    if(limitsMenu.matches(':popover-open')){limitsMenu.hidePopover();return;}
    for(const a of view?.agents||[]){
      const checkedAt=agentChecks.get(a.agent)?.checked_at;
      if(!a.paused&&a.cli&&(!checkedAt||Date.now()-Date.parse(checkedAt)>60000))checkCard(a.agent,true);
    }
    renderAgentLimits();
    limitsMenu.showPopover();
    positionPopover(limitsMenu,limitsTrigger,360,false,true);
    limitsMenu.focus();
  });
  limitsMenu.addEventListener('toggle',()=>limitsTrigger.setAttribute('aria-expanded',String(limitsMenu.matches(':popover-open'))));
  limitsMenu.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.defaultPrevented)return;
    event.preventDefault();event.stopPropagation();
    limitsMenu.hidePopover();limitsTrigger.focus();
  });
  function dismissAgentLimits(){
    if(limitsMenu.matches(':popover-open'))limitsMenu.hidePopover();
  }
  if(!paneHost)window.messengerDismissAgentLimits=dismissAgentLimits;
  document.addEventListener('pointerdown',event=>{
    // Popover light-dismiss only sees pointers in its own document.
    if(paneHost){paneHost.messengerDismissAgentLimits?.();return;}
    if(!event.composedPath().includes(limitsMenu)&&!event.composedPath().includes(limitsTrigger))dismissAgentLimits();
  },true);
  function updateOpenAgentLimits(){
    if(limitsMenu.matches(':popover-open'))renderAgentLimits();
  }
  window.addEventListener('resize',()=>{
    if(limitsMenu.matches(':popover-open'))positionPopover(limitsMenu,limitsTrigger,360,false,true);
  });
  function limitRing(l){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 18 18');svg.setAttribute('class','am-ring');svg.setAttribute('aria-hidden','true');
    const ring=(cls,share)=>{const c=document.createElementNS('http://www.w3.org/2000/svg','circle');c.setAttribute('cx','9');c.setAttribute('cy','9');c.setAttribute('r','7');c.setAttribute('class',cls);
      if(share!==undefined){const len=2*Math.PI*7;c.setAttribute('stroke-dasharray',len.toFixed(2));c.setAttribute('stroke-dashoffset',(len*(1-share)).toFixed(2));c.setAttribute('transform','rotate(-90 9 9)');}svg.append(c);};
    ring('am-ring-track');
    if(l){const p=typeof l.used_percent==='number'?Math.min(100,Math.max(0,l.used_percent))/100:l.state==='exhausted'?1:0;if(p>0)ring('am-ring-value am-ring-'+limitLevel(l),p);}
    return svg;
  }
  function dayClock(at){const d=new Date(at);if(isNaN(d.getTime()))return '';return d.toDateString()===new Date().toDateString()?clock(at):stamp(at);}
  async function setAgentOn(provider,on){
    const a=(view?.agents||[]).find(x=>x.agent===provider);
    if(!a){if(on)await connectAgent(provider);return;}
    try{await postAPI('/api/agent-pause',{provider,paused:!on});viewSignature='';await refresh();}
    catch(error){showError(error);}
  }
  function agentCLIName(provider){return provider==='claude'?names[provider]:names[provider]+' CLI';}
  function uninstallAgent(provider){
    // Like installing, removing runs in a terminal: it shows what it will
    // remove and asks there (owner, 2026-11-15: no web pages).
    askConfirm(tr('Удалить ')+agentCLIName(provider)+'?',tr('Откроется терминал: он покажет, что будет удалено, и спросит подтверждение. Вход в агент и настройки Kotel сохранятся.'),tr('Открыть терминал'),async()=>{
      try{await postAPI('/api/agent-uninstall',{provider});noteRow(provider+':program',tr('Терминал удаления открыт'),15000);}
      catch(error){showError(error);}
    });
  }
  const agentAccountDoorPath='M9.5 8V5a2.3 2.3 0 0 1 2.3-2.3H19a2.3 2.3 0 0 1 2.3 2.3v14a2.3 2.3 0 0 1-2.3 2.3h-7.2a2.3 2.3 0 0 1-2.3-2.3v-3';
  const agentLoginIconPaths=[agentAccountDoorPath,'M2.7 12H15.8M12.3 8.5l3.5 3.5-3.5 3.5'];
  const agentLogoutIconPaths=[agentAccountDoorPath,'M17 12H2.7m4-4-4 4 4 4'];
  function renderAgents(){
    if($('window-setup-dialog')?.open)renderSetupAgent();
    if($('agent-setup').open)renderAgentSetupDetails(setupProvider);
    const live=$('agents'),cards=live.cloneNode(false);
    const computer=taskSidebarPreview?'':computerFilter;
    if(computer&&computer!=='local'){delete live.dataset.localGroups;renderPeerAgents(cards,computer);swapChildren(live,cards);return;}
    let roster=live.querySelector('[data-agent-group=local]');
    if(!roster){
      roster=el('section',undefined,'am-agent-roster am-settings-roster');
      roster.dataset.agentGroup='local';
      const title=el('h3',tr('Доступные агенты'),'am-settings-card-title');
      title.id='agents-roster-title';
      roster.setAttribute('aria-labelledby',title.id);
      roster.append(title);
      live.replaceChildren(roster);
      live.dataset.localGroups='';
    }
    roster.firstElementChild.textContent=tr('Доступные агенты');
    for(const provider of Object.keys(names)){
      const a=(view?.agents||[]).find(x=>x.agent===provider);
      const found=discovery.find(d=>d.provider===provider);
      const {cli,environment}=agentPaths(provider);
      const missing=!a&&found?.state==='not_found';
      const installed=!!(cli||a);
      const on=!!a&&!a.paused;
      const card=el('article',undefined,'am-card am-agent-card'+(on||!installed?'':' am-agent-off'));
      card.dataset.provider=provider;
      // Paths also identify the action handlers, even when the visible text is unchanged.
      card.dataset.selection=JSON.stringify([cli,environment]);
      const busy=checking.has(provider);
      card.setAttribute('aria-busy',String(busy));
      const head=el('div',undefined,'am-agent-head');
      const details=el('div',undefined,'am-access-text');
      const heading=el('h4',undefined,'am-provider-heading');
      heading.append(providerIcon(provider),el('span',agentCLIName(provider)));
      const check=agentChecks.get(provider);
      const version=cli&&check?.version?.state==='reported'?check.version.value:'';
      const programNote=rowNote.get(provider+':program')||
        (!installed&&(setupNotes.get(provider+':find')||setupNotes.get(provider+':program')));
      const caption=programNote||(installed
        ?(version?tr('Установлена версия {version}').replace('{version}',()=>version):tr('Установлен'))
        :missing?tr('Не установлен'):tr('Проверяем'));
      const status=el('p',caption,'am-access-note am-agent-version');
      if(programNote)status.setAttribute('role','status');
      else if(version&&check.tested==='newer')status.title=tr('Kotel проверен с версией ')+check.tested_version+tr('. Если задачи завершаются ошибкой, попробуйте проверенную версию.');
      details.append(heading,status);
      head.append(details);
      const controls=el('div',undefined,'am-agent-roster-actions');
      if(installed){
        const authNote=rowNote.get(provider+':auth');
        if(authNote){
          const note=el('span',authNote,'am-access-note');
          note.setAttribute('role','status');
          controls.append(note);
        }else if(cli){
          const signedIn=check?.authentication?.state==='authenticated';
          const account=signedIn
            ?iconButton(tr('Выйти'),agentLogoutIconPaths,false,()=>logoutFromCard(provider,cli,environment))
            :iconButton(tr('Войти'),agentLoginIconPaths,false,()=>loginFromCard(provider,cli,environment));
          account.disabled=busy;
          controls.append(account);
        }
        if(cli&&!programNote){
          const remove=iconButton(tr('Удалить'),[],false,()=>uninstallAgent(provider));
          remove.replaceChildren($('archive-clear').querySelector('svg').cloneNode(true));
          controls.append(remove);
        }
        const sw=el('button',undefined,'am-switch');sw.type='button';sw.setAttribute('role','switch');sw.setAttribute('aria-checked',String(on));
        sw.setAttribute('aria-label',names[provider]+tr(': Kotel даёт задачи'));
        sw.title=on?tr('Kotel даёт задачи ')+names[provider]+tr(' на этом компьютере'):tr('Включить: Kotel будет давать задачи ')+names[provider];
        sw.addEventListener('click',async()=>{sw.disabled=true;try{await setAgentOn(provider,!on);}finally{sw.disabled=false;}});
        controls.append(sw);
      }else if(missing&&!programNote){
        controls.append(iconButton(tr('Установить'),downloadIconPaths,false,()=>installAgent(provider)));
      }
      const settings=iconButton(tr('Настройки'),[],false,()=>openAgentSetup(provider));
      settings.setAttribute('aria-haspopup','dialog');
      settings.replaceChildren($('settings-open').querySelector('svg').cloneNode(true));
      controls.append(settings);
      head.append(controls);
      card.append(head);
      const old=roster.querySelector('.am-agent-card[data-provider="'+provider+'"]');
      if(!old)roster.append(card);
      else if(old.outerHTML!==card.outerHTML)old.replaceWith(card);
    }
    renderAccessBar();
  }
  // Another computer's agents, as its reports show them: view only (T-076).
  function renderPeerAgents(cards,computer){
    $('access-bar').hidden=true;
    const peer=(server?.peers||[]).find(p=>p.id===computer);
    const fresh=!!peer&&peerFresh(peer);
    const busyTasks=busyTasksByComputer();
    cards.append(el('p',!peer?tr('Компьютер не найден в сети.'):fresh?tr('Только просмотр: агентов этого компьютера настраивают на нём самом.'):(peer.last_seen?tr('Нет связи. Был на связи ')+stamp(peer.last_seen)+'.':tr('Ещё не выходил на связь.')),'am-small am-muted am-peer-agents-note'));
    for(const a of peer?.agents||[]){
      const card=el('article',undefined,'am-card am-agent-card am-agent-remote'+(fresh?'':' am-agent-off'));
      const head=el('div',undefined,'am-agent-head');
      const heading=el('h3',undefined,'am-provider-heading');heading.append(providerIcon(a.agent),el('span',names[a.agent]||a.agent));
      const {counts}=agentActivity(fresh?(busyTasks.get(peer.id+'\0'+a.agent)||[]):[]);
      const [state,text]=fresh?agentState(counts):['offline',tr('Нет связи')];
      const st=el('span',undefined,'am-peer-state am-small am-muted');st.append(el('span',undefined,'am-dot am-dot-'+state),el('span',text));
      head.append(heading,st);card.append(head);
      const steps=el('div',undefined,'am-steps');
      const row=(mark,title,sub)=>{
        const r=el('div',undefined,'am-step');const m=el('span',undefined,'am-mark am-mark-ring');m.append(mark);r.append(m);
        const t=el('div',undefined,'am-step-text');const line=el('p',undefined,'am-step-title');
        if(title instanceof Node)line.append(title);else line.textContent=title;t.append(line);
        if(sub){const s=el('p',sub,'am-step-sub');s.title=sub;t.append(s);}
        r.append(t,el('span'));steps.append(r);
      };
      const l=a.limit,level=limitLevel(l);
      if(l){
        const title=el('span');title.append(tr('Лимит '));
        title.append(el('span',typeof l.used_percent==='number'?Math.round(l.used_percent)+'%':l.state==='exhausted'?tr('исчерпан'):l.state==='warning'?tr('близко к пределу'):tr('в норме'),'am-status-'+level));
        const sub=[limitWindow(l.window),l.resets_at?tr('сброс ')+resetText(l.resets_at):''].filter(Boolean).join(', ');
        row(limitRing(l),title,sub?sub[0].toUpperCase()+sub.slice(1):l.observed_at?tr('По данным задачи в ')+dayClock(l.observed_at):'');
      }else row(limitRing(null),tr('Лимит'),tr('Появится после задачи исполнителя на том компьютере'));
      const models=el('span',undefined,'am-agent-models');models.textContent=a.models?.length?orderedModels(a.models).join(', '):tr('Модель по умолчанию');
      const mm=el('span','✓','am-mark am-mark-ok');
      const r=el('div',undefined,'am-step');const t=el('div',undefined,'am-step-text');t.append(el('p',tr('Модели'),'am-step-title'),el('p',models.textContent,'am-step-sub'));r.append(mm,t,el('span'));steps.append(r);
      card.append(steps);
      const n=counts.running+counts.waiting_owner;
      const tasks=el('button',undefined,'am-agent-tasks');tasks.type='button';
      // T-083: what runs there, as on this computer's cards.
      if(n){const label=el('span');label.append(tr('Задачи: '));
        if(counts.running)label.append(el('span',counts.running+tr(' идёт'),'am-status-run'));
        if(counts.running&&counts.waiting_owner)label.append(', ');
        if(counts.waiting_owner)label.append(el('span',counts.waiting_owner+tr(' ждёт ответа'),'am-status-wait'));
        tasks.append(label);tasks.addEventListener('click',()=>{$('agent-filter').value=a.agent;syncSelects();show('tasks');renderTaskList();});}
      else{tasks.textContent=tr('Задач сейчас нет');tasks.disabled=true;}
      card.append(tasks);cards.append(card);
    }
    if(fresh&&!(peer.agents||[]).length)cards.append(el('p',tr('Агенты не подключены'),'am-small am-muted'));
  }
  // T-056: one «Любые команды» switch for every agent of this computer.
  function renderAccessBar(){
    const agents=view?.agents||[],bar=$('access-bar');bar.hidden=!agents.length||(!taskSidebarPreview&&!!computerFilter&&computerFilter!=='local');
    const on=agents.filter(a=>a.full_access).length,all=!!agents.length&&on===agents.length;
    $('access-toggle').setAttribute('aria-checked',all?'true':on?'mixed':'false');
    $('access-title').textContent=on&&!all?tr('Полный доступ у части агентов'):tr('Полный доступ для агентов');
    // D-109: other computers' tasks follow this computer's agents unless the
    // owner turns it off; on until the window has heard otherwise.
    const net=!server||server.net_full_access!==false;
    $('net-full-toggle').setAttribute('aria-checked',String(net));
    $('net-full-toggle').disabled=!server;
  }
  async function toggleNetAccess(){
    if(!server)return;
    const on=!server.net_full_access,toggle=$('net-full-toggle');
    toggle.disabled=true;toggle.setAttribute('aria-checked',String(on));
    try{const answer=await postAPI('/api/server-action',{action:'net_full_access',on},28000);if(answer?.result)server=answer.result;}
    catch(error){showError(error);}
    finally{renderAccessBar();}
  }
  async function toggleAllAccess(){
    const on=$('access-toggle').getAttribute('aria-checked')!=='true';
    $('access-toggle').disabled=true;$('access-toggle').setAttribute('aria-checked',String(on));
    try{await postAPI('/api/agent-access',{provider:'all',on});viewSignature='';await refresh();}
    catch(error){renderAccessBar();showError(error);}
    finally{$('access-toggle').disabled=false;}
  }
  // A popup asks before something that is hard to undo: «Отмена» or the
  // named action. The action's error stays in the popup.
  let confirmAction=null;
  function askConfirm(title,text,go,action,safe){
    confirmAction=action;$('confirm-go').className=safe?'am-primary':'am-danger';$('confirm-title').textContent=title;$('confirm-text').textContent=text;$('confirm-go').textContent=go;
    $('confirm-error').hidden=true;$('confirm-go').disabled=false;$('confirm-dialog').showModal();
  }
  async function runConfirm(){
    if(!confirmAction)return;$('confirm-go').disabled=true;
    try{await confirmAction();$('confirm-dialog').close();}
    catch(error){$('confirm-error').textContent=error.message;$('confirm-error').hidden=false;}
    finally{$('confirm-go').disabled=false;}
  }
  // The background client can be older than this window after an update.
  // The desktop window offers to restart it; a browser window shows how.
  async function loadClientInfo(){
    if(detachedChat)return;
    clientInfoAt=Date.now();
    try{
      const info=await api('/api/client-info');clientInfo=info;
      if(info.client==='running'&&!info.outdated){restart.ask=null;restart.wait=false;}
      // T-077: after an update the window restarts the old client itself,
      // once. The client refuses while tasks run or their count is unknown;
      // only then the owner is asked.
      if(info.outdated&&info.restart&&info.client==='running'&&!autoRestarted&&!restart.busy&&!restart.ask){autoRestarted=true;restartClient(false);return;}
      renderRestart();
      renderManualUpdateControls();
    }catch(_){}
  }
  // T-123: «Дождаться и перезапустить» keeps asking the client every few
  // seconds; it restarts by itself once no task runs (the client checks
  // again), and nothing is cut. Closing the window stops the waiting only.
  setInterval(()=>{if(restart.wait&&!restart.busy&&clientInfo?.outdated)restartClient(false);},5000);
  async function restartClient(confirm){
    const wait=restart.wait&&!confirm;
    restart={busy:true,ask:restart.ask,error:'',wait};renderRestart();
    let response,result={};
    try{response=await fetch('/api/restart-client',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({project,confirm}),cache:'no-store',signal:AbortSignal.timeout(50000)});result=await response.json().catch(()=>({}));}
    catch(_){restart={busy:false,ask:null,error:tr('Ответ не получен, результат неизвестен. Подождите немного: окно проверит клиент само.'),wait:false};renderRestart();loadClientInfo();return;}
    if((response.ok&&result.ok)||result.state==='current'){
      restart={busy:false,ask:null,error:'',wait:false};clientInfo={...clientInfo,outdated:false};renderRestart();
      showError(null);await loadClientInfo();viewSignature='';refresh();return;
    }
    if(result.state==='confirm'){restart={busy:false,ask:{running:result.running||0,known:result.known!==false,tasks:result.tasks||[]},error:'',wait};renderRestart();return;}
    restart={busy:false,ask:null,error:result.detail||tr('Перезапуск не подтверждён. Проверьте состояние.'),wait:false};renderRestart();loadClientInfo();
  }
  function renderRestart(){
    renderBoot();
    const dialog=$('restart-dialog');
    $('restart-wait-status').hidden=!restart.wait;
    if(!restart.wait)restartWaitDetails=false;
    // While the update installs, the start screen shows it instead (T-079).
    const show=restart.wait?restartWaitDetails:(!!clientInfo?.outdated&&!restart.busy)||!!restart.ask||!!restart.error;
    if(!show){if(dialog.open)dialog.close();return;}
    const ask=restart.ask,canRestart=!!clientInfo?.restart,answering=clientInfo?.client==='running';
    const canQuit=!!window.webkit?.messageHandlers?.app;
    let title=tr('Нужно перезапустить Kotel'),text;
    const version=clientInfo?.window_version?tr('Версия ')+versionName(clientInfo.window_version).slice(1)+tr(' установлена. '):'';
    if(ask&&restart.wait){title=tr('Ждём окончания задач');text=(ask.known?tr('Задач в работе: ')+ask.running+'. ':'')+tr('Kotel перезапустится сам, когда они закончатся. Если выйти из приложения, следующая проверка будет при запуске.');}
    else if(ask&&ask.known){title=tr('Обновление ждёт задачи: ')+ask.running;text=version+tr('Чтобы она заработала, Kotel перезапустится и прервёт задачи, которые идут сейчас. Сами они не повторятся.');}
    else if(ask){title=tr('Не удалось проверить задачи');text=version+tr('Если задачи сейчас идут, перезапуск прервёт их. Сами они не повторятся.');}
    else if(restart.busy){title=tr('Обновляем Kotel');text=tr('Останавливаем старую версию и запускаем новую. Это займёт несколько секунд.');}
    else if(canRestart)text=tr('Приложение обновилось до версии ')+clientInfo.window_version+tr(', а в фоне работает ')+(clientInfo.client_version?tr('версия ')+clientInfo.client_version:tr('более ранняя версия'))+tr('. Пока она не перезапущена, Kotel не может работать. Задачи, история и устройства сохранятся.');
    else text=tr('В фоне работает более ранняя версия клиента. Закройте окно, выполните скопированную команду в Терминале и откройте окно снова.');
    $('restart-title').textContent=title;$('restart-text').textContent=text;
    const list=$('restart-tasks');list.replaceChildren();
    for(const t of ask?.tasks||[]){const row=el('div',undefined,'am-restart-task');row.append(el('span',(names[t.agent]||t.agent)+': '+t.title),el('span',minutes(t.started_at),'am-status-run'));list.append(row);}
    const others=ask?.known?ask.running-(ask.tasks||[]).length:0;
    if(others>0)list.append(el('p',tr('И ещё в других проектах: ')+others,'am-small am-muted'));
    list.hidden=!list.childElementCount;
    dialog.classList.toggle('am-restart-ask',!!ask);
    $('restart-error').textContent=restart.error;$('restart-error').hidden=!restart.error;
    const go=$('restart-go'),quit=$('restart-quit'),copy=$('restart-copy');
    // T-123: with tasks running the main button waits for them; cutting
    // them is the separate red button.
    const cut=$('restart-cut');
    go.hidden=!canRestart||!answering||(restart.busy&&!restart.wait)||(!!ask&&restart.wait);
    go.textContent=ask?tr('Дождаться и перезапустить'):tr('Перезапустить');go.disabled=restart.busy;
    cut.hidden=!ask||!canRestart||!answering;cut.disabled=restart.busy;
    cut.textContent=restart.wait?tr('Прервать сейчас'):tr('Прервать и перезапустить');
    quit.hidden=!restart.wait&&!canQuit;quit.disabled=restart.busy&&!restart.wait;
    quit.setAttribute('aria-label',restart.wait?tr('Закрыть'):tr('Закрыть окно'));
    quit.title=restart.wait?tr('Закрыть'):tr('Закрыть окно, оставив задачи в работе');
    copy.hidden=canRestart||!shutdownCommand();
    if(!dialog.open){dialog.showModal();(go.hidden?quit.hidden?copy:quit:go).focus();}
  }
  let windowNoticeKey='',windowNoticeState='',windowNoticeSequence=0;
  function setWindowNotice(title='',kind='info',detail='',action=null){
    if(paneHost)return;
    const state=JSON.stringify([title,kind,detail]);
    if(state===windowNoticeState)return;
    const old=notices.findIndex(n=>n.key===windowNoticeKey);
    if(old>=0){clearTimeout(notices[old].timer);notices.splice(old,1);}
    windowNoticeState=state;
    if(title){
      windowNoticeKey='window-'+noticeSince+'-'+(++windowNoticeSequence);
      addNotice(windowNoticeKey,kind,title,detail,action);
    }else if(old>=0)renderNotices();
  }
  function renderWindowNotice(){
    if(view?.pending_launch>0&&!view.tasks_enabled){
      setWindowNotice(tr('Задачи записаны, но этот клиент не запускает исполнителей: он запущен без разрешения --allow-tasks.'));
    }else if(view?.pending_launch>0&&view.paused){
      let resuming=false;
      setWindowNotice(tr('Обработка на паузе: новые задачи не запускаются.'),'info','',{
        label:tr('Продолжить'),
        run:async event=>{
          if(resuming)return;
          resuming=true;
          const button=event.currentTarget;
          button.disabled=true;
          try{await postAPI('/api/resume',{});showError(null);await refresh();}
          catch(error){showError(error);}
          finally{resuming=false;button.disabled=false;}
        },
      });
    }else setWindowNotice();
  }
  function render(){
    renderProjects();renderMachines();renderTaskList();renderThread();renderAgents();renderProjectPage();autoCheck();updateSetupWorkspace();
    $('connection').textContent=online?tr('Клиент доступен'):tr('Клиент недоступен');
  }
  let feedRequest=0,feedInFlight=null,localHistory=null,chatOpenFailure=null,openingChat=null;
  async function loadOlderLocalFeed(){
    let previous=feed;
    if(!previous?.history_before||localHistory?.matches(previous))return;
    const matches=current=>current?.task.id===previous.task.id&&
      current.history_before===previous.history_before&&current.history_version===previous.history_version;
    const stopLoading=showHistoryLoading(),request={matches};
    const boundaries=new Set();
    localHistory=request;
    try{
      while(previous.history_before){
        const before=previous.history_before;
        boundaries.add(before);
        const q=new URLSearchParams({id:previous.task.id,history:'1',version:previous.history_version,before});
        const page=await api('/api/task?'+q);
        if(localHistory!==request||historyScrollRoute()!==previous.task.id||!matches(feed)||
           (paneHost&&!embeddedChatVisible))return;
        if(page.history_state==='changed'||page.history_version!==previous.history_version){await loadFeed(true);return;}
        if(page.task?.id!==previous.task.id||!Array.isArray(page.items)||boundaries.has(page.history_before)){
          throw Error(tr('Предыдущие сообщения пока недоступны'));
        }
        const top=taskThread.scrollTop;
        feed={...page,items:[...page.items,...feed.items]};
        renderThread(true);
        // Plans, filtered events and work folded into an existing disclosure
        // can fill a page without giving the reader anything to scroll into.
        if(taskThread.scrollTop>top||top>historyLead)return;
        previous=feed;
      }
    }catch(error){
      if(localHistory===request&&historyScrollRoute()===previous.task.id&&matches(feed))showError(error);
    }finally{
      if(localHistory===request)localHistory=null;
      stopLoading();
    }
  }
  async function loadFeed(full=false){
    const request=++feedRequest;
    if(!selectedTask){feed=null;renderThread();return;}
    const id=selectedTask,name=project;
    const cached=recentTaskFeeds.get(id);
    const shown=feed?.task.id===id?feed:cached?.snapshot||null;
    const previous=full||shown?.provisional?null:shown;
    const q=new URLSearchParams({id});
    // A complete live transcript stays complete when its run finishes.
    // Page the archive when opening it, or when refreshing an existing page.
    const completeLiveFeed=!shown?.provisional&&shown?.items?.length&&!shown.history_version&&!shown.history_before;
    const row=selectedTaskRow();
    if(!completeLiveFeed&&(!row||finishedStates.includes(row.state))){
      q.set('history','1');
      if(previous?.history_version)q.set('version',previous.history_version);
    }else if(view?.change_watch)q.set('cursor',previous?.cursor||'');
    const read={request,project:name,id};
    feedInFlight=read;
    startWindowWatch();
    if(shown&&feed!==shown){feed=shown;renderThread();}
    try{
      const f=await api('/api/task?'+q);
      if(request!==feedRequest||(paneHost&&!embeddedChatVisible)||id!==selectedTask||name!==project)return;
      if(f?.task?.id!==id)throw Error('unexpected task transcript');
      if(f.history_state==='unchanged'&&previous){
        const current=feed?.task.id===id&&feed.history_version===f.history_version?feed:previous;
        f.items=current.items;f.history_before=current.history_before;
      }
      if(f.items!=null&&!Array.isArray(f.items))throw Error('invalid task transcript');
      f.items??=[];
      if(f.append_from){
        if(!previous||previous.items.length!==f.append_from){
          if(!full)return await loadFeed(true);
          throw Error('incomplete task transcript');
        }
        f.items=[...previous.items,...f.items];
      }
      chatOpenFailure=null;feed=f;renderThread();
      return true;
    }
    catch(_){
      if(request===feedRequest&&id===selectedTask&&name===project&&feedShown!==id&&(!paneHost||embeddedChatVisible)){
        showChatOpenFailure(()=>loadFeed(true));
      }
    }
    finally{if(feedInFlight===read)feedInFlight=null;}
    return false;
  }
  let refreshQueued=false,lastWindowRefresh=0;
  function syncStopSubmissions(tasks){
    for(const t of tasks||[]){
      const stopping=stopSubmissions.get(t.id);
      if(stopping&&stopping!=='sending'&&(t.remote?.cancel_state||!activeStates.includes(t.state)))stopSubmissions.delete(t.id);
    }
  }
  let windowWatch=null,watchRetryAt=0;
  function pollActiveFeed(){
    if(feedInFlight||document.hidden||tab!=='tasks'||(paneHost&&!embeddedChatVisible))return;
    if(windowWatch?.scope===windowWatchScope())return;
    if(feed?.task.id===selectedTask&&(feed.task.state==='running'||selectedTaskRow()?.state==='running'))loadFeed();
  }
  function windowWatchScope(){return new URLSearchParams({project,task:tab==='tasks'?selectedTask:''}).toString();}
  function startWindowWatch(){
    if(!view?.change_watch||Date.now()<watchRetryAt||(paneHost&&!embeddedChatVisible))return;
    const scope=windowWatchScope();
    if(windowWatch?.scope===scope)return;
    windowWatch?.controller.abort();
    const watch={scope,controller:new AbortController()};
    windowWatch=watch;
    watchWindow(watch);
  }
  async function watchWindow(watch){
    let current=null;
    try{
      while(windowWatch===watch&&windowWatchScope()===watch.scope){
        const q=new URLSearchParams(watch.scope);
        if(current){q.set('window',current.window);q.set('feed',current.feed);}
        const requestTimer=setTimeout(()=>watch.controller.abort(),16000);
        let next;
        try{next=await api('/api/window-changes?'+q,16000,watch.controller.signal);}
        finally{clearTimeout(requestTimer);}
        if(windowWatch!==watch||windowWatchScope()!==watch.scope)break;
        if(typeof next.window!=='string'||typeof next.feed!=='string')throw Error('invalid window revision');
        const task=selectedTaskRow();
        const changedFeed=q.get('task')&&(current?next.feed!==current.feed:task&&!finishedStates.includes(task.state));
        const changedWindow=!current||next.window!==current.window;
        if(changedFeed&&view?.project===project){
          const loaded=await loadFeed();
          if(loaded===false&&windowWatch===watch&&windowWatchScope()===watch.scope)throw Error('feed unavailable');
        }
        if(windowWatch!==watch||windowWatchScope()!==watch.scope)break;
        if(changedWindow&&await refresh(false)===false)throw Error('window unavailable');
        current=next;
      }
    }catch(_){
      if(windowWatch===watch)watchRetryAt=Date.now()+10000;
    }finally{
      if(windowWatch===watch){windowWatch=null;startWindowWatch();}
    }
  }
  async function refresh(pollFeed=!windowWatch){
    if(paneHost&&!embeddedChatVisible)return;
    if(refreshing){refreshQueued=true;return;}refreshing=true;
    const requestScope=taskWindowQuery();
    try{
      let v;
      const q=new URLSearchParams(requestScope);
      if(windowHistoryScope===requestScope&&view?.history_version)q.set('history_version',view.history_version);
      try{v=await api('/api/window?'+q);}
      catch(error){
        if(requestScope!==taskWindowQuery())return;
        if(!paneHost&&Date.now()-clientInfoAt>5000)loadClientInfo();
        online=false;
        offlineReason=error.name==='TimeoutError'||error.name==='TypeError'
          ?tr('Окно потеряло связь с программой Kotel. Закройте окно и откройте снова.')
          :error.message;
        if(paneLocation){
          if(!feedShown)showChatOpenFailure(refresh);
          else renderThread();
        }else{
          renderProjects();renderMachines();setWindowNotice(offlineReason,'bad');
          if(selectedTask&&!feedShown)showChatOpenFailure(refresh);
        }
        return false;
      }
      if(requestScope!==taskWindowQuery()||(paneHost&&!embeddedChatVisible))return;
      const cameOnline=!online;
      if(cameOnline)chatOpenFailure=null;
      online=true;lastWindowRefresh=Date.now();offlineReason='';if(!paneHost&&Date.now()-clientInfoAt>10000)loadClientInfo();
      // The first answer: learn the client's version before the start screen
      // goes, so an update starts without the old window showing.
      if(booting){if(!paneHost)await loadClientInfo();booting=false;renderBoot();}
      if(requestScope!==taskWindowQuery())return;
      if(!paneLocation&&!v.projects.some(p=>p.name===project))setProject(v.project||'');
      if(v.history_unchanged){
        const live=new Set(v.tasks.map(t=>t.id));
        v.tasks.push(...(view?.tasks||[]).filter(t=>finishedStates.includes(t.state)&&!t.keep_open&&!live.has(t.id)));
        if(view?.history_next)v.history_next=view.history_next;
        delete v.history_unchanged;
      }
      syncStopSubmissions(v.tasks);
      const previousScope=windowHistoryScope;
      windowHistoryScope=taskWindowQuery();
      const signature=JSON.stringify(v);
      if(signature!==viewSignature||(v.history_paged&&previousScope!==windowHistoryScope)){
        syncTaskHistory(v);
        if(splitProjects.length&&view?.project===passiveProject()&&auxActivity?.project!==view.project){
          auxActivity=view;
          auxTaskScope=previousScope===taskWindowQuery(view.project)?previousScope:'';
        }
        viewSignature=signature;view=v;noteWelcomeDone();
        const selectedInList=v.tasks.some(t=>t.id===selectedTask);
        // The start response and the sidebar snapshot can arrive in either order.
        if(submittedTask===selectedTask&&selectedInList)submittedTask='';
        if(!paneLocation&&!v.history_paged&&selectedTask&&selectedTask!==submittedTask&&!selectedInList){selectedTask='';feed=null;feedSignature='';}
        if(selectedShared&&!sharedSelection())selectedShared=null;
        // Choose the top task before drawing, so a project switch goes from
        // loading straight to the conversation without an empty pane between.
        if(!selectedTask&&!selectedShared&&tab==='tasks'&&v.project)openTopTask(true);
        if(paneLocation)renderThread();
        else{render();if(taskSidebarPreview)loadSidebarProjects();}
      }
      else if(cameOnline){if(paneLocation)renderThread();else renderMachines();}
      if(!paneLocation){updateOpenAgentLimits();applyTopTaskScope();if(cameOnline){taskEditRetryAt=0;readTaskEditNotices();}}
      // Nothing chosen yet (the first start, or the chosen task went away):
      // show the top task instead of an empty conversation.
      if(!selectedTask&&!selectedShared&&tab==='tasks'&&view?.project)openTopTask(true);
      if(tab==='tasks'&&selectedTask){
        const row=view?.tasks?.find(t=>t.id===selectedTask),current=feed?.task;
        const reading=feedInFlight?.request===feedRequest&&feedInFlight.project===project&&feedInFlight.id===selectedTask;
        if(!reading&&(feed?.provisional||current?.id!==selectedTask||pollFeed&&!finishedStates.includes(current.state)||row&&(row.state!==current.state||row.updated_at!==current.updated_at)))await loadFeed();
      }
      if(!paneLocation&&!setupLoaded)loadWindowSetup();
      startWindowWatch();
      renderWindowNotice();
    }catch(error){
      viewSignature='';
      setWindowNotice(tr('Окно не смогло показать данные: ').trimEnd(),'bad',error.message);
    }
    finally{refreshing=false;if(refreshQueued||requestScope!==taskWindowQuery()){refreshQueued=false;refresh();}}
  }
  let discovering=false;
  async function loadDiscovery(){
    if(discovering)return;discovering=true;
    const previous=new Map(Object.keys(names).map(provider=>[provider,JSON.stringify(agentPaths(provider))]));
    try{
      const d=await api('/api/discovery',8000);discovery=d.agents||[];discoveryLoaded=true;
      for(const provider of Object.keys(names)){
        const selection=agentPaths(provider);
        if(autoChecked&&selection.cli&&previous.get(provider)!==JSON.stringify(selection)){
          agentChecks.delete(provider);checkCard(provider,true);
        }
      }
      renderAgents();autoCheck();
    }catch(_){}finally{discovering=false;}
  }
  function show(next){
    if(next!=='tasks')sharedChat?.pending?.abort();
    if(next!=='tasks'||tab==='voice')composerDictation?.cancel();
    if(tab==='project'&&next!==tab){
      $('project-page-name').blur();
      flushProjectRules();
    }
    if(next==='tasks'&&tab!=='tasks')resetProjectSettings();
    tab=next;root.querySelectorAll('[data-screen]').forEach(n=>n.hidden=n.dataset.screen!==tab&&!(taskSidebarPreview&&n.dataset.screen==='tasks'));renderToasts();
    composerDictation?.sync();
    syncTaskPanes();
    root.querySelectorAll('[data-tab]').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.tab===tab)));
    if(taskSidebarPreview){
      const dialog=$('settings-dialog');
      const statistics=$('stats-dialog');
      if(tab!=='stats'&&statistics.open)statistics.close();
      if(tab==='tasks'||tab==='stats'){
        if(dialog.open)dialog.close();
        if(tab==='stats'&&!statistics.open)statistics.showModal();
      }else if(!dialog.open)dialog.showModal();
    }
    renderNotices();
    if(tab==='server')renderNetworkRoster();
    $('list-toggle').hidden=!view?.project||(!taskSidebarPreview&&tab!=='tasks');if(tab==='server'||tab==='settings')loadServer();if(tab==='project')renderProjectPage();if(tab==='stats')reloadStats();if(tab==='agents')renderAgents();$('screen-title').textContent={tasks:tr('Задачи'),settings:tr('Настройки программы'),agents:tr('Агенты'),voice:tr('Диктовка'),speech:tr('Озвучка'),notifications:tr('Уведомления'),project:tr('Проекты'),server:tr('Сеть'),stats:tr('Статистика')}[tab];startWindowWatch();
    if(tab==='voice')composerDictation?.refreshModels();
    if(tab==='speech')conversationAudio?.send('state');
    if(tab==='tasks'&&combinedTasks()){renderTaskList();loadProjectActivity();}
    if(tab==='tasks'&&setupPaneShown())renderThread();
  }


  // T-068: tokens spent by the tasks of this computer over a period. Only
  // tokens, no dollars (D-074). One hue for every bar: the bars show size,
  // not identity, and the names stand next to them.
  let statsPeriod=['day','week','month'].includes(recall('messenger-stats-period'))?recall('messenger-stats-period'):'week',stats=null,statsGen=0;
  const statsOrders=['recent','oldest','tokens','fewest','longest','shortest'];
  let statsSort=recall('messenger-stats-sort');
  if(!statsOrders.includes(statsSort))statsSort='recent';
  // T-201: one agent and one of its models; the model is not remembered.
  let statsAgent=Object.hasOwn(names,recall('messenger-stats-agent'))?recall('messenger-stats-agent'):'',statsModel='';
  const periodWords={day:tr('сегодня'),week:tr('за 7 дней'),month:tr('за 30 дней')};
  function tasksWord(n){const a=n%10,b=n%100;if(amLang==='en')return n+(n===1?' task':' tasks');return n+' '+(a===1&&b!==11?'задача':a>=2&&a<=4&&(b<12||b>14)?'задачи':'задач');}
  function tokensWord(n){const a=n%10,b=n%100;if(amLang==='en')return n===1?'token':'tokens';return a===1&&b!==11?'токен':a>=2&&a<=4&&(b<12||b>14)?'токена':'токенов';}
  function tokensFull(n){return n.toLocaleString(amLocale)+' '+tokensWord(n);}
  function statsDuration(ms){
    const seconds=Math.floor(ms/1000);
    if(seconds<1)return '<1'+tr(' с');
    if(seconds<60)return seconds+tr(' с');
    const m=Math.floor(seconds/60),h=Math.floor(m/60);
    if(!h)return m+tr(' мин');
    return h+tr(' ч')+(m%60?' '+m%60+tr(' мин'):'');
  }
  let statsProject='';
  let statsComputer='';
  const statsProjects=()=>view?.projects||[];
  function statisticsComputer(){return taskSidebarPreview?statsComputer:computerFilter;}
  function statsProjectScope(){
    if(taskSidebarPreview){
      const names=statsProjects().map(entry=>entry.name);
      if(names.includes(statsProject))return {project:statsProject};
      return names.length>1?{projects:names}:{project:names[0]||''};
    }
    if(splitProjects.length&&!statsProject)return {projects:splitProjects};
    return {project:statsProject||project};
  }
  function updateStatsProjectScope(before){
    if(JSON.stringify(before)===JSON.stringify(statsProjectScope()))return false;
    if(!project)stats=null;
    statsModel='';statsGen++;
    if(tab==='stats')reloadStats();
    return true;
  }
  function setProject(name,computer){
    if(project===name)return;
    const before=statsProjectScope();
    const oldComputer=computerFilter;
    if(project&&oldComputer)projectComputers.set(project,oldComputer);
    else projectComputers.delete(project);
    computerFilter=computer??projectComputers.get(name)??'';
    $('agent-filter').value='';
    project=name;
    if(tab==='stats'&&computer!==undefined&&splitProjects.includes(name))statsProject=name;
    if(!updateStatsProjectScope(before)&&tab==='stats'&&computerFilter!==oldComputer)reloadStats();
  }
  function statsFilters(){
    return {...statsProjectScope(),period:statsPeriod,computer:statisticsComputer(),agent:statsAgent,model:statsModel};
  }
  function statsQuery(filters){
    const {projects=[],...rest}=filters,query=new URLSearchParams(rest);
    for(const name of projects)query.append('projects',name);
    return query;
  }
  function matchesStatsProject(result,filters){
    return filters.projects?JSON.stringify(result.projects)===JSON.stringify(filters.projects):result.project===filters.project;
  }
  let statsExporting=false;
  async function exportStats(){
    if(!project||statsExporting)return;
    statsExporting=true;$('stats-export').disabled=true;
    const status=$('stats-export-status');
    status.textContent=tr('Сохраняем…');
    try{
      const {result}=await postAPI('/api/usage-export',statsFilters(),25000);
      status.textContent=tasksWord(result.tasks)+'. '+tr('Файл сохранён: ')+result.path;
    }catch(error){status.textContent=error.message;}
    finally{statsExporting=false;$('stats-export').disabled=!project;}
  }
  async function loadStats(){
    const gen=++statsGen;
    const filters=statsFilters();
    if(!filters.project&&!filters.projects)return;
    try{
      const s=await api('/api/usage-stats?'+statsQuery(filters),8000);
      if(gen!==statsGen)return;
      if(!matchesStatsProject(s,filters)){stats=null;statsPending=false;renderStats();throw Error(tr('Фильтр не применён: обновите фоновый клиент.'));}
      s.forComputer=filters.computer;s.forPeriod=filters.period;stats=s;statsPending=false;renderStats();
    }
    catch(error){
      if(gen!==statsGen)return;
      if(stats&&!matchesStatsProject(stats,filters))stats=null;
      statsPending=false;renderStats();
      $('stats-total-title').textContent=tr('Статистика недоступна');$('stats-total-note').textContent=error.message;
    }
  }
  // A new period, filter, computer or project keeps the shown numbers until
  // the new ones arrive, so the blocks do not collapse and grow again.
  let statsPending=false;
  function reloadStats(){
    const scope=statsProjectScope();
    statsPending=!!(scope.project||scope.projects);
    renderStats();loadStats();
  }
  function setStatsBusy(){
    const screen=root.querySelector('[data-screen="stats"]');
    if(statsPending)screen.setAttribute('aria-busy','true');else screen.removeAttribute('aria-busy');
  }
  function statsBars(box,groups,total,agents){
    box.replaceChildren();
    if(!groups.length){box.append(el('p',tr('Пока пусто'),'am-small am-muted'));return;}
    for(const g of groups){
      const row=el('div',undefined,'am-stats-row');
      const name=el('span',agents?(names[g.key]||g.key):(g.name||tr('Без имени')),'am-stats-name');
      if(g.this)name.append(el('span',tr(' (этот)'),'am-muted'));
      const bar=el('span',undefined,'am-stats-bar');const fill=el('span');fill.style.width=(total?Math.max(2,100*g.tokens/total):0)+'%';bar.append(fill);
      row.append(name,el('span',tokensText(g.tokens),'am-stats-value'),bar,el('span',tasksWord(g.tasks),'am-small am-muted am-stats-tasks'));
      row.title=usageLong(g);box.append(row);
    }
  }
  function statsDay(day){const d=new Date(day+'T12:00:00');return isNaN(d.getTime())?day:d.toLocaleDateString(amLocale,{day:'numeric',month:'short'});}
  function statsDays(box,days){
    box.replaceChildren();box.hidden=days.length<2;if(box.hidden)return;
    const max=Math.max(1,...days.map(d=>d.tokens));
    const plot=el('div',undefined,'am-stats-plot');plot.setAttribute('role','img');
    plot.setAttribute('aria-label',tr('Токены по дням, наибольшее за день ')+tokensText(max));
    const tip=el('div','','am-stats-tip');tip.hidden=true;
    for(const d of days){
      const col=el('button',undefined,'am-stats-col');col.type='button';
      const text=statsDay(d.day)+': '+(d.tokens?tokensFull(d.tokens)+', '+tasksWord(d.tasks):tr('нет задач'));
      col.setAttribute('aria-label',text);
      const bar=el('span');bar.style.height=(d.tokens?Math.max(2,100*d.tokens/max):0)+'%';col.append(bar);
      const showTip=()=>{tip.textContent=text;tip.hidden=false;const c=col.offsetLeft+col.offsetWidth/2,w=tip.offsetWidth;tip.style.left=Math.min(Math.max(0,c-w/2),plot.clientWidth-w)+'px';};
      col.addEventListener('mouseenter',showTip);col.addEventListener('focus',showTip);
      col.addEventListener('mouseleave',()=>tip.hidden=true);col.addEventListener('blur',()=>tip.hidden=true);
      plot.append(col);
    }
    plot.append(tip);
    const axis=el('div',undefined,'am-stats-axis am-small am-muted');
    axis.append(el('span',statsDay(days[0].day)),el('span',tr('до ')+tokensText(max)+tr(' в день')),el('span',statsDay(days[days.length-1].day)));
    box.append(plot,axis);
  }
  function renderStats(){
    $('stats-export').disabled=!project||statsExporting;
    root.querySelectorAll('[data-period]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.period===statsPeriod)));
    // The card follows the numbers on screen, not the filter still loading.
    $('stats-computers-card').hidden=stats?!!stats.forComputer:!!statisticsComputer();
    setStatsBusy();
    const projects=taskSidebarPreview?statsProjects().map(entry=>entry.name):splitProjects;
    const projectChoice=projects.includes(statsProject)?statsProject:'';
    $('stats-project-filter').hidden=taskSidebarPreview?false:!splitProjects.length;
    const allProjectsLabel=taskSidebarPreview?tr('Все проекты'):tr('Выбранные проекты');
    projectOptions($('stats-project'),[['',allProjectsLabel],...projects.map(name=>[name,projectTitle(name)])],projectChoice);
    $('stats-computer-filter').hidden=!taskSidebarPreview;
    if(taskSidebarPreview){
      const computers=[['',tr('Все компьютеры')],...computerOptions()];
      if(statsComputer&&!computers.some(([id])=>id===statsComputer))computers.push([statsComputer,computerName(statsComputer)||statsComputer]);
      projectOptions($('stats-computer'),computers,statsComputer);
    }
    const statsNote=projects.length>1&&!projectChoice?
      tr('Учитываются задачи выбранных проектов, известные этому компьютеру. Задача попадает в день, когда закончилась.'):
      tr('Учитываются задачи выбранного проекта, известные этому компьютеру. Задача попадает в день, когда закончилась.');
    const changingProjects=!!stats&&!matchesStatsProject(stats,statsProjectScope());
    $('stats-foot').textContent=project?(changingProjects?tr('Загрузка статистики…'):statsNote):'';
    $('stats-top').inert=changingProjects;
    $('stats-agent').value=statsAgent;
    root.querySelectorAll('[data-stats-sort]').forEach(b=>{
      const down=b.dataset.statsSort===statsSort,up=b.dataset.statsReverse===statsSort;
      if(down||up)b.closest('th').setAttribute('aria-sort',down?'descending':'ascending');
      else b.closest('th').removeAttribute('aria-sort');
      b.querySelector('span').textContent=down?'↓':up?'↑':'';
    });
    // Rebuilt only when the list changed: a rebuild closes an open menu (T-192).
    const models=[['',tr('Все модели')],...(stats?.models||[]).map(m=>[m.key,modelName(m.key)])];
    if(statsModel&&!models.some(([v])=>v===statsModel))models.push([statsModel,modelName(statsModel)]);
    const select=$('stats-model');
    if(select.options.length!==models.length||models.some(([v,l],i)=>select.options[i].value!==v||select.options[i].textContent!==l))select.replaceChildren(...models.map(([v,l])=>{const o=el('option',l);o.value=v;return o;}));
    select.value=statsModel;
    syncSelects();
    if(!stats){
      $('stats-total-title').textContent=statsPending?tr('Загрузка статистики…'):tr('Выберите проект, чтобы увидеть статистику.');
      $('stats-total-note').textContent='';
      const days=$('stats-days');
      days.replaceChildren();
      days.hidden=!statsPending||statsPeriod==='day';
      if(statsPending){
        $('stats-agents').replaceChildren();
        $('stats-computers').replaceChildren();
      }else{
        statsBars($('stats-agents'),[],0,true);
        statsBars($('stats-computers'),[],0);
      }
      $('stats-top').replaceChildren();
      return;
    }
    // An older background client counts everything; say so.
    const unfiltered=!statsPending&&((stats.agent||'')!==statsAgent||(stats.model||'')!==statsModel);
    if(unfiltered)$('stats-foot').textContent=tr('Фильтр не применён: обновите фоновый клиент.');
    const t=stats.total;
    const shownPeriod=stats.forPeriod;
    $('stats-total-title').textContent=t.tasks?tokensFull(t.tokens)+' '+periodWords[shownPeriod]:tr('Нет задач с расходом ')+periodWords[shownPeriod];
    $('stats-total-note').textContent=t.tasks?tasksWord(t.tasks)+tr(', на входе ')+t.input_tokens.toLocaleString(amLocale)+(t.cached_tokens?tr(' (из кэша ')+t.cached_tokens.toLocaleString(amLocale)+')':'')+tr(', на выходе ')+t.output_tokens.toLocaleString(amLocale):tr('Агент сообщает расход, когда задача заканчивается.');
    statsDays($('stats-days'),shownPeriod==='day'?[]:stats.days);
    statsBars($('stats-agents'),stats.agents,t.tokens,true);
    statsBars($('stats-computers'),stats.computers,t.tokens);
    const list=statsSort==='recent'?(stats.recent||[]):statsSort==='tokens'?(stats.top||[]):stats.ranked?.[statsSort];
    const top=$('stats-top');top.replaceChildren();
    if(!list?.length){
      const empty=el('td',list?tr('Пока пусто'):tr('Обновите фоновый клиент, чтобы использовать эту сортировку.'),'am-small am-muted');
      empty.colSpan=4;
      const row=el('tr');row.append(empty);top.append(row);return;
    }
    for(const task of list){
      const row=el('tr',undefined,'am-stats-task');
      const words=el('button',undefined,'am-stats-task-text');words.type='button';
      const date=new Date(task.at);
      const when=el('td',undefined,'am-small am-muted');
      if(!Number.isNaN(date.getTime())){
        const stamp=el('time',date.toLocaleDateString(amLocale,{day:'numeric',month:'short'})+' '+clock(task.at));
        stamp.dateTime=task.at;when.append(stamp);
      }
      const detail=[task.project&&projectTitle(task.project),shortNames[task.agent]||task.agent,task.model&&modelName(task.model),task.computer&&tr('на ')+task.computer].filter(Boolean).join(' ');
      words.append(el('span',task.title||tr('Без названия'),'am-stats-task-title'),el('span',detail,'am-small am-muted'));
      const titleCell=el('td');titleCell.append(words);
      const duration=el('td','—','am-stats-value am-muted');
      duration.title=tr('Длительность неизвестна');
      if(Number.isFinite(task.duration_ms)){
        duration.textContent=(task.duration_estimated?'≈ ':'')+statsDuration(task.duration_ms);
        duration.title=task.duration_estimated?tr('Примерное время от первого действия до завершения задачи'):tr('От первого запуска до завершения');
      }
      const tokens=el('td',task.usage_missing?'—':tokensText(task.tokens),'am-stats-value');
      row.append(when,titleCell,duration,tokens);
      if(!task.usage_missing&&typeof task.input_tokens==='number')tokens.title=usageLong(task);
      row.addEventListener('click',()=>{
        if(focusTaskWindow(task.id))return;
        if(paneBoard){
          show('tasks');
          switchActivePane({...task,title:task.title||tr('Без названия')},task.project||project);
          return;
        }
        if(task.project&&task.project!==project&&(taskSidebarPreview
          ?statsProjects().some(entry=>entry.name===task.project):splitProjects.includes(task.project))){
          show('tasks');selectProject(task.project,task.id);return;
        }
        if(draftOpen)closeTaskDraft();
        taskWorkspaceCleared=false;
        selectedTask=task.id;selectedShared=null;feed=null;feedSignature='';show('tasks');renderThread();refresh();
      });
      top.append(row);
    }
  }
  $('stats-project').addEventListener('change',()=>{
    const before=statsProjectScope();
    statsProject=$('stats-project').value;updateStatsProjectScope(before);
  });
  $('stats-computer').addEventListener('change',()=>{statsComputer=$('stats-computer').value;statsModel='';reloadStats();});
  $('stats-agent').addEventListener('change',()=>{statsAgent=$('stats-agent').value;remember('messenger-stats-agent',statsAgent);statsModel='';reloadStats();});
  $('stats-model').addEventListener('change',()=>{statsModel=$('stats-model').value;reloadStats();});
  $('stats-export').addEventListener('click',exportStats);
  root.querySelectorAll('[data-stats-sort]').forEach(b=>b.addEventListener('click',()=>{
    statsSort=statsSort===b.dataset.statsSort?b.dataset.statsReverse:b.dataset.statsSort;
    remember('messenger-stats-sort',statsSort);renderStats();
  }));
  root.querySelectorAll('[data-period]').forEach(b=>b.addEventListener('click',()=>{statsPeriod=b.dataset.period;remember('messenger-stats-period',statsPeriod);reloadStats();}));

  // Server tab: the broker hosted by this client and this computer's
  // connection to a broker. Messages stay next to the section they belong to.
  let server=null,serverBusy=false,serverGen=0,serverPolling=null,serverEdited=false,nameFilled=false,invitation=null,inviteTimer=0,revokeAsk='',revokeTimer=0;
  const notes={host:null,member:null,accept:null},noteTimers={};
  function teamPeers(){
    return [...(server?.team?.peers||[])].sort((a,b)=>a.network.localeCompare(b.network)||a.name.localeCompare(b.name));
  }
  function teamOnline(p){return server?.team?.reachable&&Date.now()/1000-p.seen<=60;}
  let networkNameEdit=null;
  let editingGrant=false,grantRevision='',grantOwner='',requestedTeamTask=null;
  function installedVersionLabel(version){
    return version&&version!=='dev'?'v'+version.replace(/^v/,''):tr('Не определена');
  }
  let localInstalledVersion='';
  function networkComputerRow(device,name,available,host,version,update){
    const row=el('tr'),cell=el('td'),identity=el('div',undefined,'am-network-roster-name'),label=el('span',name);
    if(host)label.append(el('span',', '+tr('сервер'),'am-muted'));
    identity.append(machinePresence(available),label);
    cell.append(identity);
    const versionCell=el('td',undefined,'am-small am-muted'),versionGroup=el('div',undefined,'am-version-row am-network-roster-version');
    const action=el('span',undefined,'am-network-roster-action');
    if(update)action.append(update);
    versionGroup.append(action,el('span',installedVersionLabel(version)));
    versionCell.append(versionGroup);
    row.append(cell,versionCell,el('td',available?tr('В сети'):tr('Не в сети'),'am-small '+(available?'am-status-good':'am-muted')));
    row.dataset.device=device;
    return row;
  }
  function networkCheckAvailable(){
    const host=server?.host;
    if(host?.running)return (host.scope==='lan'||host.scope==='internet')&&!!host.addresses?.length;
    return !!(server?.member?.connected&&server.member.reachable);
  }
  function renderNetworkRoster(){
    if(!server||tab!=='server')return;
    const localHost=server.host.running&&server.host.scope!=='local';
    const roster=$('team-local-roster'),nextRoster=roster.cloneNode(false);
    const installedHere=localInstalledVersion||clientInfo?.window_version;
    const localOffer=localUpdateAvailable(knownUpdate);
    nextRoster.append(networkComputerRow('local',view?.computer_name||tr('Этот компьютер'),online,localHost,installedHere,
      localOffer?rosterUpdateButton(checkedLocalUpdate,startCheckedLocalUpdate):null),
      ...(server.peers||[]).map(p=>{
        const installed=peerInstalledVersion(p);
        return networkComputerRow(p.id,p.name||p.id,peerConnected(p),p.host,installed,peerUpdateButton(p,installed));
      }));
    if(roster.isEqualNode(nextRoster))return;
    const active=document.activeElement,focused=roster.contains(active)?active.closest('tr'):null;
    roster.replaceChildren(...nextRoster.children);
    if(focused)roster.querySelector('[data-device="'+CSS.escape(focused.dataset.device)+'"] button')?.focus({preventScroll:true});
  }
  function renderTeamSettings(){
    const team=server.team||{},peers=teamPeers(),paired=server.member.connected;
    const setup=paired?(server.paired_team||{}):team,grant=setup.grant;
    const owner=paired?server.member.broker_id+'/'+server.member.device_id:'local';
    if(grantOwner!==owner){editingGrant=false;grantOwner=owner;}
    const local=$('team-local-name'),policy=$('team-policy');
    local.disabled=serverBusy;
    local.readOnly=paired&&(!setup.can_rename||!!setup.problem);
    local.title=paired&&setup.network&&!setup.can_rename?tr('Обновите Kotel на сервере сети, чтобы менять название с этого компьютера.'):'';
    if(networkNameEdit?.owner!==owner)networkNameEdit=null;
    local.placeholder=paired?tr('Название недоступно'):'';
    if(!networkNameEdit||local.readOnly)local.value=paired?(setup.network||''):(grant?.network||view?.computer_name||'');
    if(!editingGrant){
      grantRevision=(paired?grant?.revision:setup.revision)||'';
      policy.value=grant?.policy||(paired?'':'deny');
    }
    policy.disabled=serverBusy||!!setup.leaving||!setup.name||(paired&&!grant);
    const legacy=!!grant?.project&&policy.value!=='deny'&&!editingGrant;
    const note=$('team-grant-note');
    note.hidden=!policy.value||policy.value==='deny';
    note.textContent=legacy?tr('Сохранено разрешение для проекта «')+grant.project+'».':tr('Для всех проектов с рабочей копией в вашей сети.');
    $('team-legacy-grant').hidden=!legacy;
    const shared=$('team-shared'),connected=!!setup.name;
    const pairedStatus=$('team-paired-status');
    let pairedText='';
    if(paired){
      if(!server.paired_team)pairedText=tr('Проверяем команду на сервере сети…');
      else if(setup.problem)pairedText=tr(setup.problem);
      else if(!connected)pairedText=tr('Для настройки разрешений подключите сеть к команде.');
      else if(!setup.membership&&!setup.leaving)pairedText=tr('Обновите Kotel на сервере сети, чтобы отключить сеть от команды.');
      else if(!grant&&!setup.leaving)pairedText=tr('Обновите Kotel на сервере сети, чтобы менять разрешения команды.');
    }
    pairedStatus.hidden=!pairedText;
    pairedStatus.textContent=pairedText;
    const requirement=$('team-create-requirement');
    let requirementText='';
    if(!paired&&!server.host.running){
      requirementText=tr('Чтобы создать команду, запустите сервер в разделе «Моя сеть» → «Свой сервер».');
    }else if(paired&&server.paired_team&&!setup.problem&&!setup.can_create){
      requirementText=tr('У сервера вашей сети пока нет адреса для приглашений.');
    }else if(!paired&&!server.host.addresses.length){
      requirementText=tr('У сервера сети пока нет адреса для приглашений. Проверьте настройки в разделе «Моя сеть» → «Свой сервер».');
    }
    requirement.hidden=!requirementText;
    if(requirement.textContent!==requirementText)requirement.textContent=requirementText;
    $('team-join-form').hidden=connected;$('team-create-form').hidden=connected;
    $('team-joined').hidden=!connected;$('team-gateway-ready').hidden=!connected;
    $('team-connected-settings').hidden=!connected||setup.leaving||paired;
    shared.querySelector('[data-team-connected-name]').textContent=setup.name||'';
    shared.querySelector('[data-team-gateway]').textContent=setup.gateway||'';
    shared.querySelector('[data-team-member-gateway]').textContent=setup.gateway||'';
    const teamConnected=paired?connected&&!setup.problem&&!setup.leaving:!!team.reachable;
    const teamStatus=$('team-link-status');
    teamStatus.textContent=teamConnected?tr('Подключено'):tr('Нет связи');
    teamStatus.classList.toggle('am-good',teamConnected);
    teamStatus.title=setup.problem||'';
    const leave=shared.querySelector('[data-team-open=leave]');
    leave.hidden=!!setup.leaving;
    $('team-transfer-status').hidden=!setup.leaving;
    const since=shared.querySelector('[data-team-since]');
    since.dateTime=setup.since||'';since.textContent=setup.since?connectionTimestamp(setup.since):'';
    const link=$('team-share'),invitation=setup.invitation||'';
    if(link.textContent!==invitation){
      link.textContent=invitation;
      delete teamCopy.dataset.copied;
      teamCopyStatus.textContent='';
    }
    $('team-join-link').hidden=!invitation;$('team-gateway-member').hidden=!!invitation;
    const roster=$('team-roster'),groups=new Map();
    for(const peer of peers){
      let group=groups.get(peer.network);
      if(!group){
        group=el('tbody');
        const heading=el('tr'),name=el('th',peer.network,'am-muted');
        name.scope='rowgroup';name.colSpan=3;
        heading.append(name);group.append(heading);
        groups.set(peer.network,group);
      }
      group.append(networkComputerRow(peer.id,peer.name,teamOnline(peer),false,peer.version));
    }
    roster.replaceChildren(roster.tHead,...groups.values());
    roster.hidden=!groups.size;$('team-roster-empty').hidden=!!groups.size;
    const r=team.requests?.[0],dialog=$('team-request');
    if(!r){if(dialog.open)dialog.close();requestedTeamTask=null;}
    else if(!dialog.open&&!serverBusy){
      requestedTeamTask=r;
      const source=peers.find(p=>p.id===r.from);
      $('team-request-source').textContent=(source?.network||r.from)+' / '+r.frame.project;
      $('team-request-text').textContent=r.frame.text;
      dialog.returnValue='';dialog.showModal();
    }
  }
  async function teamAction(fields){
    if(serverBusy)return false;
    if(server?.member.connected&&(fields.action==='team-create'||fields.action==='team-join')){
      fields={...fields,broker:server.member.broker_id,device:server.member.device_id};
    }
    serverBusy=true;serverGen++;$('team-status').textContent='';
    renderServer();
    try{
      const answer=await postAPI('/api/server-action',fields,28000);
      server=answer.result;editingGrant=false;return true;
    }catch(error){if(fields.action==='team-paired-policy'||fields.action==='team-policy')editingGrant=false;$('team-status').textContent=tr(error.message);return false;}
    finally{serverBusy=false;serverGen++;renderServer();if(draftOpen)renderTaskDraft();}
  }
  function saveTeamGrant(){
    if(server?.member.connected){
      if(!grantRevision||!server.paired_team?.grant)return;
      return teamAction({action:'team-paired-policy',revision:grantRevision,broker:server.member.broker_id,device:server.member.device_id,
        source:'*',scope:$('team-policy').value});
    }
    return teamAction({action:'team-policy',revision:grantRevision,scope:$('team-policy').value,
      device:'*'});
  }
  for(const list of root.querySelectorAll('[data-team-tabs]')){
    const buttons=[...list.querySelectorAll('[role=tab]')];
    for(const [index,button] of buttons.entries()){
      button.onclick=()=>{
        list.style.setProperty('--am-selected-segment',index);
        buttons.forEach((other,i)=>{
          const active=i===index;
          other.setAttribute('aria-selected',String(active));other.tabIndex=active?0:-1;
          $(other.getAttribute('aria-controls')).hidden=!active;
        });
        if(button.id==='team-tab-shared'&&server?.member.connected)void loadServer();
      };
      button.onkeydown=event=>{
        const keys={ArrowLeft:(index+buttons.length-1)%buttons.length,ArrowRight:(index+1)%buttons.length,Home:0,End:buttons.length-1};
        if(Object.hasOwn(keys,event.key)){event.preventDefault();buttons[keys[event.key]].click();buttons[keys[event.key]].focus();}
      };
    }
  }
  $('team-policy').onchange=()=>{
    editingGrant=true;renderTeamSettings();
    saveTeamGrant();
  };
  $('team-grant-save').onclick=saveTeamGrant;
  const networkNameField=$('team-local-name');
  networkNameField.onfocus=()=>{
    if(!server||networkNameField.readOnly)return;
    const member=server.member;
    networkNameEdit={owner:grantOwner,previous_name:networkNameField.value,
      broker:member.connected?member.broker_id:'',device:member.connected?member.device_id:''};
  };
  networkNameField.onchange=()=>{
    if(!networkNameEdit||networkNameField.readOnly)return;
    const {previous_name,broker,device}=networkNameEdit;
    teamAction({action:'team-rename-network',name:networkNameField.value,previous_name,broker,device});
  };
  networkNameField.onblur=()=>{networkNameEdit=null;};
  const teamCreate=$('team-create-form'),teamJoin=$('team-join-form');
  teamCreate.onsubmit=async event=>{
    event.preventDefault();
    if(await teamAction({action:'team-create',name:teamCreate.elements.team.value})){
      teamCreate.reset();teamCopy.focus({preventScroll:true});
    }
  };
  teamJoin.oninput=()=>{
    const preview=teamJoin.querySelector('[data-team-invite-preview]');
    let name='';
    try{
      const u=new URL(teamJoin.elements.invitation.value.trim());
      if(u.protocol==='https:'&&u.pathname==='/invite'){
        const bytes=Uint8Array.from(atob(u.hash.slice(1).replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
        const parts=JSON.parse(new TextDecoder().decode(bytes));
        if(Array.isArray(parts)&&typeof parts[3]==='string')name=parts[3];
      }
    }catch{}
    preview.hidden=!name;preview.textContent=name?tr('Подключиться к команде')+' «'+name+'»?':'';
  };
  teamJoin.onsubmit=async event=>{
    event.preventDefault();
    if(await teamAction({action:'team-join',code:teamJoin.elements.invitation.value})){teamJoin.reset();teamJoin.oninput();}
  };
  const teamCopy=root.querySelector('[data-team-copy]');
  const teamCopyStatus=root.querySelector('[data-team-copy-status]');
  teamCopy.onclick=async()=>{
    const link=$('team-share'),invitation=link.textContent;
    try{
      await navigator.clipboard.writeText(invitation);
      if(link.textContent!==invitation)return;
      teamCopy.dataset.copied='';teamCopyStatus.textContent='';
    }catch{
      if(link.textContent!==invitation)return;
      const range=document.createRange();range.selectNodeContents(link);
      const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
      delete teamCopy.dataset.copied;
      teamCopyStatus.textContent=tr('Ссылка выделена. Скопируйте её вручную.');
    }
  };
  root.querySelector('[data-team-open=leave]').onclick=()=>{
    const fields=server.member.connected
      ? {action:'team-paired-leave',broker:server.member.broker_id,device:server.member.device_id,revision:server.paired_team.membership}
      : {action:'team-leave',revision:server.team.revision.split('/')[0]};
    askConfirm(tr('Отключить всю сеть от команды?'),tr('Остальные сети смогут продолжить работу. Перед выходом дождитесь результатов своих активных командных задач.'),tr('Отключить'),async()=>{
      if(!await teamAction(fields))throw Error($('team-status').textContent||tr('Сервер занят.'));
      delete teamCopy.dataset.copied;
    });
  };
  root.append($('team-request'));
  $('team-request').onclose=async()=>{
    const req=requestedTeamTask;requestedTeamTask=null;
    if(req&&server?.team?.requests?.some(r=>r.from===req.from&&r.frame.task===req.frame.task)){
      await teamAction({action:'team-decide',device:req.from,request_id:req.frame.task,on:$('team-request').returnValue==='allow'});
    }
  };
  function connectionTimestamp(at){
    const date=new Date(at);
    if(!at||Number.isNaN(date.getTime()))return '';
    const day=amLocale==='ru-RU'
      ? date.toLocaleDateString(amLocale,{day:'numeric',month:'long'})+' '+date.getFullYear()+tr(' года')
      : date.toLocaleDateString(amLocale,{day:'numeric',month:'long',year:'numeric'});
    return day+', '+date.toLocaleTimeString(amLocale,{hour:'2-digit',minute:'2-digit'});
  }
  function stamp(at){const d=new Date(at);return isNaN(d.getTime())?'':d.toLocaleString(amLocale,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});}
  function capital(text){return text?text[0].toUpperCase()+text.slice(1):'';}
  // A status reads like the agents' status: a dot and plain text. state is
  // 'good' (green), 'bad' (red) or '' (a hollow grey dot).
  function badge(node,text,state){node.textContent=text;node.classList.toggle('am-good',state==='good');node.classList.toggle('am-bad',state==='bad');}
  // One button starts or stops the server; its settings are locked while it
  // runs. Both buttons share one grid cell, so the row never changes width.
  function swap(on,off,state){for(const [b,shown] of [[on,state],[off,!state]]){b.setAttribute('aria-hidden',String(!shown));b.tabIndex=shown?0:-1;}}
  function renderHostToggle(){
    if(!server)return;const running=server.host.running;
    swap($('host-disable'),$('host-enable'),running);
    $('host-scope').disabled=running;$('host-port').disabled=running;$('host-public').disabled=running;
    $('host-public-box').hidden=$('host-scope').value!=='internet';
    const accept=!!server.accept;$('accept-toggle').setAttribute('aria-checked',String(accept));
    $('log-share-toggle').setAttribute('aria-checked',String(!!server.log_share));
  }
  // Automatic updates are set here only, by the owner, on each computer
  // (T-277): no coordinator or other computer can turn them on.
  let autoUpdateBusy=false;
  function renderAutoUpdate(){
    $('auto-update-row').hidden=!server?.auto_update_supported;
    $('auto-update-toggle').setAttribute('aria-checked',String(!!server?.auto_update));
    $('auto-update-toggle').disabled=autoUpdateBusy;
  }
  async function toggleAutoUpdate(){
    if(!server||autoUpdateBusy)return;
    const on=!server.auto_update;autoUpdateBusy=true;serverGen++;$('auto-update-status').textContent='';renderAutoUpdate();
    try{const answer=await postAPI('/api/server-action',{action:'auto_update',on},28000);server=answer.result;renderServer();}
    catch(error){$('auto-update-status').textContent=capital(error.message);}
    finally{autoUpdateBusy=false;serverGen++;renderAutoUpdate();}
  }
  function loadServer(){
    if(serverBusy)return Promise.resolve(false);
    if(!serverPolling)serverPolling=refreshServer().finally(()=>{serverPolling=null;});
    return serverPolling;
  }
  async function refreshServer(){
    const gen=serverGen;
    const cancelAttempts=[...updateCancelAttempts];
    const pairedSetup=server?.member.connected&&$('team-shared').getClientRects().length>0;
    try{
      const next=pairedSetup?await api('/api/server?team=1',20000):await api('/api/server');
      if(gen===serverGen&&!serverBusy){
        const sharedRuns=()=>JSON.stringify([view,taskListView(passiveProject())].flatMap(snapshot=>(snapshot?.shared||[]).flatMap(p=>p.tasks.filter(t=>(!t.started_at||t.pending_launch||!peerFresh(p))&&sharedWorkerRunning(t)).map(t=>t.id))));
        const previous=sharedRuns(),previousPeers=welcomePeerCount(),wasHosting=!!server?.host?.running;
        server=next;
        if(selectedTaskRow())answerControls();
        forEachPaneWindow(child=>child.messengerPaneServerChanged?.());
        updateOpenAgentLimits();
        if(draftOpen)renderTaskDraft();
        else if(tab==='tasks'&&setupPaneShown()&&(previousPeers!==welcomePeerCount()||wasHosting!==!!next.host?.running||
          taskSidebarPreview&&view?.project&&canDraftTask(sidebarProject||project)))renderThread();
        // This snapshot started after the submission returned. Trust the
        // durable queue from here, regardless of the submission's reply.
        for(const [key,state] of cancelAttempts){
          if(state!=='sending'&&updateCancelAttempts.get(key)===state&&(next.update_cancellations||state==='unknown'))updateCancelAttempts.delete(key);
        }
        renderServer();
        if(previous!==sharedRuns()){
          renderTaskList();
          if(selectedShared)renderThread();
        }
        return true;
      }
    }
    catch(error){
      if(gen===serverGen&&!serverBusy){
        if(pairedSetup){server.paired_team={problem:error.message};renderServer();}
        $('host-state').textContent=error.message;$('member-state').textContent='';
      }
    }
    return false;
  }
  // A note is the owner's last action result in a section. A success fades;
  // an error stays until the section's state changes or the next action.
  function note(section,text,bad,fade){
    clearTimeout(noteTimers[section]);
    const part=server?.[section];
    notes[section]=text?{text:capital(text),bad:!!bad,state:JSON.stringify(part)}:null;
    if(text&&fade)noteTimers[section]=setTimeout(()=>{notes[section]=null;renderServer();},6000);
    renderNotes();
  }
  function renderNotes(){
    if(server)server.accept_part={error:server.network_error||''};
    for(const section of ['host','member','accept']){
      const n=$(section+'-status'),own=notes[section],part=section==='accept'?server?.accept_part:server?.[section];
      if(own&&own.bad&&part&&JSON.stringify(part)!==own.state&&!serverBusy)notes[section]=null;
      const shown=notes[section]||(part?.error?{text:capital(part.error),bad:true}:null);
      n.textContent=shown?.text||'';n.classList.toggle('am-bad',!!shown?.bad);
    }
  }
  function hideInvitation(){invitation=null;clearInterval(inviteTimer);const d=$('invite-dialog');if(d.open)d.close();}
  const networkModes=['member','host'];
  let preferredNetworkMode=null;
  function showNetworkMode(mode){
    const group=$('member-tab').parentElement;
    group.style.setProperty('--am-selected-segment',String(networkModes.indexOf(mode)));
    for(const name of networkModes){
      const selected=name===mode,button=$(name+'-tab');
      button.setAttribute('aria-selected',String(selected));
      button.tabIndex=selected?0:-1;
      $(name+'-panel').hidden=!selected;
    }
  }
  for(const mode of networkModes){
    const button=$(mode+'-tab');
    button.addEventListener('click',()=>{
      button.parentElement.dataset.animated='';
      preferredNetworkMode=mode;showNetworkMode(mode);
    });
    button.addEventListener('keydown',event=>{
      if(!['Home','End','ArrowLeft','ArrowRight'].includes(event.key))return;
      event.preventDefault();
      const next=event.key==='Home'?'member':event.key==='End'?'host':mode==='host'?'member':'host';
      $(next+'-tab').click();$(next+'-tab').focus();
    });
  }
  function renderServer(){
    renderAccessBar();renderAutoUpdate();watchUpdateBoard();
    if(!server)return;renderTeamSettings();const h=server.host,m=server.member;
    const focused=document.activeElement?.dataset?.key||'';
    const hostBadge=$('host-badge');
    hostBadge.hidden=!h.running&&!h.enabled;
    if(!hostBadge.hidden)badge(hostBadge,h.running?tr('Работает'):tr('Не запустился'),h.running?'good':'bad');
    // Explanations live in the status tooltip so the card does not change
    // height; only a problem the owner must fix stays visible.
    $('host-badge').title=!h.running?tr('Подключение по одноразовому приглашению'):tr('Принимает устройства: ')+(h.scope==='internet'?tr('из интернета и локальной сети'):h.scope==='lan'?tr('в локальной сети'):tr('только с этого компьютера'))+tr(', порт ')+h.port;
    $('host-state').textContent=h.enabled&&m.connected?tr('Запущен свой сервер и есть подключение к другому. Задачи идут только через свой сервер. Остановите сервер или отключитесь от другого.'):h.running&&!h.addresses.length?tr('У компьютера нет адреса в локальной сети. Подключитесь к сети или выберите «Только этот компьютер».'):'';
    if(!serverEdited){$('host-scope').value=h.scope||'local';$('host-port').value=h.port||47100;$('host-public').value=h.public_address||'';$('host-public-box').hidden=$('host-scope').value!=='internet';}
    $('host-running').hidden=!h.running;
    const select=$('host-address'),current=select.value;
    if(Array.from(select.options).map(o=>o.value).join()!==h.addresses.join()){
      select.replaceChildren(...h.addresses.map(a=>{const o=el('option',a);o.value=a;return o;}));
      if(h.addresses.includes(current))select.value=current;
    }
    // A used or expired invitation is spent: the server no longer lists it.
    if(invitation&&(!h.running||!(h.open_invitations||[]).includes(invitation.id)))hideInvitation();
    // Devices that joined this server are listed in the sidebar.
    renderMachines();
    if(taskSidebarPreview&&tab==='agents')renderAgents();
    // The certificate fingerprint travels inside the invitation code and the
    // joining computer checks it itself, so the window does not show it.
    $('member-since-label').classList.toggle('am-good',!!m.reachable);
    $('member-unreachable').hidden=m.reachable||!m.checked_at;
    // A computer hosts its network or joins another one, not both: the
    // inactive role's panel explains how to switch.
    const hostOn=h.enabled||h.running;
    showNetworkMode(preferredNetworkMode||(hostOn?'host':'member'));
    $('member-join').hidden=m.connected||hostOn;$('member-joined').hidden=!m.connected;
    $('member-blocked').hidden=!hostOn||m.connected;
    $('host-blocked').hidden=hostOn||!m.connected;
    $('host-panel').querySelector('.am-server-grid').hidden=!hostOn&&m.connected;
    $('member-state').textContent='';
    const cn=$('computer-name');if(view?.computer_name&&document.activeElement!==cn&&!cn.dataset.edited)cn.value=view.computer_name;
    $('member-address').textContent=m.address||'';
    $('member-since').textContent=connectionTimestamp(m.connected_at)||'—';
    const buttons=root.querySelectorAll('[data-screen=server] button');buttons.forEach(b=>b.disabled=serverBusy);
    if(!serverBusy){
      $('host-invite').disabled=!h.addresses.length;
      $('team-grant-save').disabled=$('team-policy').disabled;
      const paired=server.paired_team;
      root.querySelector('[data-team-open=leave]').disabled=m.connected&&!paired?.membership;
      teamCreate.querySelector('[type=submit]').disabled=m.connected?!paired?.can_create:!h.running||!h.addresses.length;
      teamJoin.querySelector('[type=submit]').disabled=m.connected&&(!paired||!!paired.problem);
    }
    renderManualUpdateControls();
    renderHostToggle();
    syncSelects();renderNotes();
    if(focused&&document.activeElement===document.body)root.querySelector('[data-key="'+CSS.escape(focused)+'"]')?.focus();
  }
  async function serverAction(body,section,done){
    if(serverBusy)return null;
    serverBusy=true;serverGen++;
    let focused=document.activeElement;
    // Starting and stopping show their result in the status dot only, so the
    // card does not grow and shrink around a passing message.
    note(section,body.action==='connect'||body.action==='check'?tr('Связываемся с сервером…'):'');
    renderServer();
    let result=null;
    try{
      const answer=await postAPI('/api/server-action',body,28000);
      result=answer.result;
      if(body.action!=='invite')server=result;
      if(body.action==='check'){const m=server.member;note(section,m.reachable?tr('Связь есть, устройство на сервере.'):(m.error||tr('Связи нет.')),!m.reachable,m.reachable);}
      else note(section,done,false,true);
    }catch(error){note(section,error.message,true);}
    finally{
      serverBusy=false;serverGen++;renderServer();
      // Start and stop swap places: keep focus on the one now shown.
      if(focused?.getAttribute('aria-hidden')==='true')focused=focused.parentElement.querySelector('[aria-hidden=false]')||focused;
      if(focused?.isConnected&&!focused.hidden&&focused.offsetParent&&focused.getAttribute('aria-hidden')!=='true')focused.focus();
      else ($(section+'-panel')||$(section+'-title'))?.focus();
    }
    return result;
  }
  async function enableServer(){
    const port=Number($('host-port').value);
    if(!Number.isInteger(port)||port<1024||port>65535){note('host',tr('Порт должен быть от 1024 до 65535.'),true);return;}
    const scope=$('host-scope').value,publicAddress=$('host-public').value.trim();
    if(scope==='internet'&&!publicAddress){note('host',tr('Укажите внешний адрес: белый IP или домен этого компьютера.'),true);$('host-public').focus();return;}
    if(await serverAction(scope==='internet'?{action:'enable',scope,port,public_address:publicAddress}:{action:'enable',scope,port},'host','')){
      serverEdited=false;hideInvitation();
      if(scope==='internet')note('host',tr('Сервер запущен и принимает подключения из интернета по адресу ')+(server.host.public_address||publicAddress)+tr('. Проверьте, что порт на роутере ведёт на этот компьютер и его пропускает брандмауэр.'),false,true);
      else if(scope==='lan')note('host',server.host.addresses.length?tr('Сервер запущен и слушает локальную сеть. Доступ с другого компьютера зависит от брандмауэра.'):tr('Сервер запущен, но адреса в локальной сети у компьютера нет.'),false,true);
      renderServer();
    }
  }
  async function invite(){
    const code=await serverAction({action:'invite',address:$('host-address').value},'host','');
    if(!code)return;
    note('host','');invitation=code;
    $('invite-code').textContent=code.code;copyState('');
    // The 6-digit code for a computer on the same network (T-052).
    $('invite-short').hidden=!code.short&&!code.short_unavailable;
    $('invite-short-code').hidden=!code.short;
    if(code.short_unavailable)$('invite-short-note').textContent=code.short_unavailable;
    if(code.short)$('invite-short-code').textContent=code.short.slice(0,3)+' '+code.short.slice(3);
    clearInterval(inviteTimer);
    const tick=()=>{
      const left=Math.ceil((new Date(code.expires_at)-Date.now())/60000);if(left<=0){hideInvitation();return;}
      $('invite-expiry').textContent=tr('Длинный код действует ещё ')+left+tr(' мин., один раз.');
      if(code.short){const s=Math.ceil((new Date(code.short_expires_at)-Date.now())/60000);$('invite-short-note').textContent=s>0?tr('Для компьютера в этой же сети. Действует ещё ')+s+tr(' мин., три попытки.'):tr('Короткий код больше не действует.');}
    };
    tick();inviteTimer=setInterval(tick,15000);
    $('invite-dialog').showModal();$('invite-copy').focus();
    // The invitation is not in the status yet; show it until the next poll.
    server.host.open_invitations=[...(server.host.open_invitations||[]),code.id];
  }
  async function connectServer(){
    // The computer joins under its one name, «Имя в сети».
    const code=$('member-code').value.trim(),name=$('computer-name').value.trim()||view?.computer_name||'';
    if(!code){note('member',tr('Вставьте код приглашения.'),true);return;}
    if(!name){note('member',tr('Укажите имя в сети.'),true);return;}
    if(await serverAction({action:'connect',code,name},'member',''))$('member-code').value='';
  }
  // «Новый проект» opens a dialog; the current project is set up on its own
  // tab «Проект» (T-064).
  // Feedback about the program (T-135): text and a picture stay on this
  // computer; the export writes them all into one file.
  let fbImage=null;
  // An export takes only the remarks no earlier export had; all of them
  // when none is new (owner, 2026-11-16).
  function fbExportLabel(){const n=view?.feedback_count||0,fresh=view?.feedback_new??n;$('fb-export').textContent=(fresh?tr('Выгрузить новые отзывы')+' ('+fresh+')':tr('Выгрузить все отзывы')+(n?' ('+n+')':''));$('fb-export').disabled=!n;}
  // Once the file is passed on, the exported remarks can go (owner,
  // 2026-11-16); a remark written after the export stays.
  function clearFeedback(){
    askConfirm(tr('Очистить журнал отзывов?'),tr('Выгруженные отзывы удалятся с этого компьютера. Файл, который вы сохранили, останется.'),tr('Очистить'),async()=>{
      const r=await postAPI('/api/feedback-clear',{},15000);
      if(view){view.feedback_count=r.result?.left||0;view.feedback_new=r.result?.left||0;}
      $('fb-saved').hidden=true;fbExportLabel();
      $('fb-status').textContent=tr('Журнал очищен')+(r.result?.left?'. '+tr('Новых отзывов осталось: ')+r.result.left:'');
    });
  }
  function openFeedback(){
    $('fb-status').textContent='';$('fb-saved').hidden=true;fbExportLabel();$('fb-dialog').showModal();$('fb-text').focus();
  }
  function fbClear(){fbImage=null;$('fb-shot-full').hidden=true;$('fb-shot-empty').hidden=false;$('fb-thumb').removeAttribute('src');}
  // Large screenshots are scaled down and stored as JPEG, so a remark stays
  // well under the size limit.
  function fbTake(file){
    if(!file||!/^image\/(png|jpeg|webp)$/.test(file.type)){$('fb-status').textContent=tr('Нужна картинка PNG, JPEG или WebP.');return;}
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      const scale=Math.min(1,1600/img.width),w=Math.round(img.width*scale),h=Math.round(img.height*scale);
      const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,0,0,w,h);URL.revokeObjectURL(url);
      const data=c.toDataURL('image/jpeg',0.85);
      fbImage={type:'image/jpeg',data:data.slice(data.indexOf(',')+1)};
      $('fb-thumb').src=data;$('fb-shot-info').textContent=tr('Снимок ')+img.width+'×'+img.height+', '+Math.round(fbImage.data.length*3/4/1024)+tr(' КБ');
      $('fb-shot-empty').hidden=true;$('fb-shot-full').hidden=false;$('fb-status').textContent='';
    };
    img.onerror=()=>{URL.revokeObjectURL(url);$('fb-status').textContent=tr('Картинку не удалось открыть.');};
    img.src=url;
  }
  async function saveFeedback(){
    const text=$('fb-text').value.trim();
    if(!text&&!fbImage){$('fb-status').textContent=tr('Напишите, что не так, или приложите снимок.');return;}
    $('fb-save').disabled=true;$('fb-status').textContent=tr('Сохраняем…');
    try{
      await postAPI('/api/feedback',{project:view?.project||'',text,image:fbImage?.data||'',image_type:fbImage?.type||''},15000);
      $('fb-text').value='';fbClear();if(view){view.feedback_count=(view.feedback_count||0)+1;view.feedback_new=(view.feedback_new||0)+1;}fbExportLabel();
      $('fb-status').textContent=tr('Отзыв сохранён. Спасибо!');
    }catch(e){$('fb-status').textContent=e.message;}
    finally{$('fb-save').disabled=false;}
  }
  async function exportFeedback(){
    // No «Выгружаем…» line: it appeared for a moment and made the dialog
    // jump (owner, T-152). The button is disabled meanwhile.
    $('fb-export').disabled=true;$('fb-status').textContent='';
    try{
      const r=await postAPI('/api/feedback-export',{},15000);
      if(view)view.feedback_new=0;
      const cut=Math.max(r.result.path.lastIndexOf('/'),r.result.path.lastIndexOf('\\'));$('fb-dir').textContent=tr('Файл сохранён в папке ')+r.result.path.slice(0,cut>0?cut:0)+':';$('fb-path').textContent=r.result.path.slice(cut+1);$('fb-path').title=r.result.path;$('fb-copy').dataset.path=r.result.path;$('fb-copy').removeAttribute('data-copied');$('fb-saved').hidden=false;$('fb-status').textContent='';
    }catch(e){$('fb-status').textContent=e.message;}
    finally{fbExportLabel();}
  }
  function openProjectDialog(fromDraft=false){
    $('project-dialog').toggleAttribute('data-from-draft',fromDraft===true);
    $('project-name').value='';$('project-folder').value='';$('project-rules').value='';$('project-status').textContent='';
    $('project-dialog').showModal();
  }
  async function createProject(){
    const name=$('project-name').value.trim(),folder=$('project-folder').value.trim();
    if(!name||!folder){$('project-status').textContent=tr('Укажите название и папку.');return;}
    $('project-save').disabled=true;$('project-status').textContent=tr('Сохраняем…');
    try{
      await postAPI('/api/project-create',{name,folder});
      const rules=$('project-rules').value.trim();
      if(rules)await postAPI('/api/project-rules',{name,rules});
      setProject(name);remember('messenger-project',name);
      const fromDraft=$('project-dialog').hasAttribute('data-from-draft');
      $('project-dialog').close();viewSignature='';await refresh();
      updateSetupWorkspace();
      if(fromDraft&&draftOpen){renderTaskDraft(name);$('task-draft-text').focus();}
      // Connect the coordinator right away; the result is shown, not retried.
      if(view?.project===name)await connectReadyCoordinators();
    }catch(error){$('project-status').textContent=error.message;}
    finally{$('project-save').disabled=false;}
  }
  // The tab saves by itself (owner): the instructions shortly after typing
  // stops, the folder when the field is left, Enter is pressed or a folder is
  // picked, so a half-typed path is not stored. Saves go one at a time; a
  // failed or unanswered save is shown and not repeated; a good one shows
  // nothing (T-064).
  let projectPageFor='',projectSaving=Promise.resolve(),rulesTimer=0;
  let settingsProject='',settingsSnapshot=null,settingsProjectError='',settingsProjectRead=0;
  function resetProjectSettings(){
    settingsProject='';settingsSnapshot=null;settingsProjectError='';settingsProjectRead++;
  }
  function projectSettingsView(){
    const name=settingsProject||project;
    if(!name)return null;
    return view?.project===name?view:settingsSnapshot?.project===name?settingsSnapshot:null;
  }
  async function readProjectSettings(name){
    const request=++settingsProjectRead;
    settingsProjectError='';
    renderProjectPage();
    try{
      const snapshot=await api('/api/window?'+new URLSearchParams({project:name}));
      if(request!==settingsProjectRead)return;
      if(snapshot.project!==name)throw Error(tr('Не удалось открыть настройки проекта.'));
      settingsSnapshot=snapshot;
    }catch(error){
      if(request!==settingsProjectRead)return;
      settingsProjectError=error.message||tr('Не удалось открыть настройки проекта.');
    }
    renderProjectPage();
  }
  async function refreshProjectSettings(name){
    if(settingsProject===name&&view?.project!==name)await readProjectSettings(name);
    viewSignature='';await refresh();renderProjectPage();
  }
  function selectSettingsProject(name){
    if(!view?.projects.some(project=>project.name===name))return;
    $('project-page-name').blur();
    flushProjectRules();
    resetProjectSettings();
    settingsProject=name;
    renderProjectPage();
    if(!projectSettingsView())readProjectSettings(name);
  }
  // One row of a step list: a mark (✓, ✕, a number or a ring), a title with
  // an optional «?» tip, a subtitle and an optional button.
  function stepRow(mark,title,sub,action,tip){
    const row=el('div',undefined,'am-step');
    if(mark instanceof Node){const m=el('span',undefined,'am-mark am-mark-ring');m.append(mark);row.append(m);}
    else row.append(el('span',mark==='ok'?'✓':mark==='no'?'✕':String(mark),'am-mark '+(mark==='ok'?'am-mark-ok':mark==='no'?'am-mark-no':'am-mark-off')));
    const text=el('div',undefined,'am-step-text'+(typeof mark==='number'?' am-step-later':''));
    const line=el('p',undefined,'am-step-title');
    if(title instanceof Node)line.append(title);else line.textContent=title;
    line.title=line.textContent;
    if(tip){const q=el('span','?','am-q');q.title=tip;q.setAttribute('aria-label',tip);q.tabIndex=0;line.append(q);}
    text.append(line);
    if(sub instanceof Node){const s=el('p',undefined,'am-step-sub');s.append(sub);text.append(s);}
    else if(sub){const s=el('p',sub,'am-step-sub');s.title=sub;text.append(s);}
    row.append(text);
    if(action){const b=el('button',action[0]);b.type='button';b.addEventListener('click',action[1]);row.append(b);}else row.append(el('span'));
    return row;
  }
  function renderProjectPage(){
    const projects=view?.projects||[];
    if(settingsProject&&view&&!projects.some(p=>p.name===settingsProject))resetProjectSettings();
    const settings=projectSettingsView(),name=settings?.project||'';
    const selection=settingsProject||project;
    const options=projects.map(p=>[p.name,p.title||p.name]);
    projectOptions($('project-settings-select'),options,selection,options.length===0);
    syncSelects();
    const status=$('project-settings-load');
    status.hidden=!selection||!!name&&!settingsProjectError;
    status.textContent=settingsProjectError||(name?'':tr('Загружаем настройки проекта…'));
    $('project-settings-retry').hidden=!settingsProjectError;
    $('project-none').hidden=!!selection;
    $('project-page-fields').hidden=!name;
    $('project-page').hidden=!name;
    const title=$('project-page-name');
    if(!name||projectPageFor!==name||document.activeElement!==title){
      title.value=settings?.project_title||projects.find(p=>p.name===selection)?.title||selection||'';
    }
    title.disabled=!name;
    if(!name){projectPageFor='';return;}
    const fresh=projectPageFor!==name;
    if(fresh){$('project-page-status').textContent='';$('project-rules-status').textContent='';clearTimeout(rulesTimer);rulesTimer=0;}
    projectPageFor=name;
    $('project-page-key').hidden=false;
    $('project-page-key').textContent=tr('На всех компьютерах используйте имя проекта «{project}», чтобы передавать задачи по сети.').replace('{project}',()=>name);
    if(fresh||document.activeElement!==$('project-page-folder'))$('project-page-folder').value=settings.folder||'';
    if(fresh||(document.activeElement!==$('project-page-rules')&&!rulesTimer))$('project-page-rules').value=settings.worker_rules||'';
    renderCoordinatorRow();
  }
  function saveProjectField(field){
    const settings=projectSettingsView();if(!settings)return;
    const name=settings.project;
    const inputId={title:'project-page-name',folder:'project-page-folder',rules:'project-page-rules'}[field];
    const input=$(inputId).value.trim();
    const status=$(field==='rules'?'project-rules-status':'project-page-status');
    projectSaving=projectSaving.then(async()=>{
      const shown=()=>projectSettingsView()?.project===name;
      const current=shown()?projectSettingsView():settings;
      const previous={title:current.project_title||name,folder:current.folder||'',rules:current.worker_rules||''}[field];
      if(!input&&field!=='rules'){
        if(shown())status.textContent=field==='title'?tr('Укажите название.'):tr('Укажите папку.');
        return;
      }
      if(input===previous)return;
      try{
        if(shown())status.textContent='';
        await postAPI('/api/project-'+field,{name,[field]:input});
        await refreshProjectSettings(name);
      }catch(error){if(shown())status.textContent=error.message;}
    });
  }
  function flushProjectRules(){
    if(!rulesTimer)return;
    clearTimeout(rulesTimer);rulesTimer=0;
    saveProjectField('rules');
  }
  // Removing a project asks in a popup first. Its tasks stay in the database;
  // creating the project again brings them back.
  function askRemoveProject(name=view?.project){
    if(!name)return;
    askConfirm(tr('Удалить проект «')+(name===view?.project&&view.project_title||projectTitle(name))+'»?',tr('Проект пропадёт из списка. История задач сохранится и вернётся, если создать проект с тем же именем.'),tr('Удалить'),async()=>{
      await postAPI('/api/project-remove',{name});
      if(project===name){
        setProject('');remember('messenger-project','');selectedTask='';selectedShared=null;feed=null;feedSignature='';projectPageFor='';
      }
      if(sidebarProject===name)sidebarProject='';
      if(settingsProject===name)resetProjectSettings();
      viewSignature='';await refresh();
    });
  }
  // Installation and sign-in use the agent's own terminal commands.
  // A row note shows for a while, then the row offers its action again.
  function noteRow(key,text,ms){rowNote.set(key,text);renderAgents();if(ms)setTimeout(()=>{if(rowNote.get(key)===text){rowNote.delete(key);renderAgents();}},ms);}
  async function installAgent(provider,action='install'){
    const key=provider+(action==='find'?':find':':program');
    noteRow(key,tr('Открываем терминал…'));
    try{const state=await postAPI(action==='find'?'/api/agent-find':'/api/agent-install',{provider,action});setupPending=true;setupSeen.delete(state.id);await pollSetup();}
    catch(error){rowNote.delete(key);renderAgents();showError(error);}
  }
  const setupSeen=new Map(),setupFinishing=new Set(),setupNotes=new Map();
  let setupPrograms=new Map(),setupPolling=false,setupPending=false;
  async function pollSetup(){
    if(setupPolling)return;setupPolling=true;
    try{
      const states=await api('/api/agent-setup-status');if(!Array.isArray(states))return;
      setupPending=states.some(s=>['running','unknown','found'].includes(s.state));
      const programs=new Map();
      for(let state of states){
        const {provider,id}=state;if(!id||state.state==='idle')continue;
        const key=provider+(state.action==='find'?':find':':program');
        if(state.state==='found'){
          if(!setupFinishing.has(id)){
            noteRow(key,tr('CLI найден. Подключаем к Kotel…'));
            setupFinishing.add(id);
            try{state=await postAPI('/api/agent-setup-finish',{provider,action:state.action,id});}
            catch(error){if(error.state!=='unconfirmed')showError(error);}
          }
          if(state.state==='found')state={...state,state:'unconfirmed'};
        }
        if(state.state==='unconfirmed'&&state.cli)programs.set(provider,state.cli);
        if(setupSeen.get(id)===state.state)continue;setupSeen.set(id,state.state);
        rowNote.delete(key);setupNotes.delete(key);
        if(state.state==='running'||state.state==='unknown'){
          setupNotes.set(key,state.action==='install'
            ?tr('Дождитесь окончания установки в терминале. Если терминал закрыт, откройте настройки агента и нажмите «Найти».')
            :tr('Дождитесь результата в терминале или выберите файл CLI вручную.'));
        }else if(state.state==='interrupted'){
          setupNotes.set(key,state.action==='install'
            ?tr('Установка прервана. Чтобы проверить, появился ли CLI, откройте настройки агента и нажмите «Найти».')
            :tr('Поиск прерван. Выберите файл CLI вручную.'));
          await loadDiscovery();
        }
        else if(state.state==='connected'){
          setupNotes.delete(provider+':program');setupNotes.delete(provider+':find');
          viewSignature='';await refresh();await loadDiscovery();checkCard(provider,true);
          if(setupProvider===provider&&$('agent-setup').open)openAgentSetup(provider);
        }else if(state.state==='failed'){
          noteRow(key,state.action==='install'
            ?tr('Установка не завершилась. Посмотрите сообщение в терминале.')
            :tr('CLI не найден. Если он установлен, выберите файл вручную.'),15000);
          await loadDiscovery();
        }else if(state.state==='unconfirmed'){
          viewSignature='';await refresh();await loadDiscovery();
        }
      }
      const previous=setupPrograms;setupPrograms=programs;
      renderAgents();
      for(const [provider,cli] of programs){
        if(previous.get(provider)===cli)continue;
        checkCard(provider,true);
        if(setupProvider===provider&&$('agent-setup').open)openAgentSetup(provider);
      }
    }catch(_){}finally{setupPolling=false;}
  }
  function trustFolder(provider){
    const folder=view?.folder,selectedProject=view?.project;
    if(!folder||!selectedProject)return;
    askConfirm(tr('Доверять папке'),folder+'\n\n'+tr('Откроется CLI в терминале. Подтвердите доверие там: агент сможет читать настройки и выполнять команды проекта. Графическое приложение не требуется.'),tr('Открыть терминал'),async()=>{
      await postAPI('/api/agent-trust',{provider,project:selectedProject,folder});
    },true);
  }
  // After «Войти» or «Выйти» the window checks the agent again when the owner
  // comes back to it, so the card shows the new state without a click.
  const authOpened=new Map();
  async function loginFromCard(provider,cli,environment){
    noteRow(provider+':auth',tr('Открываем вход…'));
    try{
      await postAPI('/api/agent-login',{provider,cli,environment});authOpened.set(provider,Date.now());
      noteRow(provider+':auth',provider==='antigravity'
        ?tr('Завершите вход в терминале и вернитесь в Kotel')
        :tr('Окно входа открыто'),15000);
    }
    catch(error){rowNote.delete(provider+':auth');renderAgents();showError(error);}
  }
  function logoutFromCard(provider,cli,environment){
    const manual=provider==='antigravity';
    const instructions=manual
      ?tr('В открывшемся Antigravity CLI введите /logout, нажмите Enter и вернитесь в Kotel.')
      :tr('Агент на этом компьютере перестанет брать задачи, пока вы снова не войдёте.');
    askConfirm(tr('Выйти из ')+names[provider]+'?',instructions,manual?tr('Открыть терминал'):tr('Выйти'),async()=>{
      await postAPI('/api/agent-logout',{provider,cli,environment});
      agentChecks.delete(provider);
      updateOpenAgentLimits();
      authOpened.set(provider,Date.now());noteRow(provider+':auth',tr('Окно выхода открыто'),15000);
    },manual);
  }
  window.addEventListener('focus',()=>{
    for(const [provider,at] of authOpened){if(Date.now()-at>=10*60*1000)authOpened.delete(provider);else if(!checking.has(provider))checkCard(provider,true);}
    if(!paneHost){pollSetup();loadDiscovery();}
    viewSignature='';refresh();
  });

  let setupProvider='',setupProfileChanged=false;
  const preferredTaskModels={codex:'gpt-6.2-sol[effort=medium]',claude:'claude-sonnet-5-5[effort=medium]',cursor:'cursor-grok-4.6-medium',antigravity:'gemini-4-neon-medium'};
  // Starting lists, the same as the store's (T-061, T-098); shown for an
  // agent whose list is still empty and saved with the dialog.
  const defaultModels={claude:['claude-haiku-5-5[effort=low]','claude-sonnet-5-5[effort=medium]','claude-opus-5-5[effort=medium]','claude-fable-5-2[effort=high]'],codex:['gpt-6-luna[effort=high]','gpt-6.2-sol[effort=low]','gpt-6.2-sol[effort=medium]','gpt-6.2-sol[effort=high]','gpt-6.2-astra[effort=medium]','gpt-6.2-astra[effort=high]'],cursor:['composer-2.5','cursor-grok-4.6-medium','grok-4.7-medium','grok-4.7-high'],antigravity:['gemini-4-hydrogen-medium','gemini-4-carbon-medium','gemini-4-neon-medium','gemini-4-neon-high']};
  function configuredModels(provider){
    const agent=(view?.agents||[]).find(a=>a.agent===provider);
    return view?.coordinator_models?.[provider]??(agent?agent.models||[]:defaultModels[provider]||[]);
  }
  function renderAgentSetupDetails(provider){
    const {cli}=agentPaths(provider);
    const agent=view?.agents?.find(a=>a.agent===provider);
    const status=$('agent-cli-status'),findNote=rowNote.get(provider+':find')||setupNotes.get(provider+':find')||'';
    if(status.textContent!==findNote)status.textContent=findNote;
    const previous=$('agent-setup-trust');
    if(!cli||!view?.folder||!agent?.trust?.state||agent.trust.state==='trusted'){
      previous?.remove();return;
    }
    const trust=stepRow(noticeIcon('bad'),tr('Не доверяет папке проекта'),tr('Подтвердите доверие в терминале'),[tr('Доверять'),()=>trustFolder(provider)],agent.trust.hint);
    trust.id='agent-setup-trust';trust.dataset.provider=provider;
    if(previous?.outerHTML===trust.outerHTML)return;
    if(previous)previous.replaceWith(trust);
    else $('agent-models-open').closest('.am-agent-settings-rows').append(trust);
  }
  async function selectManagedAgentProfile(){
    const provider=setupProvider, button=$('agent-profile-managed');
    if(button.disabled||!$('agent-cli').value.trim())return;
    button.disabled=true;
    try{
      const result=await postAPI('/api/agent-profile',{provider});
      if(setupProvider!==provider||!$('agent-setup').open)return;
      $('agent-profile').value=result.environment;
      await saveAgentPaths(true);
    }catch(error){
      if(setupProvider===provider)setStatus('agent-save-status',error.message);
    }finally{button.disabled=false;}
  }
  function openAgentSetup(provider){
    setupProvider=provider;setupProfileChanged=false;
    const {cli,environment}=agentPaths(provider);
    $('agent-setup-title').textContent=tr('Настройки: ')+agentCLIName(provider);
    $('agent-setup-note').hidden=provider!=='cursor';
    for(const id of ['agent-profile','agent-profile-managed'])$(id).closest('.am-setting-row').hidden=provider==='antigravity';
    $('agent-profile-description').textContent=provider==='cursor'
      ?tr('Новые задачи Kotel получат отдельную историю. Вход в Grok Build остаётся общим.')
      :tr('Для новых задач Kotel будет использоваться отдельная история. После создания войдите в аккаунт в новом профиле.');
    $('agent-cli').value=cli;$('agent-profile').value=environment;
    $('agent-models-open').disabled=!view;
    setStatus('agent-save-status','');
    renderAgentSetupDetails(provider);
    if(!$('agent-setup').open)$('agent-setup').showModal();
    renderToasts();
  }
  // One check at a time: the client refuses a second one while one runs.
  let checkQueue=Promise.resolve();
  function runCheck(selection){
    const run=checkQueue.then(async()=>{
      const response=await fetch('/api/check-cli',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(selection),cache:'no-store',signal:AbortSignal.timeout(22000)});
      if(!response.ok)throw Error(response.status===409?tr('Проверка уже выполняется.'):response.status===422?tr('Проверьте путь к программе и профилю.'):tr('Проверка не выполнена.'));
      const result=await response.json();if(result.ok!==true)throw Error(tr('Ответ проверки не подтверждён.'));
      return result.check;
    });
    checkQueue=run.catch(()=>{});return run;
  }
  function agentPaths(provider){
    const a=(view?.agents||[]).find(x=>x.agent===provider),found=discovery.find(d=>d.provider===provider);
    return {provider,cli:a?.cli||setupPrograms.get(provider)||found?.cli||'',environment:a?(a.environment||''):(found?.environment||'')};
  }
  // A card check needs only the program: an empty profile is the agent's
  // standard one (T-056). A quiet check shows no error; the card offers «Войти».
  async function checkCard(provider,quiet){
    if(checking.has(provider))return;
    const selection=agentPaths(provider);if(!selection.cli)return;
    rowNote.delete(provider+':auth');
    checking.add(provider);renderAgents();
    const current=()=>{
      const paths=agentPaths(provider);
      return paths.cli===selection.cli&&paths.environment===selection.environment;
    };
    try{const result=await runCheck(selection);if(current())agentChecks.set(provider,{...result,selection});}
    catch(error){if(current()){agentChecks.set(provider,{authentication:{state:'unknown'}});if(!quiet)showError(error);}}
    finally{
      checking.delete(provider);renderAgents();updateOpenAgentLimits();
      if(!current())checkCard(provider,true);
    }
  }
  // The window checks the agents by itself once it knows them, so the cards
  // show the version and login without a click.
  function autoCheck(){
    if(autoChecked||!view||!discoveryLoaded)return;autoChecked=true;
    for(const provider of Object.keys(names)){const s=agentPaths(provider);if(s.cli&&!agentChecks.has(provider))checkCard(provider,true);}
  }
  // «Подключить» on a card: the found program and profile, then a check.
  async function connectAgent(provider){
    const {cli}=agentPaths(provider);if(!cli)return;
    noteRow(provider+':program',tr('Подключаем…'));
    try{await postAPI('/api/agent-set',{provider,cli});viewSignature='';await refresh();checkCard(provider);}
    catch(error){showError(error);}
    finally{rowNote.delete(provider+':program');renderAgents();}
  }
  // The dialog's statuses sit on the line of their button and replace each
  // other there, so the dialog never grows or jumps (owner, T-056).
  function setStatus(id,text){const n=$(id);n.textContent=text;n.title=text;}
  // Every change saves by itself (owner, T-056, T-061): the program and
  // profile when a field is left or a path is chosen, then the card checks
  // it; the models when their field is left. Only errors are shown.
  async function saveAgentPaths(changeProfile=false){
    if(changeProfile)setupProfileChanged=true;
    const provider=setupProvider,cli=$('agent-cli').value.trim();if(!cli)return;
    const environment=$('agent-profile').value.trim();
    const a=(view?.agents||[]).find(x=>x.agent===provider);
    if(a&&a.cli===cli&&(!setupProfileChanged||(a.environment||'')===environment))return;
    setStatus('agent-save-status','');
    const paths=setupProfileChanged?{provider,cli,environment}:{provider,cli};
    try{await postAPI('/api/agent-set',paths);
      agentChecks.delete(provider);
      viewSignature='';await refresh();if(setupProvider===provider&&$('agent-setup').open)openAgentSetup(provider);checkCard(provider);}
    catch(error){setStatus('agent-save-status',error.message);}
  }
  const modelPicker=$('agent-model-picker');
  const modelSearch=$('agent-model-search');
  let modelEdit=null;
  function renderModelOptions(){
    const list=$('agent-model-options'),query=modelSearch.value.trim().toLowerCase();
    const previouslyFocused=document.activeElement?.dataset.model;
    const options=new Map(modelEdit.options.map(option=>[option.model,option.name]));
    for(const id of modelEdit.saved)if(!options.has(id))options.set(id,modelName(id));
    const buttons=[];
    list.replaceChildren();
    for(const id of orderedModels(options.keys())){
      const name=options.get(id);
      if(query&&!name.toLowerCase().includes(query)&&!id.toLowerCase().includes(query))continue;
      const row=el('div',undefined,'am-model-option');
      const title=el('span',name);title.title=id;
      const toggle=el('button',undefined,'am-switch');toggle.type='button';toggle.dataset.model=id;
      toggle.setAttribute('role','switch');toggle.setAttribute('aria-label',name);
      toggle.setAttribute('aria-checked',String(modelEdit.enabled.has(id)));
      toggle.disabled=modelEdit.busy;
      toggle.addEventListener('click',()=>{
        if(modelEdit.enabled.delete(id)){toggle.setAttribute('aria-checked','false');modelStatus();return;}
        if(enableModel(id))toggle.setAttribute('aria-checked','true');
      });
      row.append(title,toggle);list.append(row);buttons.push(toggle);
    }
    list.hidden=buttons.length===0;
    $('agent-model-empty').hidden=!modelEdit.catalogLoaded||!query||buttons.length!==0;
    buttons.find(button=>button.dataset.model===previouslyFocused)?.focus({preventScroll:true});
  }
  function modelStatus(message){
    const count=tr('Включено моделей: ')+tr('{count} (лимит {limit})')
      .replace('{count}',modelEdit.enabled.size).replace('{limit}',modelEdit.limit);
    setStatus('agent-model-status',message||count);
  }
  function enableModel(id){
    if(modelEdit.enabled.size>=modelEdit.limit){
      modelStatus(tr('Достигнут предел. Выключите одну модель.'));
      return false;
    }
    modelEdit.enabled.add(id);modelStatus();return true;
  }
  async function openModelPicker(){
    const provider=setupProvider;
    const saved=configuredModels(provider);
    const edit={provider,saved,enabled:new Set(saved),options:[],limit:12,busy:false,catalogLoaded:false};
    modelEdit=edit;modelSearch.value='';
    renderModelOptions();modelStatus();
    modelPicker.showModal();
    try{
      const catalog=await api('/api/model-catalog?provider='+encodeURIComponent(provider));
      if(modelEdit!==edit)return;
      edit.options=catalog.models||[];edit.limit=catalog.limit??edit.limit;edit.catalogLoaded=true;
      renderModelOptions();
      if(!edit.busy)modelStatus();
    }catch(error){if(modelEdit===edit&&!edit.busy)modelStatus(error.message);}
  }
  async function saveAgentModels(){
    const edit=modelEdit;
    if(!edit||edit.busy)return;
    const models=[...edit.enabled];
    if(models.join('\n')===configuredModels(edit.provider).join('\n')){modelPicker.close();return;}
    edit.busy=true;
    $('agent-model-cancel').disabled=$('agent-model-save').disabled=true;
    renderModelOptions();
    try{
      await postAPI('/api/agent-models',{provider:edit.provider,models});
      if(view)view.coordinator_models={...view.coordinator_models,[edit.provider]:models};
      viewSignature='';await refresh();
      modelPicker.close();
    }catch(error){modelStatus(error.message);}
    finally{
      edit.busy=false;
      $('agent-model-cancel').disabled=$('agent-model-save').disabled=false;
      if(modelPicker.open)renderModelOptions();
    }
  }
  // Windows (T-062) and Linux (T-082) without the system title bar: the page
  // draws minimise, maximise and close at the top right, and the empty top of
  // the window (the tab row and the top of the sidebar) drags it; a double
  // click there maximises or restores it.
  function framelessWindow(){
    if(!['windows','linux'].includes(window.amDesktop)||!window.amFrameless||typeof window.amWindow!=='function')return;
    document.body.classList.add('am-frameless');
    const bar=el('div',undefined,'am-window-controls');
    const make=(action,label,paths,cls)=>{const b=el('button',undefined,'am-window-btn'+(cls?' '+cls:''));b.type='button';b.title=label;b.setAttribute('aria-label',label);b.tabIndex=-1;b.append(svgIcon(paths));b.addEventListener('click',()=>window.amWindow(action));bar.append(b);};
    make('minimize',tr('Свернуть'),['M5 12h14']);
    make('maximize',tr('Развернуть'),['M6 6h12v12H6z']);
    make('close',tr('Закрыть'),closeIconPaths,'am-window-close');
    if(taskSidebarPreview)bar.prepend($('list-toggle'));
    root.append(bar);
    const dragZone=e=>{
      if(e.button!==0||e.target.closest(titleInteractive))return false;
      if(e.target.closest('.am-tabs'))return true;
      if(taskSidebarPreview&&tab==='tasks'&&e.target.closest('.am-main')&&e.clientY<bar.getBoundingClientRect().bottom)return true;
      const side=e.target.closest('.am-sidebar');
      return !!side&&e.clientY<side.getBoundingClientRect().top+40;
    };
    document.addEventListener('mousedown',e=>{
      if(!dragZone(e))return;
      e.preventDefault();
      window.amWindow(e.detail===2?'maximize':'drag');
    });
  }
  const titleInteractive='button,input,select,textarea,a,[role=switch],[popover],.am-machine-card,.am-project,.am-splitter,.am-window-controls,.am-pane-tab';
  // Mac (T-082): the page runs under a transparent title bar with the
  // system's buttons at the top left. The app moves the window by the empty
  // parts of the top, so the page tells it where they are: the tab row and
  // the sidebar above its first item, less the controls in them.
  function macTitlebar(){
    const bridge=window.webkit?.messageHandlers?.titlebar;
    if(detachedChat||!window.amMacTitlebar||!bridge)return;
    document.body.classList.add('am-mac-titlebar');
    const sidebar=root.querySelector('.am-sidebar');
    const toolbar=root.querySelector('.am-task-toolbar');
    let navToggle;
    if(taskSidebarPreview&&toolbar){
      sidebar.id='computer-sidebar';
      navToggle=$('list-toggle').cloneNode(true);
      navToggle.id='computer-sidebar-toggle';
      navToggle.hidden=false;
      navToggle.setAttribute('aria-controls',sidebar.id);
      const setExpanded=expanded=>{
        root.classList.toggle('am-nav-collapsed',!expanded);
        navToggle.setAttribute('aria-expanded',String(expanded));
        const label=expanded?tr('Скрыть список компьютеров'):tr('Показать список компьютеров');
        navToggle.title=label;
        navToggle.setAttribute('aria-label',label);
      };
      setExpanded(true);
      navToggle.addEventListener('click',()=>setExpanded(navToggle.getAttribute('aria-expanded')!=='true'));
      sidebar.before(navToggle);
    }
    const box=r=>[r.left,r.top,r.width,r.height].map(Math.round);
    let last='',queued=false;
    const send=()=>{
      queued=false;
      const zones=[],holes=[];
      // A modal covers the title row, so its controls must receive clicks.
      if(!root.querySelector('dialog:modal')){
        const tabs=root.querySelector('.am-tabs'),side=root.querySelector('.am-sidebar');
        const paneHeaders=[...root.querySelectorAll('.am-pane-header[data-caption],[data-expanded-pane] > .am-pane-header,.am-file-header')]
          .filter(header=>header.offsetWidth&&getComputedStyle(header).visibility==='visible');
        if(taskSidebarPreview&&tab==='tasks'){
          const main=root.querySelector('.am-main'),r=main.getBoundingClientRect();
          const height=parseFloat(getComputedStyle(main).paddingBlockStart);
          const bar=toolbar?.getBoundingClientRect();
          zones.push(bar?.width&&matchMedia('(min-width:621px)').matches?bar:new DOMRect(r.left,0,r.width,height));
          const fileHeader=paneHeaders.find(header=>header.classList.contains('am-file-header'));
          if(fileHeader)zones.push(fileHeader.getBoundingClientRect());
        }else if(tabs&&tabs.offsetParent){const r=tabs.getBoundingClientRect();zones.push(new DOMRect(r.left,0,r.width,r.bottom));}
        if(side){const r=side.getBoundingClientRect(),first=side.firstElementChild?.getBoundingClientRect();zones.push(new DOMRect(r.left,r.top,r.width,Math.max(16,(first?first.top:r.top+40)-r.top)));}
        if(navToggle?.offsetWidth)holes.push(navToggle.getBoundingClientRect());
        for(const parent of [tabs,side,toolbar,...paneHeaders])for(const node of parent?parent.querySelectorAll(titleInteractive):[]){
          const r=node.getBoundingClientRect();
          if(r.width&&r.height&&zones.some(z=>r.left<z.right&&r.right>z.left&&r.top<z.bottom&&r.bottom>z.top))holes.push(r);
        }
      }
      const fileDrop=tab==='tasks'&&!root.querySelector('dialog:modal')?
        [...root.querySelectorAll('.am-chat-body,.am-pane-chat')].filter(node=>node.offsetWidth&&getComputedStyle(node).visibility==='visible').map(node=>node.getBoundingClientRect()):[];
      const message={zones:zones.map(box),holes:holes.map(box),fileDrop:fileDrop.map(box),fileDropDraft:draftOpen?draftAttachmentContext:null},text=JSON.stringify(message);
      if(text!==last){last=text;bridge.postMessage(message);}
    };
    const later=()=>{if(!queued){queued=true;requestAnimationFrame(send);}};
    new ResizeObserver(later).observe(document.documentElement);
    if(toolbar)new ResizeObserver(later).observe(toolbar);
    const layout=$('task-layout');
    new MutationObserver(later).observe(layout,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','data-file-active','data-covered-by-file','data-pane-expanded']});
    new MutationObserver(later).observe($('task-draft'),{attributeFilter:['hidden']});
    $('task-draft-computer').addEventListener('change',later);
    if(navToggle)new MutationObserver(later).observe(navToggle,{attributeFilter:['aria-expanded']});
    for(const node of document.querySelectorAll('.am-tabs,.am-sidebar,.am-task-toolbar'))new MutationObserver(later).observe(node,{childList:true,subtree:true,attributes:true});
    const modalObserver=new MutationObserver(later);
    for(const dialog of root.querySelectorAll('dialog'))modalObserver.observe(dialog,{attributeFilter:['open']});
    addEventListener('resize',later);
    later();
  }
  window.messengerRefresh=()=>{viewSignature='';refresh();forEachPaneWindow(child=>child.messengerRefresh?.());};
  // «Выбрать»: the local server opens the system's own dialog (D-053); the
  // Mac app keeps its native folder dialog for the project folder.
  async function choosePath(kind,current){
    const response=await fetch('/api/pick',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({kind,current}),cache:'no-store',signal:AbortSignal.timeout(610000)});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||result.ok!==true)throw Error(result.detail||tr('Окно выбора не открылось. Вставьте путь вручную.'));
    return result;
  }
  async function requestPath(kind,current){return (await choosePath(kind,current)).path;}
  function pickerError(error){return error.name==='TimeoutError'?tr('Окно выбора не ответило. Вставьте путь вручную.'):error.message;}
  async function pick(field,kind,status,stillCurrent=()=>true){
    const input=$(field);$(status).textContent='';
    try{
      const path=await requestPath(kind,input.value.trim());
      if(!stillCurrent())return;
      if(path&&path!==input.value){input.value=path;input.dispatchEvent(new Event('change'));}
      $(status).textContent='';
    }catch(error){if(stillCurrent())$(status).textContent=pickerError(error);}
  }
  // The Mac shell's folder picker answers here, into the field that asked.
  let folderTarget='project-folder',folderTargetProject='';
  window.messengerFolderPicked=path=>{
    if(typeof path!=='string'||!path)return;
    if(folderTarget==='project-page-folder'&&projectSettingsView()?.project!==folderTargetProject)return;
    $(folderTarget).value=path;
    $(folderTarget).dispatchEvent(new Event(folderTarget==='project-page-folder'?'change':'input'));
  };
  // The window names a build the short way, «v0.41» for 0.0.0-preview.41
  // (owner); the release tag stays as it is because updates compare it. The
  // Mac app already reports the short form (0.58).
  function versionName(version){
    const preview=version.match(/^0\.0\.0-preview\.(\d+)$/);
    if(preview)return 'v0.'+preview[1];
    const release=version.match(/^([1-9]\d*\.\d+\.\d+)-preview\.\d+$/);
    return release?'v'+release[1].replace(/\.0$/,''):version?'v'+version:'';
  }
  function versionText(installed){return versionName(installed);}
  // The signed build number orders updates even when their display names
  // are identical. Older peer reports can use the short 0.N form.
  function updateBuildNumber(version){
    const match=String(version).match(/^v?(?:\d+\.\d+\.\d+-preview\.|0\.)(\d+)$/);
    return match?Number(match[1]):0;
  }
  function isStableVersion(version){return /^v?(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version);}
  function supportsUpdateBuild(version,minimum){return isStableVersion(version)||updateBuildNumber(version)>=minimum;}
  function versionRank(version){
    const v=versionName(String(version||'').replace(/^v/,'')).replace(/^v/,'');
    return v.split(/[.-]/).map(x=>Number(x)||0);
  }
  function versionOlder(a,b){
    if(!a||!b)return false;
    const aBuild=updateBuildNumber(a),bBuild=updateBuildNumber(b);
    if(aBuild&&bBuild)return aBuild<bBuild;
    if(aBuild&&isStableVersion(b))return true;
    if(bBuild&&isStableVersion(a))return false;
    const x=versionRank(a),y=versionRank(b);
    for(let i=0;i<Math.max(x.length,y.length);i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)<(y[i]||0);}
    return false;
  }
  // A local or peer build may come from an unpublished preview. Only the
  // release check or updater can establish a version to offer to peers.
  let knownUpdate='';
  let updateCheckScope='',checkedLocalUpdate='';
  let checkedNetwork=null,sendingNetworkUpdates=false;
  function currentNetworkCheck(check){
    return check&&check.network===updateNetwork()&&networkCheckAvailable()&&check.version===knownUpdate;
  }
  function localUpdateAvailable(version){
    return !!version&&checkedLocalUpdate===version&&versionOlder(localInstalledVersion,version)&&
      !localUpdateRunning()&&!updateInProgress(updateMark(null));
  }
  function networkUpdateTargets(check){
    if(!currentNetworkCheck(check))return [];
    const targets=(server.peers||[]).filter(peer=>peerUpdateStatus(peer,check.version).available)
      .sort((a,b)=>Number(!!a.host)-Number(!!b.host)).map(peer=>({id:peer.id,name:peer.name||tr('Компьютер')}));
    // Dispatch to peers before this window's own updater can restart it.
    if(localUpdateAvailable(check.version))targets.push({id:null,name:view?.computer_name||tr('Этот компьютер')});
    return targets;
  }
  function renderNetworkInstall(){
    if(!currentNetworkCheck(checkedNetwork))checkedNetwork=null;
    const install=$('network-update-install');
    install.hidden=!networkUpdateTargets(checkedNetwork).length;
    install.disabled=sendingNetworkUpdates||serverBusy||!!updateCheckScope;
  }
  function confirmNetworkInstall(){
    const check=checkedNetwork,targets=networkUpdateTargets(check);
    if(!targets.length||sendingNetworkUpdates||updateCheckScope)return;
    const names=targets.map(target=>target.name).join(', ');
    const label=tr('Установить обновления');
    askConfirm(label+'?',tr('Компьютеры для обновления: ')+names,label,async()=>{
      if(checkedNetwork!==check||sendingNetworkUpdates)return;
      checkedNetwork=null;
      sendingNetworkUpdates=true;
      renderManualUpdateControls();
      try{
        if(!await loadServer()||!currentNetworkCheck(check)){
          updateNotice('info',tr('Пропущено: состояние изменилось'));
          return;
        }
        let sent=0;
        for(const target of targets){
          if(!currentNetworkCheck(check))break;
          if(target.id===null){
            if(localUpdateAvailable(check.version)){startCheckedLocalUpdate();sent++;}
          }else{
            const peer=server.peers.find(item=>item.id===target.id);
            if(peer&&peerUpdateStatus(peer,check.version).available&&!await requestUpdate(peer))sent++;
          }
        }
        updateNotice('info',tr('Отправлено запросов на обновление: ')+sent+'/'+targets.length);
      }finally{
        sendingNetworkUpdates=false;
        renderManualUpdateControls();
      }
    },true);
  }
  function localUpdateRunning(){return !!(updateRun&&!updateRun.error);}
  function renderManualUpdateControls(installed=''){
    if(installed)localInstalledVersion=installed;
    renderNetworkRoster();
    const disabled=!!updateCheckScope||sendingNetworkUpdates||localUpdateRunning()||updateInProgress(updateMark(null));
    const menuCheck=$('settings-menu-update');
    menuCheck.lastElementChild.textContent=updateCheckScope==='local'?tr('Проверка обновлений…'):tr('Проверить обновления');
    menuCheck.disabled=disabled;
    const available=networkCheckAvailable(),networkCheck=$('network-update-check');
    $('network-updates').hidden=!available;
    networkCheck.textContent=updateCheckScope==='network'?tr('Проверка обновлений…'):tr('Проверить');
    networkCheck.disabled=!available||serverBusy||disabled;
    renderNetworkInstall();
    renderDeviceMenuFooter();
  }
  async function manualUpdateCheck(scope){
    if(updateCheckScope||sendingNetworkUpdates||localUpdateRunning()||(scope==='network'&&!networkCheckAvailable()))return;
    if(scope==='network')checkedNetwork=null;
    const network=updateNetwork();
    const target=scope==='local'?null:server?.peers?.find(peer=>peer.id===scope);
    updateCheckScope=scope;
    renderManualUpdateControls();
    updateNotice('updating',tr('Проверка обновлений…'),target?.name||'');
    try{
      const result=await postAPI('/api/update-check',{},24500);
      const published=result.version;
      if(typeof published!=='string'||!published)throw Error(tr('Не удалось проверить обновления.'));
      if(scope==='local'||scope==='network'){
        if(typeof result.installed_version!=='string'||!result.installed_version)throw Error(tr('Версия неизвестна'));
        if(scope==='network'&&(!await loadServer()||!networkCheckAvailable()||updateNetwork()!==network))throw Error(tr('Сеть недоступна.'));
        renderManualUpdateControls(result.installed_version);
        checkedLocalUpdate=versionOlder(result.installed_version,published)?published:'';
        if(scope==='network'){
          checkedNetwork={network,version:published};
          const outdated=(server?.peers||[]).filter(peer=>peerUpdateStatus(peer,published).available).length;
          updateNotice('info',tr('Проверка обновлений завершена'),tr('Компьютеров с доступным обновлением: ')+(outdated+Number(!!checkedLocalUpdate)));
        }else if(checkedLocalUpdate)updateNotice('info',tr('Доступна версия ')+versionName(published),'',startCheckedLocalUpdate);
        else updateNotice('info',tr('Установлена последняя версия'));
      }else{
        await loadServer();
        if(!network||updateNetwork()!==network)throw Error(tr('Сеть недоступна.'));
        const peer=server?.peers?.find(item=>item.id===scope);
        if(!peer||!peerFresh(peer))throw Error(tr('Компьютер не в сети.'));
        const checked=peerUpdateStatus(peer,published);
        const action=checked.available?()=>{
          const current=server?.peers?.find(item=>item.id===scope);
          if(updateNetwork()===network&&current&&peerUpdateStatus(current,published).available)confirmPeerUpdate(current,versionName(published));
          else updateNotice('info',tr('Пропущено: состояние изменилось'));
        }:null;
        updateNotice('info',checked.available?tr('Доступна версия ')+versionName(published):checked.status,peer.name,action);
      }
      knownUpdate=published;
      renderMachines();
    }catch(error){
      const title=tr('Не удалось проверить обновления');
      const detail=error.message===tr('Не удалось проверить обновления.')?'':tr(error.message);
      updateNotice('bad',title,detail);
    }finally{
      updateCheckScope='';
      renderManualUpdateControls();
    }
  }
  function startCheckedLocalUpdate(){
    if(!checkedLocalUpdate||updateCheckScope||updateInProgress(updateMark(null))||localUpdateRunning())return;
    if(window.webkit?.messageHandlers?.updates)startMacUpdate(checkedLocalUpdate,true);
    else void startUpdate(checkedLocalUpdate,true);
  }
  function peerUpdateStatus(peer,published){
    const installed=peerInstalledVersion(peer);
    if(!peerFresh(peer)||peer.reconnecting)return {status:tr('Не в сети')};
    if(updateInProgress(updateMark(peer)))return {status:tr('Обновление уже идёт')};
    if(!installed||installed==='dev')return {status:tr('Версия неизвестна')};
    if(versionOlder(installed,published))return {available:true};
    return {status:tr('Установлена последняя версия')};
  }
  $('network-update-install').onclick=confirmNetworkInstall;
  $('network-update-check').onclick=()=>void manualUpdateCheck('network');
  // The update icon names the action or shows its active progress.
  function updateTip(version,busy){
    let text=busy==='installing'?tr('Обновление устанавливается'):busy?tr('Обновление загружается'):version?tr('Обновить версию'):tr('Обновить');
    if(busy==='downloading'&&updateProgress)text=tr('Загружается обновление')+(updateProgress.version?' '+versionName(updateProgress.version):'')+': '+Math.floor(100*updateProgress.done/updateProgress.total)+'%';
    $('app-update-button').title=text;$('app-update-button').setAttribute('aria-label',text);
  }
  // The download helper writes progress for the dialog. The window checks
  // often while a transfer is visible and rarely otherwise.
  let updateProgress=null,progressTimer=0;
  async function pollUpdateProgress(){
    clearTimeout(progressTimer);
    let next=null;
    try{const r=await api('/api/update-progress');if(r?.downloading&&r.total>0)next={version:String(r.version||''),done:Number(r.done)||0,total:Number(r.total)};}catch(_){}
    const changed=!!next!==!!updateProgress;
    updateProgress=next;
    // The Mac downloads from GitHub before Sparkle installs: the run shows
    // that download (T-213), and progress keeps it from looking stuck.
    if(next&&updateRun?.mac&&!updateRun.error&&updateRun.phase==='downloading'){updateRun.done=next.done;updateRun.total=next.total;if(next.version)updateRun.version=next.version;macRunQuiet();renderMacRun();}
    else if(window.webkit?.messageHandlers?.updates){if(changed||next)renderMacUpdate();}
    else if(changed&&selfUpdate)renderSelfUpdate();
    else renderUpdateDialog();
    // A download that just ended may have made an update ready: ask again.
    if(changed&&!next&&!window.webkit?.messageHandlers?.updates)loadSelfUpdate();
    progressTimer=setTimeout(pollUpdateProgress,next?400:document.hidden?15000:2500);
  }
  let macUpdate=null;
  window.messengerUpdateStatus = status => {
    if(!window.webkit?.messageHandlers?.updates)return;
    macUpdate=status||{};renderMacUpdate();
    if(macUpdate.checking)pollUpdateProgress();
  };
  function renderMacUpdate(){
    const status=macUpdate||{};
    const version=typeof status?.version==='string'?status.version:'';
    const installed=typeof status?.installedVersion==='string'?status.installedVersion:'';
    const run=updateRun?.mac?updateRun:null;
    let busy='';
    if(run&&!run.error)busy=run.phase==='restarting'?'installing':run.phase;
    if(!run&&status.checking&&updateProgress&&version)busy='downloading';
    const button=$('app-update-button');
    $('app-installed-version').hidden=!installed;
    $('app-installed-version').title=installed?tr('Версия ')+versionName(installed).slice(1):'';
    const releaseChanged=version&&(!knownUpdate||versionOlder(knownUpdate,version));
    if(releaseChanged)knownUpdate=version;
    $('app-update-version').hidden=true;button.hidden=!version&&!busy;
    $('app-installed-version').textContent=versionText(installed);
    updateTip(version,busy);
    button.classList.toggle('am-update-active',!!busy);
    button.disabled=!!busy;
    renderManualUpdateControls(installed);
    if(releaseChanged)renderMachines();
  }
  // Windows and Linux: the program updates itself from the window (D-048).
  let selfUpdate=null,selfUpdateBusy=false,selfUpdateTimer=0;
  function renderSelfUpdate(){
    const s=selfUpdate;if(!s)return;
    const installed=typeof s.installed_version==='string'?s.installed_version:'';
    $('app-installed-version').hidden=!installed;
    $('app-installed-version').title=installed?tr('Версия ')+versionName(installed).slice(1):'';
    const version=typeof s.version==='string'?s.version:'';
    // The dialog shows the progress after the owner presses the button.
    const offered=(s.state==='available'||s.state==='found')&&!!version;
    const releaseChanged=offered&&(!knownUpdate||versionOlder(knownUpdate,version));
    if(releaseChanged)knownUpdate=version;
    const installing=selfUpdateBusy||s.state==='installing'||s.state==='downloading';
    const done=s.state==='installed',shown=offered||installing||done||!!s.message;
    // The arrow while an update waits (owner, T-056, T-066). A line appears
    // only for an error or after the update.
    $('app-update-version').hidden=!s.message&&!done;$('app-update-button').hidden=!shown||done;
    $('app-installed-version').textContent=versionText(installed);
    $('app-update-version').textContent=s.message||(done?tr('Обновлено. Окно откроется заново.'):'');
    updateTip(version,s.state==='downloading'?'downloading':installing?'installing':'');
    $('app-update-button').disabled=installing;
    renderManualUpdateControls(installed);
    if(releaseChanged)renderMachines();
    renderUpdateDialog();
  }
  async function loadSelfUpdate(){
    if(window.webkit?.messageHandlers?.updates||selfUpdateBusy)return;
    try{const s=await api('/api/self-update');selfUpdate={...s,message:selfUpdate?.message||''};renderSelfUpdate();}
    catch(_){if(!selfUpdate&&selfUpdateTimer){clearInterval(selfUpdateTimer);selfUpdateTimer=0;}}
  }
  // Windows and Linux: one button downloads, installs and restarts, and a
  // dialog shows each step (owner, 2026-11-15: a download first and the same
  // icon again after it was confusing).
  let updateRun=null,updateRunTimer=0;
  function renderUpdateRunNotice(title,step){
    if(!updateRun.global)return;
    const text=updateRun.error||step;
    const signature=title+'\n'+text;
    if(signature===updateRun.noticeSignature)return;
    updateRun.noticeSignature=signature;
    updateNotice(updateRun.error?'bad':'updating',title,text);
  }
  function renderUpdateDialog(){
    if(!updateRun)return;
    if(updateRun.mac){renderMacRun();return;}
    const s=selfUpdate||{},p=updateProgress,state=s.state||'';
    if(s.version)updateRun.version=s.version;
    if(state==='downloading'||state==='installing'||state==='installed')updateRun.busy=true;
    // Back to offered after the run began: the install failed and the old
    // program stayed. Seen twice, so the instant between download and
    // install is not mistaken for it.
    if(!updateRun.error&&updateRun.busy&&(state==='failed'||state==='found'||state==='available'||state==='idle')){
      updateRun.back=(updateRun.back||0)+1;
      if(state==='failed'||updateRun.back>=2)updateRun.error=s.error||tr('Обновление не установлено. Программа осталась прежней.');
    }else if(state!=='failed')updateRun.back=0;
    $('update-title').textContent=tr('Обновление')+(updateRun.version?' '+versionName(updateRun.version):'');
    let step,share;
    if(updateRun.error){step=tr('Не удалось обновить');share=0;}
    else if(state==='installed'){step=tr('Перезапуск…');share=1;}
    else if(state==='installing'){step=tr('Установка…');share=1;}
    else if(p&&p.total>0){share=Math.min(1,p.done/p.total);step=tr('Загрузка…')+' '+Math.floor(100*share)+'%';}
    else{step=tr('Загрузка…');share=0;}
    $('update-step').textContent=step;
    renderUpdateRunNotice($('update-title').textContent,step);
    $('update-bar-fill').style.setProperty('--am-update-share',String(share));
    $('update-error').textContent=updateRun.error||'';$('update-error').hidden=!updateRun.error;
    $('update-actions').hidden=!updateRun.error;
    if(updateRun.error){clearTimeout(updateRunTimer);updateRunTimer=0;}
  }
  async function followUpdate(){
    clearTimeout(updateRunTimer);
    if(!updateRun||updateRun.error)return;
    try{const s=await api('/api/self-update');selfUpdate={...s,message:''};renderSelfUpdate();}catch(_){}
    if(!updateRun||updateRun.error)return;
    pollUpdateProgress();
    updateRunTimer=setTimeout(followUpdate,500);
  }
  async function startUpdate(version='',global=false){
    if(!updateRun||global)updateRun={version:version||selfUpdate?.version||'',global};
    Object.assign(updateRun,{error:'',busy:false,back:0});
    if(!updateRun.global&&!$('update-dialog').open)$('update-dialog').showModal();
    renderUpdateDialog();
    try{
      const r=await postAPI('/api/self-update',{action:'update'},15000);
      if(selfUpdate)selfUpdate.state=r.state||'downloading';
      updateRun.busy=true;
    }catch(error){updateRun.error=error.message;renderUpdateDialog();return;}
    renderSelfUpdate();followUpdate();
  }
  // A Mac: the app's updater does the same steps and reports each one
  // (T-199); Sparkle shows no window of its own.
  function renderMacRun(){
    const r=updateRun;
    renderMacUpdate();
    $('update-title').textContent=tr('Обновление')+(r.version?' '+versionName(r.version):'');
    let step,share;
    if(r.error){step=tr('Не удалось обновить');share=0;}
    else if(r.phase==='restarting'){step=tr('Перезапуск…');share=1;}
    else if(r.phase==='installing'){step=tr('Установка…');share=1;}
    else if(r.total>0){share=Math.min(1,r.done/r.total);step=tr('Загрузка…')+' '+Math.floor(100*share)+'%';}
    else{step=tr('Загрузка…');share=0;}
    $('update-step').textContent=step;
    renderUpdateRunNotice($('update-title').textContent,step);
    $('update-bar-fill').style.setProperty('--am-update-share',String(share));
    $('update-error').textContent=r.error||'';$('update-error').hidden=!r.error;
    $('update-actions').hidden=!r.error;
  }
  // Without any word from the app for two minutes the dialog says so and
  // can be closed; nothing is retried.
  function macRunQuiet(){
    clearTimeout(updateRunTimer);
    updateRunTimer=setTimeout(()=>{if(updateRun?.mac&&!updateRun.error&&updateRun.phase!=='restarting'){updateRun.error=tr('Обновление не ответило. Программа осталась прежней.');renderMacRun();}},120000);
  }
  window.messengerUpdateRun=state=>{
    if(!state)return;
    // The menu's «Обновить» starts a run without the page's button (T-213).
    if(!updateRun?.mac){if(state.phase==='error')return;updateRun={mac:true,version:'',phase:'downloading',done:0,total:0,error:''};if(!$('update-dialog').open)$('update-dialog').showModal();}
    if(typeof state.version==='string'&&state.version)updateRun.version=state.version;
    updateRun.phase=String(state.phase||'');
    updateRun.done=Number(state.done)||0;updateRun.total=Number(state.total)||0;
    updateRun.error=updateRun.phase==='error'?String(state.error||tr('Обновление не установлено. Программа осталась прежней.')):'';
    if(updateRun.error)clearTimeout(updateRunTimer);else macRunQuiet();
    renderMacRun();
  };
  function startMacUpdate(version='',global=false){
    updateRun={mac:true,version:version||macUpdate?.version||'',global,phase:'downloading',done:0,total:0,error:''};
    if(!global&&!$('update-dialog').open)$('update-dialog').showModal();
    renderMacRun();macRunQuiet();
    window.webkit.messageHandlers.updates.postMessage('install');
  }
  $('update-retry').addEventListener('click',()=>updateRun?.mac?startMacUpdate():startUpdate());
  $('update-close').addEventListener('click',()=>{updateRun=null;clearTimeout(updateRunTimer);$('update-dialog').close();loadSelfUpdate();});
  // The download and the install are not cancelled halfway.
  $('update-dialog').addEventListener('cancel',event=>{if(!updateRun?.error)event.preventDefault();else{updateRun=null;}});
  $('app-update-button').addEventListener('click',()=>{
    if(window.webkit?.messageHandlers?.updates)startMacUpdate();
    else startUpdate();
  });
  $('app-update-button').append(updateProgressIcon());
  if(!paneHost){
    if(!window.webkit?.messageHandlers?.updates){selfUpdateTimer=setInterval(loadSelfUpdate,60000);loadSelfUpdate();}
    pollUpdateProgress();
  }
  root.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>show(b.dataset.tab)));
  $('list-toggle').addEventListener('click',()=>{
    const expanded=$('list-toggle').getAttribute('aria-expanded')!=='true';
    $('list-toggle').setAttribute('aria-expanded',String(expanded));
    const label=taskSidebarPreview?(expanded?tr('Скрыть архив'):tr('Показать архив')):(expanded?tr('Скрыть список задач'):tr('Показать список задач'));$('list-toggle').setAttribute('aria-label',label);$('list-toggle').title=label;
    $('task-panel').hidden=!expanded;$('task-layout').classList.toggle('am-queue-collapsed',!expanded);
    syncPaneExpansion();
  });
  if(taskSidebarPreview){
    const toggle=$('list-toggle'),label=tr('Показать архив');
    const toolbar=el('header',undefined,'am-task-toolbar');
    mainPaneExpand=paneExpandButton(()=>paneBoard?paneActive?.cell:$('task-layout').querySelector(':scope > .am-chat'));
    toolbar.append($('task-head'),mainPaneExpand,toggle);
    $('task-layout').prepend(toolbar);
    installPaneDropTargets();
    toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label',label);toggle.title=label;
    $('task-panel').setAttribute('aria-label',tr('Архив'));$('task-list-heading').textContent=tr('Архив');
    const plus=$('task-new');
    plus.hidden=false;
    plus.addEventListener('click',()=>{
      show('tasks');
      if(draftOpen){$('task-draft-text').focus();return;}
      openTaskDraft();loadServer();
    });
  }
  function selectProject(name,task='',computer,shared=null,title='',initialFeed=null){
    saveFeedPosition();
    taskWorkspaceCleared=false;
    if(draftOpen)closeTaskDraft();
    if(!taskSidebarPreview&&(!combinedTasks()||computer!==''))taskHistories.clear();
    setProject(name,computer);remember('messenger-project',name);
    paneActive=shared?null:taskPanes.get(task)||null;
    selectedTask=task;selectedShared=shared;feed=initialFeed;feedSignature='';viewSignature='';topTaskScope='';
    openingChat=title?{project,task,shared,title}:null;
    if($('device-menu')?.matches(':popover-open'))$('device-menu').hidePopover();
    renderProjects();renderMachines();if(tab==='agents')renderAgents();renderTaskList();renderThread();loadProjectActivity();refresh();
  }
  $('split-projects').addEventListener('click',()=>{
    if(splitProjects.length){
      remember('messenger-second-project',passiveProject());
      updateSplitProjects([]);
    }else{
      const options=(view?.projects||[]).filter(p=>p.name!==project);
      if(!project||!options.length)return;
      const saved=recall('messenger-second-project');
      updateSplitProjects([project,options.find(p=>p.name===saved)?.name||options[0].name]);
    }
    renderProjects();renderMachines();renderTaskList();loadProjectActivity();
  });
  for(const [index,id] of ['project-select','project-select-second'].entries()){
    $(id).addEventListener('change',()=>{
      const name=$(id).value;
      if(name==='__new'){renderProjects();openProjectDialog();return;}
      if(taskSidebarPreview){
        sidebarProject=name==='__all'?'':name;
        if(sidebarProject&&sidebarProject!==project&&!draftOpen)selectProject(sidebarProject);
        else{renderProjects();renderMachines();renderTaskList();loadProjectActivity();}
        return;
      }
      if(!name)return;
      if(!splitProjects.length){selectProject(name);return;}
      if(splitProjects[index]===name)return;
      const active=splitProjects[index]===project;
      const next=[...splitProjects];next[index]=name;
      updateSplitProjects(next);
      if(active)selectProject(name);
      else{renderProjects();renderMachines();renderTaskList();loadProjectActivity();}
      remember('messenger-second-project',passiveProject());
    });
  }
  $('agent-filter').addEventListener('change',()=>{taskHistories.clear();renderTaskList();loadProjectActivity();if(view?.history_paged)refresh();});
  // The sidebar and the task list are as wide as the owner drags them (T-063).
  // A double click or Home restores the usual width; the width is remembered.
  function splitter(pane,name,variable,usual,min,max,side){
    const handle=el('div',undefined,'am-splitter');
    handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');handle.tabIndex=0;
    handle.title=tr('Потяните, чтобы изменить ширину. Дважды щёлкните, чтобы восстановить исходную ширину.');
    handle.setAttribute('aria-label',name);handle.setAttribute('aria-valuemin',String(min));handle.setAttribute('aria-valuemax',String(max));
    const key='messenger-width-'+variable.slice(5);
    const apply=(px,save)=>{px=Math.round(Math.min(max,Math.max(min,px)));root.style.setProperty(variable,px+'px');handle.setAttribute('aria-valuenow',String(px));if(save)remember(key,px===usual?'':String(px));};
    const saved=Number(recall(key));apply(saved>0?saved:usual,false);
    handle.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;event.preventDefault();handle.setPointerCapture(event.pointerId);
      const startX=event.clientX,startW=pane.getBoundingClientRect().width;
      handle.classList.add('am-dragging');document.body.classList.add('am-resizing');
      const move=e=>apply(startW+side*(e.clientX-startX),false);
      const up=e=>{handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',up);handle.removeEventListener('pointercancel',up);handle.classList.remove('am-dragging');document.body.classList.remove('am-resizing');apply(startW+side*(e.clientX-startX),true);};
      handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',up);handle.addEventListener('pointercancel',up);
    });
    handle.addEventListener('dblclick',()=>apply(usual,true));
    handle.addEventListener('keydown',event=>{
      const now=pane.getBoundingClientRect().width,step=event.shiftKey?64:16;
      if(event.key==='ArrowLeft')apply(now-side*step,true);else if(event.key==='ArrowRight')apply(now+side*step,true);else if(event.key==='Home')apply(usual,true);else return;
      event.preventDefault();
    });
    pane.append(handle);
    return handle;
  }
  const sidebar=root.querySelector('.am-sidebar'),sidebarWidth=tr('Ширина левой панели');
  const sidebarDefault=320;
  splitter(sidebar,sidebarWidth,'--am-nav',taskSidebarPreview?sidebarDefault:248,160,420,1).classList.add('am-nav-splitter');
  splitter(sidebar,sidebarWidth,'--am-nav-split',384,300,480,1).classList.add('am-projects-splitter');
  splitter($('task-panel'),tr('Ширина списка задач'),'--am-queue',taskSidebarPreview?sidebarDefault:290,200,520,-1);
  // A click on empty space in the sidebar shows all computers' tasks again.
  root.querySelector('.am-sidebar').addEventListener('click',event=>{if(computerFilter&&!event.target.closest('.am-machine-card,.am-project,.am-side-bottom,.am-splitter,button,select,input,a,[popover]'))clearComputer();});
  $('shared-compose').addEventListener('submit',e=>{e.preventDefault();sendSharedNote();});
  $('shared-note-text').addEventListener('input',e=>{
    const chat=sharedChat;
    if(!chat)return;
    saveSharedDraft(chat,e.target.value);
    if(chat.sendStatus!=='unconfirmed')chat.sendStatus='';
    sizeComposer(e.target);renderSharedComposer(chat);
  });
  $('shared-note-text').addEventListener('keydown',e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();sendSharedNote();}
  });
  $('answer-text').addEventListener('input',()=>{sizeAnswer();answerControls();});
  $('answer-send').addEventListener('click',sendAnswer);
  // Enter sends; Shift+Enter adds a line. An IME composition keeps its Enter.
  $('task-stop').addEventListener('click',stopSelectedTask);
  $('lost-close').addEventListener('click',()=>closeHere());
  document.addEventListener('keydown',e=>{
    const task=selectedTaskRow();
    if(tab==='tasks'&&e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing&&task&&canStopTask(task)&&!stopProgress(task)&&!$('compose').hidden&&!$('compose').inert&&
      !document.querySelector('dialog[open], [popover]:popover-open:not(.am-button-tooltip)')&&
      !e.target.closest?.('[role=listbox],[aria-expanded=true],.am-pane-toolbar,.am-pane-cell')){
      e.preventDefault();stopSelectedTask();
    }
  });
  $('answer-text').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();sendAnswer();}});
  $('project-dialog-close').addEventListener('click',()=>$('project-dialog').close());
  const settingsTrigger=$('settings-open'),settingsMenu=$('settings-menu');
  const settingsDialog=$('settings-dialog');
  let settingsPointerDismissal=false,settingsMenuPointerDismissal=false;
  const settingsMenuItems=()=>[...settingsMenu.querySelectorAll('button:not(:disabled)')];
  const positionSettingsMenu=()=>positionPopover(settingsMenu,settingsTrigger,null,false,true);
  function toggleSettingsMenu(keyboard){
    settingsMenuPointerDismissal=false;
    if(settingsMenu.matches(':popover-open')){settingsMenu.hidePopover();return;}
    settingsMenu.showPopover();
    positionSettingsMenu();
    (keyboard?settingsMenuItems()[0]:settingsMenu).focus({preventScroll:true});
  }
  settingsMenu.tabIndex=-1;
  settingsTrigger.addEventListener('click',event=>toggleSettingsMenu(event.detail===0));
  settingsTrigger.addEventListener('keydown',event=>{
    if(event.key!=='ArrowDown')return;
    event.preventDefault();
    if(!settingsMenu.matches(':popover-open'))toggleSettingsMenu(true);
  });
  document.addEventListener('pointerdown',event=>{
    if(settingsMenu.matches(':popover-open')&&!settingsMenu.contains(event.target)&&!settingsTrigger.contains(event.target)){
      settingsMenuPointerDismissal=true;
    }
  },true);
  settingsMenu.addEventListener('toggle',()=>{
    const open=settingsMenu.matches(':popover-open');
    settingsTrigger.setAttribute('aria-expanded',String(open));
    if(!open&&settingsMenuPointerDismissal)settingsTrigger.blur();
  });
  settingsMenu.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!event.isComposing){
      event.preventDefault();event.stopPropagation();
      settingsMenuPointerDismissal=false;
      settingsMenu.hidePopover();settingsTrigger.focus();return;
    }
    const direction=event.key==='ArrowDown'?1:event.key==='ArrowUp'?-1:0;
    if(!direction)return;
    event.preventDefault();
    const entries=settingsMenuItems(),index=entries.indexOf(document.activeElement);
    entries[(index+direction+entries.length)%entries.length].focus();
  });
  window.addEventListener('resize',()=>{if(settingsMenu.matches(':popover-open'))positionSettingsMenu();});
  const openSettingsAction=$('settings-menu-open');
  openSettingsAction.prepend(settingsTrigger.querySelector('svg').cloneNode(true));
  function chooseSettingsAction(action){
    settingsMenuPointerDismissal=false;
    settingsMenu.hidePopover();
    settingsTrigger.focus();
    action();
  }
  $('settings-menu-update').addEventListener('click',()=>chooseSettingsAction(()=>void manualUpdateCheck('local')));
  openSettingsAction.addEventListener('click',()=>chooseSettingsAction(()=>{
    $('auto-update-status').textContent='';
    if(taskSidebarPreview)show('project');
    else{$('settings-dialog').showModal();renderNotices();loadServer();}
  }));
  settingsDialog.addEventListener('close',renderNotices);
  settingsDialog.addEventListener('close',()=>{if(tab==='voice')composerDictation?.cancel();});
  settingsDialog.addEventListener('close',()=>{if(settingsPointerDismissal)settingsTrigger.blur();});
  const microphonePaths=['M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z','M5 10v1a7 7 0 0 0 14 0v-1M12 18v3M9 21h6'];
  const composerMicrophonePaths=['M12 3a3.5 3.5 0 0 0-3.5 3.5v5a3.5 3.5 0 0 0 7 0v-5A3.5 3.5 0 0 0 12 3Z','M5 11v1a7 7 0 0 0 14 0v-1M12 19v3'];
  const speechPaths=['M3 9h4l5-4v14l-5-4H3zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14'];
  const pauseSpeechPaths=['M9 5H6v14h3zM18 5h-3v14h3z'];
  const resumeSpeechPaths=['M8 5v14l11-7z'];
  const settingsBody=settingsDialog.querySelector('.am-dialog-body');
  const preferencesPanel=settingsBody.querySelector('.am-prefs');
  if(taskSidebarPreview){
    const dialog=settingsDialog;
    const panel=el('div',undefined,'am-settings');
    const card=el('div',undefined,'am-card');
    card.append(preferencesPanel);
    panel.append(el('h2',tr('Общие')),card);
    $('settings-page').append(panel);
    const layout=el('div',undefined,'am-settings-layout');
    const sections=el('nav',undefined,'am-settings-nav');
    const views=el('div',undefined,'am-settings-views');
    sections.setAttribute('aria-label',tr('Разделы'));
    $('settings-general').hidden=false;
    const sectionIcons=[
      ['project',svgIcon(['M4 6h5l2 2h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z'])],
      ['agents',svgIcon(['M7 7h10a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-5a4 4 0 0 1 4-4ZM12 7V3m-2 0h4M8.5 12v1m7-1v1M10 16.5h4'])],
      ['server',svgIcon(['M9 2h6v5H9zM12 7v5M5 16v-4h14v4M2 16h6v5H2zM16 16h6v5h-6z'])],
      ['settings',$('settings-open').querySelector('svg').cloneNode(true)],
    ];
    for(const [section,icon] of sectionIcons){
      const button=root.querySelector(`.am-tabs [data-tab=${section}]`);
      button.prepend(icon);
      sections.append(button);
      views.append(root.querySelector(`[data-screen=${section}]`));
    }
    sections.querySelector('[data-tab=settings]').before(el('hr',undefined,'am-settings-nav-divider'));
    if(nativeHandlers?.composerDictation){
      const voiceTab=el('button',tr('Диктовка'),'am-tab');
      voiceTab.type='button';voiceTab.dataset.tab='voice';voiceTab.setAttribute('aria-pressed','false');
      voiceTab.prepend(svgIcon(microphonePaths));
      voiceTab.addEventListener('click',()=>show('voice'));
      sections.append(voiceTab);
      views.append($('voice-page'));
    }
    for(const [section,label,paths] of [
      ['speech',tr('Озвучка'),speechPaths],
      ['notifications',tr('Уведомления'),['M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4']]
    ]){
      if(section==='speech'&&!nativeHandlers?.conversationAudio&&!hasDesktopSpeech)continue;
      const button=el('button',label,'am-tab');
      button.type='button';button.dataset.tab=section;
      button.setAttribute('aria-pressed','false');
      button.prepend(svgIcon(paths));
      button.addEventListener('click',()=>show(section));
      sections.append(button);
      views.append($(section+'-page'));
    }
    layout.append(sections,views);
    settingsBody.replaceWith(layout);
    dialog.classList.add('am-settings-wide');
    dialog.addEventListener('close',()=>{
      if(dialog.open)return;
      if(tab!=='stats'){
        if(tab!=='tasks')show('tasks');
        if(!settingsPointerDismissal)settingsTrigger.focus({preventScroll:true});
      }
    });
    const statistics=$('stats-dialog');
    statistics.append(root.querySelector('[data-screen=stats]'));
    $('stats-open').hidden=false;
    $('stats-open').addEventListener('click',()=>show('stats'));
    $('stats-close').addEventListener('click',()=>statistics.close());
    statistics.addEventListener('close',()=>{
      if(!statistics.open&&tab==='stats'){
        show('tasks');
        $('stats-open').focus();
      }
    });
  }
  $('auto-update-toggle').addEventListener('click',toggleAutoUpdate);
  function closeSettings(pointer){
    settingsPointerDismissal=pointer;
    settingsDialog.close();
  }
  settingsDialog.addEventListener('beforetoggle',event=>{
    if(event.newState==='open')settingsPointerDismissal=false;
  });
  $('settings-close').addEventListener('click',event=>closeSettings(event.detail!==0));
  setupPictureViewer();
  $('fb-open').addEventListener('click',()=>chooseSettingsAction(openFeedback));
  $('fb-close').addEventListener('click',()=>$('fb-dialog').close());
  $('fb-save').addEventListener('click',saveFeedback);
  $('fb-export').addEventListener('click',exportFeedback);
  $('fb-clear').addEventListener('click',clearFeedback);
  $('fb-pick').addEventListener('click',()=>$('fb-file').click());
  $('fb-file').addEventListener('change',e=>{fbTake(e.target.files[0]);e.target.value='';});
  $('fb-shot-remove').addEventListener('click',fbClear);
  $('fb-copy').addEventListener('click',async()=>{const b=$('fb-copy');try{await navigator.clipboard.writeText(b.dataset.path||'');b.setAttribute('data-copied','');}catch(_){$('fb-status').textContent=tr('Скопируйте путь вручную: ')+(b.dataset.path||'');}setTimeout(()=>b.removeAttribute('data-copied'),2000);});
  $('fb-dialog').addEventListener('paste',e=>{const f=[...(e.clipboardData?.files||[])].find(x=>x.type.startsWith('image/'));if(f){e.preventDefault();fbTake(f);}});
  const fbShot=$('fb-shot');
  fbShot.addEventListener('dragover',e=>{e.preventDefault();fbShot.classList.add('am-drop');});
  fbShot.addEventListener('dragleave',()=>fbShot.classList.remove('am-drop'));
  fbShot.addEventListener('drop',e=>{e.preventDefault();fbShot.classList.remove('am-drop');fbTake(e.dataTransfer.files[0]);});
  $('invite-close').addEventListener('click',()=>$('invite-dialog').close());
  // A closed invitation is not shown again; a new one can be made at any time.
  // A click on the dimmed area outside an open dialog closes it, like its ✕
  // (owner, T-152). Keep the restart and active update dialogs open.
  for(const dialog of document.querySelectorAll('dialog')){
    if(dialog.id==='restart-dialog')continue;
    let downOutside=false;
    const outside=event=>{const r=dialog.getBoundingClientRect();return event.target===dialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom);};
    dialog.addEventListener('mousedown',event=>{downOutside=outside(event);});
    dialog.addEventListener('click',event=>{
      if(downOutside&&outside(event)&&(dialog.id!=='update-dialog'||updateRun?.error)){
        if(dialog===settingsDialog)closeSettings(true);
        else dialog.close();
      }
      downOutside=false;
    });
  }
  $('invite-dialog').addEventListener('close',()=>{invitation=null;clearInterval(inviteTimer);});
  $('project-save').addEventListener('click',createProject);
  $('project-page-rules').addEventListener('input',()=>{clearTimeout(rulesTimer);rulesTimer=setTimeout(flushProjectRules,800);});
  $('project-page-rules').addEventListener('blur',flushProjectRules);
  $('project-page-name').addEventListener('change',()=>saveProjectField('title'));
  $('project-page-name').addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.isComposing){event.preventDefault();event.currentTarget.blur();}
  });
  $('project-page-folder').addEventListener('change',()=>saveProjectField('folder'));
  $('project-page-folder').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();saveProjectField('folder');}});
  $('project-settings-select').addEventListener('change',event=>selectSettingsProject(event.target.value));
  $('project-settings-retry').addEventListener('click',()=>{if(settingsProject)readProjectSettings(settingsProject);});
  $('project-page-remove').addEventListener('click',()=>{const name=projectSettingsView()?.project;if(name)askRemoveProject(name);});
  $('confirm-go').addEventListener('click',runConfirm);
  $('confirm-cancel').addEventListener('click',()=>$('confirm-dialog').close());
  $('access-toggle').addEventListener('click',toggleAllAccess);
  $('project-pick').addEventListener('click',()=>{folderTarget='project-folder';if(window.webkit?.messageHandlers?.folder)window.webkit.messageHandlers.folder.postMessage('pick');else pick('project-folder','folder','project-status');});
  $('project-page-pick').addEventListener('click',()=>{
    const name=projectSettingsView()?.project;if(!name)return;
    folderTarget='project-page-folder';folderTargetProject=name;
    if(window.webkit?.messageHandlers?.folder)window.webkit.messageHandlers.folder.postMessage('pick');
    else pick('project-page-folder','folder','project-page-status',()=>projectSettingsView()?.project===name);
  });
  framelessWindow();
  macTitlebar();
  $('agent-cli-find').addEventListener('click',()=>installAgent(setupProvider,'find'));
  $('agent-cli-pick').addEventListener('click',()=>pick('agent-cli','file','agent-save-status'));
  $('agent-profile-managed').addEventListener('click',selectManagedAgentProfile);
  $('agent-profile-pick').addEventListener('click',()=>pick('agent-profile','folder','agent-save-status'));
  $('restart-dialog').addEventListener('cancel',event=>{
    event.preventDefault();if(restart.wait){restartWaitDetails=false;renderRestart();}
  });
  $('restart-go').addEventListener('click',()=>{if(restart.ask){restart.wait=true;renderRestart();restartClient(false);}else restartClient(false);});
  $('restart-cut').addEventListener('click',()=>{restart.wait=false;restartClient(true);});
  $('restart-wait-show').addEventListener('click',()=>{restartWaitDetails=true;renderRestart();});
  $('restart-quit').addEventListener('click',()=>{
    if(restart.wait){restartWaitDetails=false;renderRestart();return;}
    window.webkit?.messageHandlers?.app?.postMessage('quit');
  });
  $('restart-copy').addEventListener('click',async()=>{const b=$('restart-copy');try{await navigator.clipboard.writeText(shutdownCommand());b.textContent=tr('Скопировано');}catch(_){b.textContent=tr('Не удалось скопировать');}setTimeout(()=>b.textContent=tr('Скопировать команду'),2000);});
  $('agent-setup-close').addEventListener('click',()=>$('agent-setup').close());
  $('agent-setup').addEventListener('close',renderToasts);
  $('agent-cli').addEventListener('change',()=>saveAgentPaths());
  $('agent-profile').addEventListener('change',()=>saveAgentPaths(true));
  $('agent-models-open').addEventListener('click',openModelPicker);
  modelSearch.addEventListener('input',()=>{renderModelOptions();$('agent-model-options').scrollTop=0;});
  $('agent-model-save').addEventListener('click',saveAgentModels);
  $('agent-model-cancel').addEventListener('click',()=>modelPicker.close());
  modelPicker.addEventListener('cancel',event=>{if(modelEdit?.busy)event.preventDefault();});
  modelPicker.addEventListener('close',()=>{if(!modelPicker.open)modelEdit=null;});
  $('host-scope').addEventListener('change',()=>{serverEdited=true;$('host-public-box').hidden=$('host-scope').value!=='internet';});
  $('host-public').addEventListener('input',()=>{serverEdited=true;});
  $('host-port').addEventListener('input',()=>{serverEdited=true;});
  $('host-enable').addEventListener('click',enableServer);
  $('host-disable').addEventListener('click',()=>serverAction({action:'disable'},'host','').then(r=>{if(r){serverEdited=false;hideInvitation();renderServer();}}));
  $('host-invite').addEventListener('click',invite);
  // The copy icon turns into a check mark once the code is on the clipboard.
  function copyState(state){const b=$('invite-copy');b.toggleAttribute('data-copied',state==='done');
    const label=state==='done'?tr('Скопировано'):state==='failed'?tr('Не удалось скопировать — выделите код вручную'):tr('Скопировать');
    b.title=label;b.setAttribute('aria-label',state?label:tr('Скопировать код'));}
  $('invite-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('invite-code').textContent);copyState('done');}catch(_){copyState('failed');}});
  $('member-connect').addEventListener('click',connectServer);
  $('computer-name').addEventListener('input',e=>{e.target.dataset.edited='1';renderServer();});
  // «Имя в сети» saves by itself when the field is left or Enter is pressed;
  // only an error is shown.
  async function renameComputer(){const cn=$('computer-name'),name=cn.value.trim();if(!name||name===view?.computer_name||!cn.dataset.edited)return;if(await serverAction({action:'rename',name},'computer','')){delete cn.dataset.edited;await refresh();renderServer();}}
  $('computer-name').addEventListener('change',renameComputer);
  $('computer-name').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();renameComputer();}});
  $('log-share-toggle').addEventListener('click',()=>{if(!server)return;const on=!server.log_share;serverAction({action:'log_share',on},'accept',on?tr('Координаторы других компьютеров смогут прочитать журнал.'):'');});
  $('net-full-toggle').addEventListener('click',toggleNetAccess);
  $('accept-toggle').addEventListener('click',()=>{if(!server)return;const on=!server.accept;serverAction({action:'accept',on},'accept',on?'':tr('Новые задачи других компьютеров будут отклоняться. Уже принятые продолжат работу.'));});
  $('member-disconnect').addEventListener('click',()=>serverAction({action:'disconnect'},'member',tr('Отключено. Устройство остаётся в списке сервера, пока его там не отзовут.')));
  let serverPolls=0;
  // The sidebar lists devices from the server state, so it is read on every
  // tab, every 15 s outside «Сервер» (as often as computers report).
  // The window's own page menu offers «Перезагрузить», which only reloads
  // the page and reads as restarting the program. It stays where it helps:
  // in text fields and on selected text.
  document.addEventListener('contextmenu',event=>{
    if(event.defaultPrevented||event.target.closest?.('input,textarea,[contenteditable]')||String(window.getSelection?.()||''))return;
    event.preventDefault();
  });
  // T-275: a hidden window asks for the network every minute, not every
  // 5 or 15 s, and catches up when shown.
  if(!paneHost){
    setInterval(()=>{serverPolls++;if(document.hidden?serverPolls%12===0:(tab==='server'||serverPolls%3===0))loadServer();},5000);
    loadServer();
  }
  let initialTheme=window.messengerInitialTheme;
  if(!initialTheme)try{initialTheme=localStorage.getItem('messenger-theme');}catch(_){}
  const sidebarFilterIcon=taskSidebarPreview?computerFilterIcon:null;
  if(taskSidebarPreview){
    $('sidebar-group-control').hidden=false;
    const newProject=$('project-new');
    newProject.hidden=false;
    newProject.addEventListener('click',()=>openProjectDialog());
    enhanceSelect(groupSelect,false,['M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5']);
    groupSelect.addEventListener('change',()=>{remember('kotel-sidebar-group',groupSelect.value);renderMachines();});
  }
  $('lang-select').value=amLang;enhanceSelect($('lang-select'));enhanceSelect($('theme-select'));enhanceSelect($('project-select'),false,sidebarFilterIcon);enhanceSelect($('project-select-second'));enhanceSelect($('agent-filter'),false,sidebarFilterIcon);enhanceSelect($('stats-project'));enhanceSelect($('stats-agent'));enhanceSelect($('stats-model'));enhanceSelect($('host-scope'));enhanceSelect($('host-address'));
  enhanceSelect($('team-policy'));
  enhanceSelect($('project-settings-select'),false,null,$('project-name-control'));
  if(taskSidebarPreview){
    enhanceSelect($('stats-computer'));
    enhanceSelect($('answer-model'),true);
    const draftContextIcons={
      'task-draft-project':closedProjectFolder,
      'task-draft-computer':serverIconPaths
    };
    for(const id of ['task-draft-project','task-draft-computer','task-draft-model']){
      const select=$(id),paths=draftContextIcons[id];
      const trigger=enhanceSelect(select,id==='task-draft-model');
      if(paths)trigger.prepend(svgIcon(paths));
      select.addEventListener('change',()=>{
        if(id==='task-draft-project'&&select.value==='__new'){
          renderTaskDraft(select.dataset.selectedProject);
          openProjectDialog(true);
          $('project-pick').click();
        }else renderTaskDraft();
      });
    }
    setupComposerPaths();
    setupComposerTokens();
    setupComposerCommands();
    $('task-draft').addEventListener('submit',sendTaskDraft);
    $('task-draft-text').addEventListener('input',event=>{
      sizeComposer(event.currentTarget);
      if(draftAttempt?.error)draftAttempt.error='';
      renderTaskDraft();
    });
    $('task-draft-text').addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();$('task-draft').requestSubmit();}
    });
  }
  const voiceMB=new Intl.NumberFormat(amLocale,{style:'unit',unit:'megabyte',maximumFractionDigits:0});
  const voiceGB=new Intl.NumberFormat(amLocale,{style:'unit',unit:'gigabyte',maximumFractionDigits:2});
  const downloadedMB=new Intl.NumberFormat(amLocale,{maximumFractionDigits:0});
  const voicePercent=new Intl.NumberFormat(amLocale,{style:'percent'});
  function voiceSize(bytes){
    return bytes>=1e9?voiceGB.format(bytes/1e9):voiceMB.format(bytes/1e6);
  }
  function downloadNote(node,active,received,total,label,rest){
    let caption=rest;
    if(active){
      const bytes=Math.min(total,Math.max(0,received||0));
      const percent=total>0?Math.floor(100*bytes/total):0;
      caption=total>0?tr('Загрузка, {downloaded} из {total} ({percent})')
        .replace('{downloaded}',downloadedMB.format(bytes/1e6)).replace('{total}',voiceMB.format(total/1e6))
        .replace('{percent}',voicePercent.format(percent/100)):tr('Загрузка…');
      node.setAttribute('role','progressbar');
      node.setAttribute('aria-label',label);
      if(total>0)node.setAttribute('aria-valuenow',String(percent));else node.removeAttribute('aria-valuenow');
      node.setAttribute('aria-valuetext',caption);
    }else{
      for(const attr of ['role','aria-label','aria-valuenow','aria-valuetext'])node.removeAttribute(attr);
    }
    if(node.textContent!==caption){node.textContent=caption;node.dataset.tooltip=caption;}
  }
  function voiceActionIcon(button,action,label,name){
    if(button.dataset.action!==action){
      const cancel=action==='cancel'||action==='cancel-download';
      button.classList.toggle('am-update-cancel',cancel);
      if(cancel)button.replaceChildren(updateProgressIcon(),svgIcon(closeIconPaths));
      else if(action==='download')button.replaceChildren(svgIcon(downloadIconPaths));
      else button.replaceChildren($('archive-clear').querySelector('svg').cloneNode(true));
      button.dataset.action=action;
    }
    button.dataset.tooltip=label;
    button.setAttribute('aria-label',label+' '+name);
  }
  function setupVoiceSettings(send){
    const enabled=$('voice-enabled');
    const note=$('voice-enabled-note');
    const modelList=$('voice-models');
    const currentModel=$('voice-model');
    enhanceSelect(currentModel);
    currentModel.addEventListener('change',()=>{
      if(currentModel.value)send('select',{model:currentModel.value});
    });
    const rows=new Map();
    const descriptions={
      'vosk-small':tr('русский, компактная модель'),
      'vosk-large':tr('русский, выше точность, больше расход памяти'),
    };
    let snapshot=null;
    enabled.addEventListener('click',()=>{
      if(!snapshot?.supported||enabled.getAttribute('aria-disabled')==='true')return;
      enabled.setAttribute('aria-disabled','true');
      send('set-enabled',{enabled:String(!snapshot.enabled)});
    });
    function createRow(model){
      const row=el('div',undefined,'am-setting-row');
      const details=el('div',undefined,'am-access-text am-voice-model-details');
      const title=el('p',undefined,'am-access-title');
      const subtitle=el('p',undefined,'am-access-note');
      details.append(title,subtitle);
      const size=el('span',undefined,'am-small am-muted');
      const button=el('button',undefined,'am-icon-btn am-card-icon');
      button.type='button';
      const item={row,title,subtitle,size,button};
      button.addEventListener('click',()=>{
        if(button.getAttribute('aria-disabled')==='true')return;
        button.setAttribute('aria-disabled','true');
        send(button.dataset.action,{model:model.id});
      });
      row.append(details,size,button);
      modelList.append(row);
      rows.set(model.id,item);
      return item;
    }
    return state=>{
      snapshot=state;
      enabled.disabled=!state.supported;
      enabled.removeAttribute('aria-disabled');
      enabled.setAttribute('aria-checked',String(state.enabled));
      note.textContent=!state.supported?tr('Диктовка недоступна в этой версии Kotel'):
        state.enabled&&!state.ready?tr('Чтобы начать диктовать, загрузите и выберите модель'):
        tr('Речь распознаётся на этом компьютере');
      const choices=state.models.filter(model=>model.state==='installed').map(model=>[model.id,model.name]);
      const selected=choices.some(([id])=>id===state.selected)?state.selected:'';
      const available=choices.length>0;
      if(!selected)choices.unshift(['',available?tr('Выберите модель'):tr('Нет загруженных моделей')]);
      projectOptions(currentModel,choices,selected,!available||!state.supported);
      selectViews.get(currentModel.id).sync();
      $('voice-model-row').hidden=$('voice-models-section').hidden=!state.supported||!state.models.length;
      for(const id of ['voice-shortcut-row','voice-mode-row','voice-microphone'])$(id).hidden=!state.supported;
      $('voice-language-row').hidden=state.modelLanguage==='ru';
      for(const model of state.models){
        const item=rows.get(model.id)||createRow(model);
        const installed=model.state==='installed';
        const downloading=model.state==='downloading';
        const installing=model.state==='installing';
        item.size.textContent=voiceSize(model.size);
        const description=descriptions[model.description];
        const heading=description?model.name+' — '+description:model.name;
        if(item.title.dataset.tooltip!==heading){
          item.title.dataset.tooltip=heading;
          item.title.textContent=model.name;
          if(description)item.title.append(el('span',' — '+description,'am-muted'));
        }
        const removalError=model.removalError==='recording'?tr('Завершите запись перед удалением модели'):
          model.removalError?tr('Не удалось удалить модель'):'';
        const status=item.subtitle;
        status.classList.toggle('am-status-bad',model.state==='error'||!!removalError);
        downloadNote(status,downloading,model.bytesDownloaded,model.size,tr('Загрузка модели')+' '+model.name,
          removalError||(model.state==='error'?tr('Не удалось загрузить модель'):
            installing?tr('Проверка файлов…'):installed?tr('Загружено'):tr('Не загружено')));
        const action=installed?'remove-model':downloading||installing?'cancel-download':'download';
        const label=installed?tr('Удалить модель'):action==='cancel-download'?tr('Отменить загрузку'):
          model.state==='error'?tr('Повторить'):tr('Загрузить');
        voiceActionIcon(item.button,action,label,model.name);
        item.button.removeAttribute('aria-disabled');
      }
    };
  }
  function setupComposerDictation(){
    const bridge=nativeHandlers?.composerDictation;
    if(!bridge)return null;
    const messages={
      recording:tr('Идёт диктовка'),
      processing:tr('Распознаём речь…'),
      'microphone-denied':tr('Разрешите Kotel доступ к микрофону в настройках macOS.'),
      'microphone-unavailable':tr('Микрофон недоступен.'),
      'model-not-ready':tr('Выберите загруженную модель в разделе «Диктовка»'),
      empty:tr('Не удалось расслышать речь'),
      failed:tr('Не удалось распознать речь')
    };
    const targets=[];
    let ready=false;
    let unavailable=tr('Настройте диктовку в разделе «Диктовка»');
    let active=null;
    let microphoneTest=null;
    let heldShortcut=null;
    const mode=$('voice-mode'),language=$('voice-language'),silence=$('voice-silence');
    for(const control of [mode,language,silence]){
      const saved=recall(control.id);
      if([...control.options].some(option=>option.value===saved))control.value=saved;
      enhanceSelect(control);
      control.addEventListener('change',()=>remember(control.id,control.value));
    }
    function sendModelAction(action,params){bridge.postMessage({action,...params});}
    function refreshModels(){sendModelAction('models');}
    const showVoiceSettings=setupVoiceSettings(sendModelAction);
    function context(target){
      const input=target.input;
      if(tab!=='tasks'||input.disabled||input.readOnly||input.closest('[hidden],[inert]'))return '';
      if(input.id==='task-draft-text'){
        return draftOpen&&!draftSending?JSON.stringify(['draft',...['project','computer','model'].map(key=>$('task-draft-'+key).value)]):'';
      }
      return !draftOpen&&!answering&&selectedTask&&$('compose').dataset.task===selectedTask?
        JSON.stringify(['answer',project,selectedTask]):'';
    }
    function paint(target,event=''){
      clearTimeout(target.statusTimer);
      const pressed=active?.target===target;
      const recording=pressed&&event==='recording';
      const processing=pressed&&event==='processing';
      const label=!ready?unavailable:
        recording||processing?tr('Завершить диктовку'):pressed?tr('Отменить диктовку'):tr('Диктовать');
      target.button.disabled=processing||!context(target);
      if(!ready)target.button.setAttribute('aria-disabled','true');
      else target.button.removeAttribute('aria-disabled');
      target.button.setAttribute('aria-pressed',String(pressed&&!processing));
      target.button.setAttribute('aria-label',label);
      target.button.title=label;
      target.display.hidden=!(recording||processing);
      target.meter.hidden=!recording;
      target.caption.textContent=recording||processing?messages[event]:'';
      target.status.textContent=recording||processing?'':messages[event]||'';
      target.status.hidden=!target.status.textContent;
      if(event==='failed'||event==='empty'){
        target.statusTimer=setTimeout(()=>{
          target.status.textContent='';
          target.status.hidden=true;
        },noticeDuration);
      }
      if(target.input.id==='task-draft-text')renderDraftAction();
      else renderAnswerAction();
    }
    function paintLevel(target,level){
      const bars=target.meter.children;
      for(let index=0;index<bars.length-1;index++){
        bars[index].style.setProperty('--am-dictation-level',bars[index+1].style.getPropertyValue('--am-dictation-level'));
      }
      bars[bars.length-1].style.setProperty('--am-dictation-level',String(level/100));
    }
    function send(action,id){
      bridge.postMessage({action,id,language:language.value,silence:Number(silence.value)});
    }
    function cancel(){
      clearMicrophoneTest();
      heldShortcut=null;
      if(!active)return;
      const {id,target}=active;
      active=null;
      paint(target);
      send('cancel',id);
    }
    function sync(){
      for(const target of targets){
        const key=context(target);
        if(active?.target===target&&active.key!==key)cancel();
        if(target.key!==key&&active?.target!==target)paint(target);
        target.key=key;
      }
    }
    function submissionState(input){
      if(active?.target.input===input)return active.submit?'queued':'recording';
    }
    function finishFor(input,submit){
      if(active?.target.input!==input)return false;
      if(submit){
        active.submit=submit;
        paint(active.target,active.event);
      }
      if(active.event==='recording'){
        active.event='processing';
        paint(active.target,'processing');
        send('stop',active.id);
      }else if(!active.event)active.stopOnStart=true;
      return true;
    }
    function start(target){
      const key=context(target);
      if(!ready||!key||active)return false;
      clearMicrophoneTest();
      const {input}=target;
      active={id:crypto.randomUUID(),target,key,event:'',value:input.value,start:input.selectionStart,end:input.selectionEnd};
      for(const bar of target.meter.children)bar.style.removeProperty('--am-dictation-level');
      paint(target);
      send('start',active.id);
      return true;
    }
    const testButton=$('voice-mic-test'),testStatus=$('voice-mic-status');
    const testResult=$('voice-mic-result'),testStop=$('voice-mic-stop'),testTime=$('voice-mic-time');
    const testAudio=$('voice-mic-audio'),testText=$('voice-mic-text');
    const testTranscript=$('voice-mic-transcript');
    let testTimer;
    function endMicrophoneTimer(){
      clearInterval(testTimer);
      testTime.hidden=true;
      testStop.hidden=true;
    }
    function clearMicrophoneTest(){
      const id=microphoneTest;
      finishMicrophoneTest('');
      if(id)send('cancel',id);
      if(!testAudio.hidden){
        testAudio.pause();
        testAudio.controls=false;
        URL.revokeObjectURL(testAudio.src);
        testAudio.removeAttribute('src');
        testAudio.load();
        testAudio.hidden=true;
      }
      testResult.hidden=true;
      testTranscript.hidden=true;
      testText.textContent='';
    }
    function finishMicrophoneTest(event){
      endMicrophoneTimer();
      microphoneTest=null;
      testButton.disabled=false;
      testStatus.textContent=event==='microphone-ready'||event==='text'?tr('Микрофон работает'):messages[event]||'';
    }
    testButton.addEventListener('click',()=>{
      cancel();
      microphoneTest=crypto.randomUUID();
      testButton.disabled=true;
      testResult.hidden=false;
      testStatus.textContent=tr('Подготовка микрофона…');
      send('test-microphone',microphoneTest);
    });
    testStop.addEventListener('click',()=>{
      if(!microphoneTest)return;
      endMicrophoneTimer();
      testStatus.textContent=messages.processing;
      send('stop',microphoneTest);
    });
    for(const input of [$('task-draft-text'),$('answer-text')]){
      const button=el('button',undefined,'am-send-icon am-quiet-button am-dictation-button');
      const status=el('p',undefined,'am-small am-muted am-status-bad am-dictation-status');
      let entry=input.parentElement;
      if(!entry.classList.contains('am-compose-entry')){
        entry=el('div',undefined,'am-compose-entry');
        input.before(entry);
        entry.append(input);
      }
      const display=el('div',undefined,'am-dictation-display');
      const caption=el('span',undefined,'am-small am-muted');
      caption.setAttribute('role','status');
      const meter=el('span',undefined,'am-dictation-meter');
      meter.setAttribute('aria-hidden','true');
      meter.append(...Array.from({length:36},()=>el('span')));
      const cancelButton=el('button',undefined,'am-send-icon am-quiet-button am-dictation-cancel');
      cancelButton.type='button';
      cancelButton.title=tr('Отменить диктовку');
      cancelButton.setAttribute('aria-label',cancelButton.title);
      cancelButton.append(svgIcon(closeIconPaths));
      cancelButton.addEventListener('click',()=>{
        cancel();
        input.focus({preventScroll:true});
      });
      display.append(cancelButton,caption,meter);
      button.type='button';
      const microphoneIcon=svgIcon(composerMicrophonePaths);
      microphoneIcon.classList.add('am-composer-primary-glyph');
      button.append(microphoneIcon);
      status.setAttribute('role','status');
      entry.append(display);
      if(taskSidebarPreview)entry.parentElement.append(button);
      else entry.after(button);
      const statusAnchor=input.form||entry.parentElement;
      statusAnchor.append(status);
      const target={input,button,status,display,caption,meter,key:''};
      targets.push(target);
      paint(target);
      button.addEventListener('click',()=>{
        if(!ready)return;
        if(active?.target===target){
          if(active.event==='recording')finishFor(input);else cancel();
          return;
        }
        const key=context(target);
        if(!key)return;
        cancel();
        if(start(target))input.focus({preventScroll:true});
      });
    }
    window.messengerDictationModels=state=>{
      showVoiceSettings(state);
      const hint=!state.supported?tr('Диктовка недоступна в этой версии Kotel'):
        !state.enabled?tr('Включите диктовку в разделе «Диктовка»'):
        state.models.some(model=>model.state==='installed')?messages['model-not-ready']:
        tr('Загрузите модель распознавания в разделе «Диктовка»');
      if(ready===state.ready&&unavailable===hint)return;
      ready=state.ready;
      unavailable=hint;
      if(!ready)cancel();
      for(const target of targets)paint(target,active?.target===target?active.event:'');
    };
    window.messengerDictationEvent=({id,event,text})=>{
      if(microphoneTest===id){
        if(event==='recording'){
          const duration=Number(text),start=performance.now();
          const updateTime=()=>{
            const elapsed=Math.min(duration,Math.floor((performance.now()-start)/1000));
            testTime.textContent=tr('{elapsed} из {duration}')
              .replace('{elapsed}',`0:${String(elapsed).padStart(2,'0')}`)
              .replace('{duration}',`0:${String(duration).padStart(2,'0')}`);
          };
          testStatus.textContent=tr('Скажите несколько слов');
          if(duration>0){
            updateTime();
            testTime.hidden=false;
            testTimer=setInterval(updateTime,250);
          }
          testStop.hidden=false;
        }else if(event==='processing'){
          endMicrophoneTimer();
          testStatus.textContent=messages.processing;
        }else if(event==='microphone-audio'){
          const samples=Uint8Array.from(atob(text),character=>character.charCodeAt(0));
          testAudio.src=URL.createObjectURL(new Blob([samples],{type:'audio/wav'}));
          testAudio.controls=true;
          testAudio.hidden=false;
        }else{
          finishMicrophoneTest(event);
          if(event==='text'&&text){
            testText.textContent=text;
            testTranscript.hidden=false;
          }
        }
        return;
      }
      if(active?.id!==id)return;
      if(event==='level'){
        const level=Number(text);
        if(active.event==='recording'&&Number.isFinite(level))paintLevel(active.target,Math.max(0,Math.min(100,level)));
        return;
      }
      const {target,key,value,start,end,submit}=active;
      if(context(target)!==key){cancel();return;}
      if(event==='recording'||event==='processing'){
        active.event=event;
        paint(target,event);
        if(event==='recording'&&active.stopOnStart)finishFor(target.input);
        return;
      }
      active=null;
      paint(target,event);
      if(event!=='text'||!text?.trim())return;
      const input=target.input;
      const from=value===input.value?start:input.selectionStart;
      const to=value===input.value?end:input.selectionEnd;
      const before=input.value.slice(0,from),after=input.value.slice(to);
      const insertion=(before&&!/\s$/.test(before)?' ':'')+text+(/^\S/.test(after)?' ':'');
      const limit=input.maxLength-before.length-after.length;
      if(limit>0){
        input.setRangeText(insertion.slice(0,limit),from,to,'end');
        input.dispatchEvent(new Event('input',{bubbles:true}));
        if(submit)void submit();
      }
      if(!submit)input.focus();
    };
    window.messengerCancelDictation=cancel;
    document.addEventListener('keydown',event=>{
      if(event.isComposing)return;
      const shortcut=event.code==='KeyD'&&event.metaKey&&event.shiftKey&&!event.ctrlKey&&!event.altKey;
      const target=targets.find(item=>item.input===document.activeElement);
      if(shortcut&&target&&ready&&context(target)){
        event.preventDefault();
        if(event.repeat)return;
        if(active?.target===target){
          if(mode.value==='toggle'){
            if(!active.event)active.stopOnStart=true;
            else finishFor(target.input);
          }
        }else if(start(target)&&mode.value==='hold')heldShortcut=active.id;
        return;
      }
      if(event.key!=='Escape'||(!active&&!microphoneTest))return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    },true);
    document.addEventListener('keyup',event=>{
      if(!['KeyD','MetaLeft','MetaRight','ShiftLeft','ShiftRight'].includes(event.code)||!heldShortcut)return;
      const id=heldShortcut;
      heldShortcut=null;
      if(active?.id!==id)return;
      if(!active.event)active.stopOnStart=true;
      else finishFor(active.target.input);
    },true);
    window.addEventListener('pagehide',cancel);
    refreshModels();
    return {cancel,sync,finishFor,submissionState,refreshModels};
  }
  composerDictation=setupComposerDictation();
  function setupConversationAudio(){
    const nativeAudio=nativeHandlers?.conversationAudio;
    if(!paneHost&&hasDesktopSpeech)window.kotelDesktopSpeech=window.createDesktopSpeech(token,
      payload=>window.kotelConversationAudio(payload),()=>show('speech'),
      ()=>{if(tab!=='speech')showError(Error(tr('Не удалось озвучить сообщение')));});
    const bridge=nativeAudio||(paneHost||window).kotelDesktopSpeech;
    if(!bridge)return null;
    const send=(action,fields={})=>bridge.postMessage({action,...fields});
    const key='kotel-conversation-audio';
    const preferences={questions:'all',finished:'off',when:'background',auto:'off'};
    try{
      const {questions=true,finished=false,sender='all',coordinatorMessages=false,
        when=preferences.when,auto=preferences.auto}=JSON.parse(recall(key)||'{}');
      // Older settings used event switches and a shared sender filter.
      Object.assign(preferences,{
        questions:typeof questions==='boolean'?(questions?sender:'off'):questions,
        finished:typeof finished==='boolean'?(finished?sender:coordinatorMessages?'coordinator':'off'):finished,
        when,auto,
      });
    }catch(_){}
    const notificationsEnabled=()=>preferences.questions!=='off'||preferences.finished!=='off';
    const started=Date.now();
    const observed=new Map();
    let playing='',paused=false;
    let voiceRows=[],pendingVoice;
    const clean=text=>text.replace(/^\s*\[(?:Messenger|Kotel)\] Tokens of this task so far:.*$/gmi,'').trim();
    const play=(id,text,automatic=false)=>send('speak',{id,text:clean(text),automatic});
    const playSample=(id,voice,english)=>send('speak',{id,voice,
      text:window.amSpeechSamples[english?'en':'ru']});
    const playbackLabels={play:tr('Озвучить'),pause:tr('Приостановить озвучку'),resume:tr('Продолжить озвучку')};
    const readLabel=button=>{
      const active=button.dataset.readMessage===playing;
      const mode=active?(paused?'resume':'pause'):'play';
      const label=playbackLabels[mode];
      if(button.dataset.playback!==mode){
        button.dataset.playback=mode;
        button.replaceChildren(svgIcon({play:speechPaths,pause:pauseSpeechPaths,resume:resumeSpeechPaths}[mode]));
        button.title=label;
        button.setAttribute('aria-label',label);
        button.setAttribute('aria-pressed',String(active&&!paused));
      }
    };
    const speechCaption=(id,text)=>{
      const node=$(id);
      if(node.textContent!==text)node.textContent=text;
    };
    const paintSample=(button,active,name='')=>{
      const mode=active?'stop':'play';
      if(button.dataset.playback!==mode){
        button.dataset.playback=mode;
        button.replaceChildren(svgIcon(active?['M6 6h12v12H6z']:speechPaths));
      }
      const label=active?tr('Остановить озвучку'):tr('Прослушать пример');
      const accessible=name?label+' '+name:label;
      if(button.getAttribute('aria-label')!==accessible)button.setAttribute('aria-label',accessible);
      if(button.dataset.tooltip!==label)button.dataset.tooltip=label;
    };
    const paintPlayback=()=>{
      root.querySelectorAll('[data-read-message]').forEach(readLabel);
      if(!paneHost){
        const sample=$('speech-sample');
        paintSample(sample,playing==='sample');
        sample.disabled=playing!=='sample'&&!$('speech-voice').value;
      }
    };
    const state=payload=>{
      if(pendingVoice&&payload.selection_request===pendingVoice.request)pendingVoice=null;
      if(!pendingVoice||!nativeAudio){
        playing=payload.playing||'';
        paused=!!payload.paused;
      }
      if(paneHost){paintPlayback();return;}
      const voices=payload.voices||[];
      const systemVoices=payload.system_voices||[];
      const select=$('speech-voice');
      const qualityLabels={2:tr('улучшенный'),3:tr('премиум')};
      const choices=[...(nativeAudio?[['system',tr('Системный голос')]]:[]),
        ...systemVoices.map(voice=>[voice.id,voice.name+' ('+(qualityLabels[voice.quality]||tr('системный'))+')']),
        ...voices.filter(voice=>voice.installed).map(voice=>[voice.id,voice.name])];
      if(!choices.length)choices.push(['',tr('Загрузите голос')]);
      const selected=pendingVoice?.id??payload.selected;
      projectOptions(select,choices,choices.some(([id])=>id===selected)?selected:choices[0][0]);
      syncSelects();
      paintPlayback();
      speechCaption('speech-playback-status',payload.playback_error?tr('Не удалось озвучить сообщение'):'');
      $('speech-packs').hidden=!voices.length;
      $('speech-download-status').hidden=!payload.download_error;
      speechCaption('speech-download-status',payload.download_error?tr('Не удалось изменить голос'):'');
      const list=$('speech-models');
      const busy=voices.some(voice=>voice.downloading);
      if(voiceRows.length!==voices.length||voices.some((voice,index)=>voice.id!==voiceRows[index].id)){
        voiceRows=voices.map(({id})=>{
          const row=el('div',undefined,'am-setting-row');
          const details=el('div',undefined,'am-access-text am-voice-model-details');
          const title=el('p',undefined,'am-access-title');
          const note=el('p',undefined,'am-access-note');
          const size=el('span',undefined,'am-small am-muted');
          const button=el('button',undefined,'am-icon-btn am-card-icon');
          const preview=el('button',undefined,'am-icon-btn am-card-icon am-voice-preview');
          button.type=preview.type='button';
          button.addEventListener('click',()=>send(button.dataset.action,{id}));
          preview.addEventListener('click',()=>{
            if(playing==='sample:'+id)send('stop');
            else playSample('sample:'+id,id,preview.dataset.language==='en');
          });
          details.append(title,note);
          row.append(details,preview,size,button);
          return {id,row,title,note,size,button,preview};
        });
        list.replaceChildren(...voiceRows.map(({row})=>row));
      }
      voices.forEach((voice,index)=>{
        const {title,note,size,button,preview}=voiceRows[index];
        const language=voice.language==='ru'?tr('русский'):tr('английский');
        const heading=voice.name+' — '+language;
        if(title.textContent!==heading){
          title.replaceChildren(voice.name,el('span',' — '+language,'am-muted'));
          title.dataset.tooltip=heading;
        }
        const bytes=voice.package_size||voice.size;
        size.textContent=bytes?voiceSize(bytes):'';
        downloadNote(note,voice.downloading,voice.transferred,voice.size,tr('Загрузка голоса')+' '+voice.name,
          voice.installed?tr('Загружено'):tr('Не загружено'));
        const action=voice.downloading?'cancel':voice.installed?'remove':'download';
        const label=voice.downloading?tr('Отменить загрузку'):voice.installed?tr('Удалить голос'):tr('Загрузить');
        voiceActionIcon(button,action,label,voice.name);
        preview.hidden=!voice.installed;
        preview.dataset.language=voice.language;
        paintSample(preview,playing==='sample:'+voice.id,voice.name);
        const disabled=busy&&!voice.downloading&&!voice.installed;
        if(button.disabled!==disabled)button.disabled=disabled;
      });
    };
    window.kotelConversationAudio=state;
    if(!paneHost&&nativeAudio){
      const savePreferences=()=>remember(key,JSON.stringify(preferences));
      $('system-notification-options').hidden=false;
      const testRow=$('notification-test-row'),testStatus=$('notification-test-status');
      testRow.hidden=false;
      $('notification-test').addEventListener('click',()=>{
        testStatus.textContent='';
        send('notification-test',{caption:tr('Тестовое уведомление от Kotel')});
      });
      window.kotelNotificationResult=result=>{
        const caption={
          sent:tr('Уведомление передано macOS'),
          denied:tr('Разрешите уведомления Kotel в Системных настройках macOS'),
          'alerts-off':tr('Включите баннеры Kotel в Системных настройках macOS'),
          error:tr('Не удалось отправить уведомление'),
        }[result]||'';
        testStatus.textContent=caption;
        if($('window-setup-notification-status'))$('window-setup-notification-status').textContent=caption;
      };
      window.kotelCheckBackgroundNotifications=()=>{
        if(!notificationsEnabled())return;
        if(!refreshing)void refresh(false);
        void loadSidebarProjects();
      };
      for(const [name,id] of Object.entries({
        questions:'notify-questions',finished:'notify-finished',when:'notify-when',auto:'speech-auto',
      })){
        const field=$(id);
        field.value=preferences[name];
        enhanceSelect(field);
        field.addEventListener('change',()=>{
          preferences[name]=field.value;
          savePreferences();
        });
      }
    }
    if(!paneHost){
      if(!nativeAudio)$('speech-auto').closest('.am-setting-row').hidden=true;
      const voice=$('speech-voice');
      enhanceSelect(voice);
      paintPlayback();
      voice.addEventListener('change',()=>{
        pendingVoice={id:voice.value,request:crypto.randomUUID()};
        playing='';
        paused=false;
        paintPlayback();
        send('select',pendingVoice);
      });
      $('speech-sample').addEventListener('click',()=>{
        const selected=voice.value;
        if(playing==='sample')send('stop');
        else if(selected)playSample('sample',selected,selected==='system'?amLang==='en':selected.includes('en_US'));
      });
      window.kotelOpenNotification=(name,id)=>{
        show('tasks');
        if(draftOpen)closeTaskDraft();
        if(paneBoard)switchActivePane({id,title:tr('Задача')},name);
        else selectProject(name,id);
      };
    }
    if(!paneHost||!nativeAudio)send('state');
    function observe(snapshot){
      if(paneLocation||!nativeAudio)return;
      const first=!observed.has(snapshot.project);
      if(first)observed.set(snapshot.project,new Set());
      const seen=observed.get(snapshot.project);
      const deliver=(t,kind,id,caption,text)=>{
        const fingerprint=JSON.stringify([kind,t.id,id]);
        if(seen.has(fingerprint))return;
        seen.add(fingerprint);
        if(first&&kind==='questions')return;
        const match=scope=>scope==='all'||scope==='coordinator'&&isCoordinatorChat(t);
        if(match(preferences[kind])){
          send('notify',{id:fingerprint,project:snapshot.project,task:t.id,title:t.title,
            caption,background:preferences.when!=='always'});
        }
        if(!match(preferences.auto))return;
        if(text)play(fingerprint,text,true);
        else if(kind==='finished')api('/api/task?'+new URLSearchParams({id:t.id,project:snapshot.project}))
          .then(feed=>{
            const reply=feed.items?.findLast(item=>item.kind==='report'&&item.verified&&item.audience!=='held');
            if(reply?.text&&match(preferences.auto))play(fingerprint,reply.text,true);
          }).catch(()=>{});
      };
      for(const t of snapshot.tasks||[]){
        if(t.owner_question?.id)deliver(t,'questions',t.owner_question.id,tr('Ждёт моего ответа'),t.owner_question.text);
        if(t.state==='done'&&Date.parse(t.finished_at)>=started)deliver(t,'finished',t.finished_at,tr('Задача завершена'));
      }
    }
    return {send,observe,get watch(){return !!nativeAudio&&(notificationsEnabled()||preferences.auto!=='off');},readButton(id,text){
      const button=el('button',undefined,'am-quiet-button');
      button.type='button';
      button.dataset.readMessage=id;
      readLabel(button);
      button.addEventListener('click',()=>playing===id?send(paused?'resume':'pause',{id}):play(id,text));
      return button;
    }};
  }
  conversationAudio=setupConversationAudio();
  if(!paneHost){
    for(const callback of ['messengerDictationEvent','messengerDictationModels','messengerCancelDictation','kotelConversationAudio']){
      const own=window[callback];
      if(own)window[callback]=(...args)=>{own(...args);forEachPaneWindow(child=>child[callback]?.(...args));};
    }
    const saveResult=window.taskFiles.saved;
    window.taskFiles.saved=(...args)=>{saveResult(...args);forEachPaneWindow(child=>child.taskFiles?.saved(...args));};
  }
  centreControlText();
  applyTheme(paneHost?.document.documentElement.dataset.theme||initialTheme||'system');
  const chatFont=$('chat-font-select');
  chatFont.value=paneHost?.document.getElementById('am-concept')?.dataset.chatFont||window.messengerInitialChatFont||recall('messenger-chat-font');
  applyChatFont();
  enhanceSelect(chatFont);
  chatFont.addEventListener('change',()=>applyChatFont(true));
  const noticeDismissal=$('notice-dismissal');
  noticeDismissal.value=noticeMode;
  enhanceSelect(noticeDismissal);
  noticeDismissal.addEventListener('change',()=>{
    noticeMode=noticeDismissal.value;
    remember(noticePreference,noticeMode);
    notices.forEach(scheduleNoticeClose);renderNotices();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>{if(document.documentElement.dataset.theme==='system')applyTheme('system');});
  $('theme-select').addEventListener('change',()=>applyTheme($('theme-select').value,true));
  // The language applies on reload: every text is drawn again in it (T-059).
  $('lang-select').addEventListener('change',()=>{try{localStorage.setItem('messenger-lang',$('lang-select').value);}catch(_){}location.reload();});
  const gutterObserver=new ResizeObserver(entries=>{requestAnimationFrame(()=>{
    for(const {target} of entries){
      if(!target.getClientRects().length)continue;
      const style=getComputedStyle(target);
      const gutter=Math.max(0,target.offsetWidth-target.clientWidth-parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth));
      const value=gutter+'px';
      if(target.style.getPropertyValue('--am-gutter')!==value)target.style.setProperty('--am-gutter',value);
    }
  });});
  root.querySelectorAll('.am-screen:not(.am-settings-views > .am-screen),.am-queue-list,.am-dialog-body:not(#agent-setup > .am-dialog-body),.am-machines,.am-stats-reports,.am-answer-queue > ol').forEach(element=>gutterObserver.observe(element));
  function saveFeedPosition(){
    const recent=recentTaskFeeds.get(feedShown);
    if(recent?.snapshot===feed&&feedShown===selectedTask&&!draftOpen&&chatHasLayout()&&
       !localHistory?.matches(feed)){
      recent.top=nearBottom(taskThread)?null:taskThread.scrollTop;
    }
  }
  taskThread.addEventListener('scroll',()=>{
    restoreReplyEnd();
    if(historyAnchorRoom&&taskThread.scrollTop<=Math.max(0,taskThread.scrollHeight-taskThread.clientHeight-historyAnchorRoom))
      clearHistoryAnchorRoom();
    const chat=sharedChat;
    if(chat&&sharedChatCurrent(chat)){
      const top=chat.thread.scrollTop;
      if(top!==chat.scrollTop){
        chat.followEnd=chat.thread.scrollHeight-chat.thread.clientHeight-top<=1;
        chat.scrollTop=top;
      }
    }
    syncHistoryLoading();
    if(taskThread.scrollTop>historyLead)historyGestureUsed=false;
    if(historyEdge&&taskThread.scrollTop<=historyLead){
      const {route,until}=historyEdge;
      historyEdge=null;
      if(route===historyScrollRoute()&&performance.now()<=until)pullHistory(32,true);
    }
    saveFeedPosition();
    toBottomState();
  },{passive:true});
  const historyLead=120;
  let historyPull=0,historyRoute='',historyGestureAt=0,historyTouchY=0,historyGestureUsed=false,historyEdge=null;
  function historyScrollRoute(){
    if(draftOpen||tab!=='tasks')return '';
    if(sharedChat&&sharedChatCurrent(sharedChat))return sharedChat.key;
    return feed?.task.id===selectedTask&&feedShown===selectedTask?selectedTask:'';
  }
  function pullHistory(distance,immediate=false,minimum=32){
    const now=performance.now(),route=historyScrollRoute();
    // Input precedes scrolling, so also check once the gesture moves into range.
    historyEdge=distance>0&&taskThread.scrollTop>historyLead&&route?{route,until:now+1000}:null;
    if(route!==historyRoute||now-historyGestureAt>250||distance<=0){historyPull=0;historyGestureUsed=false;}
    historyRoute=route;historyGestureAt=now;
    const chat=sharedChat;
    const shared=chat&&sharedChatCurrent(chat);
    if(!route||distance<=0||taskThread.scrollTop>historyLead||historyGestureUsed)return;
    if(shared?(!chat.before||chat.loadingOlder||chat.olderFailed):(!feed?.history_before||localHistory?.matches(feed)))return;
    historyPull+=distance;
    if(!immediate&&historyPull<minimum)return;
    historyPull=0;historyGestureUsed=true;
    if(shared){chat.followEnd=false;void loadSharedChat(chat,true);}
    else void loadOlderLocalFeed();
  }
  taskThread.addEventListener('wheel',event=>{
    if(!event.ctrlKey)pullHistory(-event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?taskThread.clientHeight:1),false,0);
  },{passive:true});
  taskThread.addEventListener('touchstart',event=>{
    historyPull=0;historyGestureUsed=false;historyTouchY=event.touches[0].clientY;
  },{passive:true});
  taskThread.addEventListener('touchmove',event=>{
    if(event.touches.length!==1)return;
    const y=event.touches[0].clientY;
    pullHistory(y-historyTouchY);historyTouchY=y;
  },{passive:true});
  taskThread.addEventListener('keydown',event=>{
    if(!event.repeat&&event.target===taskThread&&['ArrowUp','PageUp','Home'].includes(event.key))pullHistory(32,true);
  });
  for(const type of ['wheel','pointerdown','keydown'])
    taskThread.addEventListener(type,cancelReplyEndCheck,{capture:true,passive:true});
  window.addEventListener('online',resumeSharedChatRead);
  setInterval(pollSharedChat,1000);
  $('to-bottom').addEventListener('click',()=>{const t=$('thread');t.scrollTo({top:t.scrollHeight,behavior:'smooth'});});
  // A prefetched transcript may first render in a hidden pane with no layout.
  function chatHasLayout(){
    return taskThread.clientHeight>0&&(!paneHost||window.frameElement?.getClientRects().length>0);
  }
  function layoutChatFooter(follow){
    const height=chatFooter.getBoundingClientRect().height+'px';
    if(chatBody.style.getPropertyValue('--am-footer-height')!==height)chatBody.style.setProperty('--am-footer-height',height);
    const hasLayout=chatHasLayout();
    if(hasLayout){
      const gutter=taskThread.offsetWidth-taskThread.clientWidth+'px';
      if(taskThread.style.getPropertyValue('--am-gutter')!==gutter)taskThread.style.setProperty('--am-gutter',gutter);
    }
    if(hasLayout&&feedNeedsPosition){
      feedNeedsPosition=false;
      if(feedInitialTop==null)followFeedEnd(taskThread);
      else taskThread.scrollTop=feedInitialTop;
    }else if(hasLayout&&follow)followFeedEnd(taskThread);
    toBottomState();
  }
  function positionSharedEnd(chat){
    layoutChatFooter(true);
    chat.scrollTop=chat.thread.scrollTop;
  }
  const chatSizeObserver=new ResizeObserver(()=>requestAnimationFrame(()=>{
    updateNoticeTooltips();
    layoutMissingFilePaths();
    if(sharedChat&&sharedChatCurrent(sharedChat)){
      if(sharedChat.followEnd)positionSharedEnd(sharedChat);
      else layoutChatFooter(false);
    }else layoutChatFooter(feedPinned&&taskThread.scrollTop>0);
  }));
  chatSizeObserver.observe(chatFooter);
  chatSizeObserver.observe($('thread'));
  new ResizeObserver(updateNoticeTooltips).observe($('notices'));
  if(taskSidebarPreview&&!paneLocation){
    try{
      for(const saved of JSON.parse(recall('kotel-task-panes')||'[]')){
        if(saved?.id&&saved.project&&saved.title)openTaskPane(saved,saved.project,saved.placement==='tab'?'tab':'alongside',true);
      }
      paneActive=taskPanes.get(recall('kotel-active-pane'))||taskPanes.values().next().value||null;
    }catch(_){}
  }
  // Sleep preference is owned by the local client, so closing the window
  // doesn't release the hold while an agent is still running.
  const sleepOptions=[['off',tr('Разрешить сон')],['working',tr('Пока работают агенты')],['always',tr('Пока запущен Kotel')]];
  const sleepHints={
    off:tr('Kotel не блокирует режим сна'),
    working:tr('Не переходить в режим сна, пока работают агенты'),
    always:tr('Не переходить в режим сна, пока запущен Kotel')
  };
  const sleepButton=iconButton(tr('Режим сна'),['M21 13.2A9 9 0 1 1 10.8 3 7 7 0 0 0 21 13.2Z'],false,()=>openSleepMenu());
  sleepButton.id='sleep-open';
  sleepButton.className='am-fb-open am-icon-btn am-chrome-icon';
  sleepButton.hidden=true;
  sleepButton.setAttribute('aria-haspopup','dialog');
  sleepButton.setAttribute('aria-controls','sleep-menu');
  sleepButton.setAttribute('aria-expanded','false');
  const sleepMenu=el('div',undefined,'am-select-menu am-sleep-menu');
  sleepMenu.id='sleep-menu';sleepMenu.setAttribute('popover','auto');sleepMenu.setAttribute('role','dialog');
  sleepMenu.setAttribute('aria-label',tr('Режим сна'));sleepMenu.tabIndex=-1;
  $('limits-open').after(sleepButton,sleepMenu);
  const sleepSetting=el('div',undefined,'am-theme-setting');
  const sleepLabel=el('label',tr('Режим сна'));sleepLabel.htmlFor='sleep-setting';
  const sleepSelect=el('select');sleepSelect.id='sleep-setting';
  sleepSetting.append(sleepLabel,sleepSelect);sleepSetting.hidden=true;
  preferencesPanel.append(sleepSetting);
  projectOptions(sleepSelect,sleepOptions,'off');
  enhanceSelect(sleepSelect);
  let sleepState=null,sleepSaving=false,sleepRead=0;
  function renderSleep(){
    if(!sleepState)return;
    sleepSetting.hidden=sleepButton.hidden=false;
    sleepButton.dataset.active=String(sleepState.active);
    sleepButton.title=sleepHints[sleepState.mode];
    sleepSelect.value=sleepState.mode;syncSelects();
    if(!sleepMenu.matches(':popover-open'))return;
    const status=el('span',sleepState.failed?tr('Системная блокировка сна недоступна.'):
      sleepState.active?tr('Сон приостановлен'):tr('Сон разрешён'),'am-small am-muted am-sleep-status');
    status.setAttribute('role','status');
    const entries=sleepOptions.map(([value,label])=>{
      const button=el('button',undefined,'am-select-option');button.type='button';
      button.setAttribute('aria-pressed',String(value===sleepState.mode));
      button.append(el('span',label));
      if(value===sleepState.mode){
        const mark=el('span',undefined,'am-select-check');mark.append(svgIcon(['M5 12l4 4 10-10']));button.append(mark);
      }
      button.addEventListener('click',()=>{sleepMenu.hidePopover();sleepButton.focus();saveSleep(value);});
      return button;
    });
    const focused=Array.from(sleepMenu.querySelectorAll('button')).indexOf(document.activeElement);
    const next=sleepMenu.cloneNode(false);next.append(status,...entries);swapChildren(sleepMenu,next);
    if(focused>=0&&!sleepMenu.contains(document.activeElement)){
      sleepMenu.querySelectorAll('button')[focused]?.focus({preventScroll:true});
    }
  }
  async function loadSleep(){
    if(sleepSaving)return;
    const read=++sleepRead;
    try{
      const state=await api('/api/sleep-mode');
      if(read===sleepRead&&sleepOptions.some(([value])=>value===state?.mode)){sleepState=state;renderSleep();}
    }catch(_){}
  }
  async function saveSleep(mode){
    if(sleepSaving)return;
    sleepSaving=true;++sleepRead;
    try{sleepState=await postAPI('/api/sleep-mode',{mode});}
    catch(error){showError(error);}
    finally{sleepSaving=false;renderSleep();loadSleep();}
  }
  function openSleepMenu(){
    if(sleepMenu.matches(':popover-open')){sleepMenu.hidePopover();return;}
    sleepMenu.showPopover();renderSleep();
    positionPopover(sleepMenu,sleepButton,234,false,true);
    sleepMenu.focus();loadSleep();
  }
  sleepMenu.addEventListener('toggle',()=>sleepButton.setAttribute('aria-expanded',String(sleepMenu.matches(':popover-open'))));
  sleepMenu.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.isComposing)return;
    event.preventDefault();event.stopPropagation();
    sleepMenu.hidePopover();sleepButton.focus();
  });
  window.addEventListener('resize',()=>{if(sleepMenu.matches(':popover-open'))positionPopover(sleepMenu,sleepButton,234,false,true);});
  sleepSelect.addEventListener('change',()=>saveSleep(sleepSelect.value));

  const windowSetupEnabled=root.dataset.windowSetup==='on';
  const setupDialog=el('dialog',undefined,'am-session-dialog am-window-setup');
  setupDialog.id='window-setup-dialog';
  const setupTitle=el('h3');setupTitle.id='window-setup-title';setupTitle.tabIndex=-1;
  setupDialog.setAttribute('aria-labelledby',setupTitle.id);
  const setupHeader=el('div',undefined,'am-dialog-header');
  setupHeader.append(setupTitle,iconButton(tr('Закрыть'),closeIconPaths,false,()=>finishWindowSetup()));
  const setupBody=el('div',undefined,'am-dialog-body');
  const setupCount=el('p',undefined,'am-small am-muted');
  const setupStatus=el('p',undefined,'am-small am-muted');setupStatus.id='window-setup-status';
  setupStatus.setAttribute('role','status');
  const setupNav=el('div',undefined,'am-window-setup-nav');
  function setupButton(label,action,primary=false){
    const button=el('button',label,primary?'am-primary':undefined);button.type='button';
    button.addEventListener('click',action);return button;
  }
  const setupSkip=setupButton(tr('Настроить позже'),()=>finishWindowSetup());
  const setupBack=setupButton(tr('Назад'),()=>changeWindowSetupPage(setupPage-1));
  const setupNext=setupButton(tr('Далее'),()=>setupPage===setupPages.length-1?finishWindowSetup(true):changeWindowSetupPage(setupPage+1),true);
  const setupNavActions=el('div',undefined,'am-actions');
  setupNavActions.append(setupBack,setupNext);setupNav.append(setupSkip,setupNavActions);
  const setupSetting=el('div',undefined,'am-theme-setting');
  const openSetup=setupButton(tr('Открыть'),()=>showWindowSetup(setupPage,true));
  openSetup.id='window-setup-open';
  openSetup.classList.add('am-settings-action');
  setupSetting.append(el('span',tr('Первоначальная настройка')),openSetup);
  if(!paneHost&&windowSetupEnabled){root.append(setupDialog);preferencesPanel.append(setupSetting);}

  let setupPage=0,setupBusy=false,setupFromSettings=false,setupProviderChoice='',defaultTaskModel='';
  let setupOpenedProject='',setupLoaded=false,setupOpened=false;
  const setupSections=[];
  function setupSection(copy){
    const section=el('section',undefined,'am-card am-window-setup-step');
    section.hidden=true;
    if(copy)section.append(el('p',copy,'am-muted'));
    setupSections.push(section);
    return section;
  }
  function setupSelect(id,label,change,searchable=false){
    const row=el('div',undefined,'am-theme-setting'), caption=el('label',label), select=el('select');
    select.id=id;caption.htmlFor=id;row.append(caption,select);
    select.addEventListener('change',()=>change(select.value));
    // Attach the row before enhancing it so its popover lives in this dialog.
    return {row,select,enhance:()=>enhanceSelect(select,searchable)};
  }
  function mirrorSetupSelect(id,source,change){
    const original=$(source);
    const field=setupSelect(id,original.labels[0].textContent,value=>{
      change?.();
      original.value=value;
      original.dispatchEvent(new Event('change'));
    });
    const sync=()=>projectOptions(field.select,Array.from(original.options,option=>[option.value,option.textContent]),original.value);
    sync();original.addEventListener('change',sync);
    return field;
  }
  function setupActions(section,...buttons){
    const row=el('div',undefined,'am-actions');
    row.append(...buttons);section.append(row);
    return row;
  }
  const appearanceStep=setupSection();
  const setupLang=mirrorSetupSelect('window-setup-language','lang-select',()=>{
    if(setupFromSettings)try{sessionStorage.setItem('kotel-window-setup-resume','settings');}catch(_){}
  });
  const setupTheme=mirrorSetupSelect('window-setup-theme','theme-select');
  const appearancePrefs=el('div',undefined,'am-prefs');
  appearancePrefs.append(setupLang.row,setupTheme.row);appearanceStep.append(appearancePrefs);

  const agentStep=setupSection();
  const setupAgent=setupSelect('window-setup-agent',tr('Агент'),provider=>{
    setupProviderChoice=provider;
    setupStatus.textContent='';
    renderSetupAgent();
  });
  const setupModel=setupSelect('window-setup-model',tr('Модель по умолчанию'),async model=>{
    if(!model||setupBusy)return;
    setupBusy=true;renderSetupAgent();
    try{await saveDefaultTaskModel(model);setupStatus.textContent='';}
    catch(error){setupStatus.textContent=error.message;}
    finally{setupBusy=false;renderSetupAgent();}
  },true);
  const agentPrefs=el('div',undefined,'am-prefs');
  agentPrefs.append(setupAgent.row,setupModel.row);agentStep.append(agentPrefs);
  const setupAuth=el('p',undefined,'am-small am-muted');setupAuth.setAttribute('role','status');
  agentStep.append(setupAuth);
  const setupCheck=setupButton(tr('Проверить агента'),()=>{if(!checking.has(setupProviderChoice))checkCard(setupProviderChoice,true);});
  const setupManageAgents=setupButton(tr('Настроить агентов'),()=>pauseWindowSetup('agents'));
  setupActions(agentStep,setupCheck,setupManageAgents,setupButton(tr('Открыть чат'),()=>finishWindowSetup(true)));
  function renderSetupAgent(){
    if(!setupDialog.open||setupPage!==1)return;
    const agents=(view?.agents||[]).filter(agent=>names[agent.agent]&&agent.cli&&!agent.paused);
    const providers=agents.map(agent=>[agent.agent,names[agent.agent]]);
    const savedProvider=defaultTaskModel.split(':',1)[0];
    if(!providers.some(([id])=>id===setupProviderChoice)){
      setupProviderChoice=providers.some(([id])=>id===savedProvider)?savedProvider:providers[0]?.[0]||'';
    }
    projectOptions(setupAgent.select,providers,setupProviderChoice,setupBusy||!providers.length);
    agentPrefs.hidden=!providers.length;
    const agent=agents.find(agent=>agent.agent===setupProviderChoice);
    const models=taskDraftModels({id:'',agents:agent?[agent]:[]});
    const model=models.some(([id])=>id===defaultTaskModel)?defaultTaskModel:'';
    projectOptions(setupModel.select,[['',tr('Выберите модель')],...models],setupBusy?setupModel.select.value:model,!models.length);
    if(!setupModel.select.options[0].disabled)setupModel.select.options[0].disabled=true;
    const checkingAgent=checking.has(setupProviderChoice);
    setupCheck.hidden=!agent;
    setupCheck.setAttribute('aria-disabled',String(checkingAgent));
    const state=agentChecks.get(setupProviderChoice)?.authentication?.state;
    const status=checkingAgent?tr('Проверяем'):({
      authenticated:tr('Вход выполнен'),not_authenticated:tr('Вход не выполнен'),unknown:tr('Не удалось проверить')
    }[state]||'');
    const message=[status,!agent?tr('Подключите установленного агента или установите его в разделе «Агенты».'):
      !models.length?tr('Включите модель в настройках агента.'):''].filter(Boolean).join('. ');
    if(setupAuth.textContent!==message)setupAuth.textContent=message;
    syncSelects();
  }

  const workspaceStep=setupSection(tr('Выберите папку проекта или откройте личный чат.'));
  const setupWorkspace=el('p',undefined,'am-small am-muted');
  workspaceStep.append(setupWorkspace);
  setupActions(workspaceStep,setupButton(tr('Открыть папку…'),()=>openProjectDialog()),
    setupButton(tr('Начать без проекта'),()=>finishWindowSetup(true,true)));
  const networkStep=setupSection(tr('По желанию подключите другие компьютеры через сервер.'));
  const setupCoordinator=setupButton(tr('Настроить координатора'),()=>pauseWindowSetup('project'));
  setupActions(networkStep,setupButton(tr('Настроить подключение'),()=>pauseWindowSetup('server')),setupCoordinator);
  const notificationsStep=setupSection();
  const setupNotice=mirrorSetupSelect('window-setup-notices','notice-dismissal');
  notificationsStep.append(setupNotice.row);
  const setupNotificationStatus=el('p',undefined,'am-small am-muted');
  setupNotificationStatus.id='window-setup-notification-status';
  setupNotificationStatus.setAttribute('role','status');
  notificationsStep.append(setupNotificationStatus);
  const setupNotificationSettings=setupButton(tr('Настроить уведомления'),()=>pauseWindowSetup('notifications'));
  setupNotificationSettings.hidden=!conversationAudio;
  setupActions(notificationsStep,setupNotificationSettings,setupButton(tr('Проверить уведомление'),()=>{
    if(conversationAudio){
      setupNotificationStatus.textContent='';
      $('notification-test').click();
    }else addNotice('window-setup-test-'+Date.now(),'info',tr('Тестовое уведомление Kotel'),'');
  }));

  const setupPages=[tr('Язык и оформление'),tr('Агент и модель'),tr('Рабочая папка'),tr('Сеть и координатор'),tr('Уведомления')];
  setupBody.append(setupCount,...setupSections,setupStatus);
  setupDialog.append(setupHeader,setupBody,setupNav);
  if(!paneHost&&windowSetupEnabled)for(const field of [setupLang,setupTheme,setupAgent,setupModel,setupNotice])field.enhance();
  function pauseWindowSetup(screen){
    if(setupBusy)return;
    setupDialog.close();
    if(!taskSidebarPreview&&$('settings-dialog').open)$('settings-dialog').close();
    show(screen);
    addNotice('window-setup-resume','info',tr('Первоначальная настройка'),tr('Продолжить можно в общих настройках.'));
  }
  async function preparePersonalChat(){
    const response=await postAPI('/api/onboarding',{action:'direct-chat'});
    return response.project;
  }
  async function openPersonalChat(){
    await openSetupChat(await preparePersonalChat());
  }
  async function openSetupChat(name){
    if($('settings-dialog').open)$('settings-dialog').close();
    setProject(name,'');remember('messenger-project',name);
    show('tasks');await refresh();openTaskDraft(true,name,'');
  }
  async function saveDefaultTaskModel(model){
    await postAPI('/api/onboarding',{action:'default-model',model});
    defaultTaskModel=model;
    if(!draftOpen)$('task-draft-model').selectedIndex=-1;
  }
  function updateSetupWorkspace(){
    if(!setupDialog.open)return;
    setupWorkspace.textContent=view?.project?projectTitle(view.project):'';
    setupCoordinator.hidden=!view?.project;
  }
  function changeWindowSetupPage(page){
    setupPage=page;
    setupTitle.textContent=setupPages[page];
    setupCount.textContent=tr('Шаг {current} из {total}').replace('{current}',page+1).replace('{total}',setupPages.length);
    setupSections.forEach((section,index)=>section.hidden=index!==page);
    setupBack.hidden=page===0;
    setupNext.textContent=page===setupPages.length-1?tr('Открыть чат'):tr('Далее');
    setupStatus.textContent='';
    updateSetupWorkspace();
    renderSetupAgent();
    setupBody.scrollTop=0;
    setupTitle.focus();
  }
  function showWindowSetup(page,fromSettings=false){
    if(!windowSetupEnabled||setupDialog.open)return;
    setupOpened=true;setupFromSettings=fromSettings;
    setupTheme.select.value=$('theme-select').value;
    syncSelects();
    setupDialog.showModal();
    changeWindowSetupPage(page);
    renderNotices();
  }
  async function finishWindowSetup(start=false,personal=false){
    if(setupBusy)return;
    setupBusy=true;
    setupStatus.textContent=tr('Сохраняем…');
    try{
      let name=start?(personal?'':view?.project):'';
      if(start&&!name){
        if(!setupOpenedProject)setupOpenedProject=await preparePersonalChat();
        name=setupOpenedProject;
      }
      await postAPI('/api/onboarding',{action:'dismiss'});
      setupDialog.close();
      setupPage=0;setupProviderChoice='';setupOpenedProject='';
      if(start)await openSetupChat(name);
      else (setupFromSettings?openSetup:$('settings-open')).focus();
    }catch(error){setupStatus.textContent=error.message;}
    finally{setupBusy=false;}
  }
  setupDialog.addEventListener('cancel',event=>{event.preventDefault();finishWindowSetup();});
  setupDialog.addEventListener('close',renderNotices);
  function loadWindowSetup(){
    setupLoaded=true;
    let resume=null;
    if(windowSetupEnabled)try{resume=sessionStorage.getItem('kotel-window-setup-resume');sessionStorage.removeItem('kotel-window-setup-resume');}catch(_){}
    api('/api/onboarding').then(state=>{
      if(!defaultTaskModel&&typeof state?.model==='string'){defaultTaskModel=state.model;if(draftOpen)renderTaskDraft();}
      if(!windowSetupEnabled||setupOpened)return;
      if(resume==='settings'){
        if(taskSidebarPreview)show('settings');
        else if(!$('settings-dialog').open)$('settings-dialog').showModal();
      }
      if(state?.pending||resume==='settings')showWindowSetup(0,resume==='settings');
    }).catch(()=>{});
  }
  if(paneLocation){
    renderThread();
    window.messengerPositionNewFeed=()=>{
      if(sharedChat?.followEnd&&sharedChatCurrent(sharedChat))positionSharedEnd(sharedChat);
      else{
        if(!feedNeedsPosition&&feedShown&&feedShown===selectedTask&&!draftOpen){
          // A hidden iframe can lose its scroll offset. Reapply the position
          // from the conversation, rather than measuring the hidden frame.
          feedNeedsPosition=true;
          const archive=feed?.history_version||isArchiveTask(selectedTaskRow());
          feedInitialTop=archive?null:recentTaskFeeds.get(feedShown)?.top??null;
        }
        if(feedNeedsPosition)layoutChatFooter(false);
      }
    };
    window.messengerPaneServerChanged=()=>{if(embeddedChatVisible&&selectedTaskRow())answerControls();};
    window.messengerPaneAppearance=(theme,font)=>{
      if(theme!=null)applyTheme(theme);
      if(font!=null){chatFont.value=font;applyChatFont();}
    };
    window.messengerPaneVisible=visible=>{
      if(embeddedChatVisible===visible)return;
      embeddedChatVisible=visible;
      if(visible)refresh();
      else{
        windowWatch?.controller.abort();windowWatch=null;
        feedRequest++;
        composerDictation?.cancel();
      }
    };
    if(detachedChat)window.messengerPaneVisible(true);
    // Keep explicit selection even when the task is outside the current history page.
    setInterval(()=>{if(embeddedChatVisible){updateTimers();if(!windowWatch||Date.now()-lastWindowRefresh>=15000)refresh();}},2000);
    setInterval(pollActiveFeed,500);
    window.addEventListener('storage',event=>{
      if(['voice-mode','voice-language','voice-silence'].includes(event.key)&&event.newValue!=null){
        $(event.key).value=event.newValue;syncSelects();
      }
      if(detachedChat&&event.key==='messenger-theme')window.messengerPaneAppearance(event.newValue||'system');
      if(detachedChat&&event.key==='messenger-chat-font')window.messengerPaneAppearance(undefined,event.newValue||'inter');
    });
    return;
  }
  window.messengerPaneServer=()=>server;
  loadSleep();setInterval(loadSleep,5000);
  show('tasks');loadMachineOrder();refresh();loadDiscovery();pollSetup();setInterval(()=>{if(setupPending)pollSetup();},2000);
  setInterval(updateTimers,1000);
  setInterval(loadProjectActivity,3000);
  setInterval(()=>{if(!windowWatch||Date.now()-lastWindowRefresh>=15000)refresh();},2000);
  setInterval(pollActiveFeed,500);
  setInterval(loadDiscovery,60000);setInterval(()=>{if(tab==='stats'&&!document.hidden)loadStats();},15000);
  document.addEventListener('visibilitychange',()=>{syncTaskPanes();if(document.hidden)return;resumeSharedChatRead();updateTimers();loadServer();loadProjectActivity();if(tab==='stats')loadStats();});
})();

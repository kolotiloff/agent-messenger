'use strict';

// One player in the window owns the playback clock across all chat panes.
window.createDesktopSpeech = function(token, publish, openSettings, showError) {
  let catalog={}, active=null, context, playbackError=false, transferError=false;
  let poll, catalogRead, revision=0, selectionVersion=0, queued=0, closed=false;
  const actions={selection:Promise.resolve(),transfer:Promise.resolve()};
  const emit=selectionRequest=>publish({...catalog,selection_request:selectionRequest,playing:active?.id||'',paused:!!active?.paused,
    playback_error:playbackError,download_error:transferError||catalog.download_error});
  const request=async(path,body,signal)=>{
    const headers={Authorization:'Bearer '+token};
    if(body)headers['Content-Type']='application/json';
    const response=await fetch(path,{method:body?'POST':'GET',headers,
      body:body&&JSON.stringify(body),signal:signal||AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('Speech request failed');
    return response;
  };
  async function update(body, selectionRequest){
    const id=++revision, selectedAtStart=selectionVersion;
    const current=()=>!closed&&(body||id===revision);
    try{
      const response=await request('/api/speech',body);
      const next=await response.json();
      if(!current())return;
      if(body?.action==='select'){
        ++selectionVersion;
        catalog={...catalog,selected:next.selected,download_error:next.download_error};
      }else{
        // A slower transfer response must not undo a confirmed voice choice.
        catalog=selectedAtStart===selectionVersion?next:{...next,selected:catalog.selected};
      }
      transferError=false;
    }catch(_){
      if(!current())return;
      if(body)transferError=true;
    }
    if(body)--queued;
    emit(selectionRequest);
    if(body||catalog.voices?.some(voice=>voice.downloading))schedulePoll();
  }
  function schedulePoll(){
    if(!closed&&!queued)poll=setTimeout(refreshCatalog,400);
  }
  function change(action,id,selectionRequest){
    ++revision; // Ignore any poll that began before this action.
    clearTimeout(poll);
    ++queued;
    // Save choices in order without delaying a cancellation behind a selection.
    const lane=action==='select'?'selection':'transfer';
    actions[lane]=actions[lane].then(async()=>{
      if(closed)return;
      await update({action,id},selectionRequest);
    });
  }
  function stop(){
    if(!active)return;
    const previous=active;
    active=null;
    previous.request.abort();
    if(previous.source){
      previous.source.onended=null;
      previous.source.stop();
      previous.source.disconnect();
    }
  }
  function finish(playback,error){
    if(active!==playback)return;
    stop();
    playbackError=error;
    emit();
    if(error)showError();
  }
  async function setAudioSuspended(suspended){
    let timer;
    try{
      const change=suspended?context.suspend():context.resume();
      const timeout=new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('Audio device did not respond')),8000);
      });
      await Promise.race([change,timeout]);
    }finally{clearTimeout(timer);}
  }
  async function speak({id,text,voice}){
    if(!text)return;
    if(!voice&&!catalog.selected){openSettings();return;}
    stop();
    playbackError=false;
    const playback={id,paused:false,request:new AbortController()};
    active=playback;
    emit();
    const timeout=setTimeout(()=>playback.request.abort(),195000);
    try{
      context??=new AudioContext();
      // Unlock the audio device while the click is still active.
      await setAudioSuspended(false);
      if(active!==playback)return;
      const response=await request('/api/speech/audio',{text:[...text].slice(0,20000).join(''),voice},playback.request.signal);
      const buffer=await context.decodeAudioData(await response.arrayBuffer());
      if(active!==playback)return;
      if(playback.paused)await setAudioSuspended(true);
      if(active!==playback)return;
      if(!playback.paused&&context.state==='suspended')setAudioSuspended(false).catch(()=>finish(playback,true));
      playback.source=context.createBufferSource();
      playback.source.buffer=buffer;
      playback.source.connect(context.destination);
      playback.source.onended=()=>finish(playback,false);
      playback.source.start();
    }catch(_){finish(playback,true);}
    finally{clearTimeout(timeout);}
  }
  function setPaused(paused){
    if(!active||active.paused===paused)return;
    const playback=active;
    playback.paused=paused;
    // A suspended AudioContext freezes the sample clock of the same source.
    if(playback.source)setAudioSuspended(paused).catch(()=>finish(playback,true));
    emit();
  }
  function refreshCatalog(){
    if(closed||queued||catalogRead===revision)return;
    clearTimeout(poll);
    const pending=update();
    const requested=revision;
    catalogRead=requested;
    void pending.finally(()=>{
      if(catalogRead===requested)catalogRead=undefined;
    });
  }
  window.addEventListener('online',refreshCatalog);
  window.addEventListener('pagehide',()=>{
    closed=true;
    clearTimeout(poll);
    stop();
    context?.close();
  });
  return {postMessage({action,...fields}){
    if(closed)return;
    switch(action){
    case 'state': emit(); if(!catalog.voices||transferError)refreshCatalog(); break;
    case 'speak': void speak(fields); break;
    case 'stop': stop(); playbackError=false; emit(); break;
    case 'pause': if(active?.id===fields.id)setPaused(true); break;
    case 'resume': if(active?.id===fields.id)setPaused(false); break;
    case 'download': case 'cancel': case 'remove': case 'select':
      if((action==='select'||action==='remove')&&active){stop();emit();}
      change(action,fields.id,fields.request);
      break;
    }
  }};
};

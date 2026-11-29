'use strict';

// One player in the window owns the playback clock across all chat panes.
window.createDesktopSpeech = function(token, publish, openSettings, showError) {
  let catalog={}, active=null, context, playbackError=false, transferError=false;
  let poll, revision=0;
  const emit=()=>publish({...catalog,playing:active?.id||'',paused:!!active?.paused,
    playback_error:playbackError,download_error:transferError||catalog.download_error});
  const request=async(path,body,signal)=>{
    const headers={Authorization:'Bearer '+token};
    if(body)headers['Content-Type']='application/json';
    const response=await fetch(path,{method:body?'POST':'GET',headers,
      body:body&&JSON.stringify(body),signal:signal||AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('Speech request failed');
    return response;
  };
  async function update(body){
    const id=++revision;
    clearTimeout(poll);
    poll=null;
    try{
      const response=await request('/api/speech',body);
      const next=await response.json();
      if(id!==revision)return;
      catalog=next;
      transferError=false;
    }catch(_){
      if(id!==revision)return;
      if(body){transferError=true;poll=setTimeout(()=>update(),400);}
    }
    emit();
    if(!poll&&catalog.voices?.some(voice=>voice.downloading))poll=setTimeout(()=>update(),400);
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
  async function speak({id,text}){
    if(!text)return;
    if(!catalog.selected){openSettings();return;}
    stop();
    playbackError=false;
    const playback={id,paused:false,request:new AbortController()};
    active=playback;
    emit();
    const timeout=setTimeout(()=>playback.request.abort(),195000);
    try{
      context??=new AudioContext();
      // Unlock the audio device while the click is still active.
      await context.resume();
      if(active!==playback)return;
      const response=await request('/api/speech/audio',{text:[...text].slice(0,20000).join('')},playback.request.signal);
      const buffer=await context.decodeAudioData(await response.arrayBuffer());
      if(active!==playback)return;
      if(playback.paused)await context.suspend();
      if(active!==playback)return;
      if(!playback.paused&&context.state==='suspended')context.resume().catch(()=>finish(playback,true));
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
    if(playback.source)(paused?context.suspend():context.resume()).catch(()=>finish(playback,true));
    emit();
  }
  window.addEventListener('pagehide',()=>{
    clearTimeout(poll);
    stop();
    context?.close();
  });
  return {postMessage({action,...fields}){
    switch(action){
    case 'state': emit(); if(!catalog.voices)void update(); break;
    case 'speak': void speak(fields); break;
    case 'stop': stop(); playbackError=false; emit(); break;
    case 'pause': if(active?.id===fields.id)setPaused(true); break;
    case 'resume': if(active?.id===fields.id)setPaused(false); break;
    case 'download': case 'cancel': case 'remove': case 'select':
      if((action==='select'||action==='remove')&&active){stop();emit();}
      void update({action,id:fields.id});
      break;
    }
  }};
};

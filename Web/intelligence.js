'use strict';
// Visual gain only. Never write into the audio detector or the media clock.
const studioDirector=(()=>{
  const groups={
    'Audio response':{bass:'Bass impact',kick:'Kick impact',snare:'Snare response',shake:'Camera shake',pulse:'Background pulse'},
    'Lighting':{light:'Spotlight brightness',soft:'Softness',follow:'Follow speed',color:'Colour vibrancy',ambient:'Ambient light',glow:'Word glow'},
    'Movement':{phrase:'Phrase speed',camera:'Camera speed',word:'Word speed',motion:'Animation intensity',linger:'Phrase linger',drift:'Background speed'}
  };
  const names=Object.assign({},...Object.values(groups));
  const keys=Object.keys(names);
  const unit=()=>Object.fromEntries(keys.map(k=>[k,1]));
  const limits=k=>k==='soft'?[0,100,75]:k==='linger'?[0,5000,1750]:
    [['phrase','camera','word'].includes(k)?25:0,200,100];
  const print=(key,value)=>key==='linger'?(value/1000).toFixed(2)+' s':value+'%';
  const bounds=Object.fromEntries(keys.map(k=>[k,limits(k)]));
  const values={},locks=new Set(),gain=unit(),rows={};
  let mode='classic',quality='balanced',clock=0,painted=-Infinity,section='Intro',lastTrack;
  let energy=0,voice=0,lows=0,highs=0,lastSound=-Infinity,dropAt=-Infinity,priorDrop=0;
  const smart=()=>mode==='intelligent';
  function reset(){
    energy=voice=lows=highs=0;
    lastSound=dropAt=-Infinity;priorDrop=0;clock=0;section='Intro';
  }
  function audio(low,mid,high,total,vocal,drop){
    if(mode==='classic'||![low,mid,high,total,vocal].every(Number.isFinite))return;
    const t=performance.now(),dt=clamp((t-lastSound)/1000,0,.1);
    const mix=1-Math.exp(-dt/.42);
    lastSound=t;
    energy+=(total-energy)*mix;
    lows+=(low-lows)*mix;
    highs+=(high-highs)*mix;
    voice+=(Math.min(mid,vocal)-voice)*mix;
    if(drop!==priorDrop&&Number.isFinite(drop)&&drop>0&&energy>.08)dropAt=t;
    priorDrop=drop;
  }
  function frame(t,position){
    if(mode==='classic')return;
    if(lastTrack!==track?.key){reset();lastTrack=track?.key}
    if(clock && t>=clock && t-clock<24)return;
    const dt=clock?clamp((t-clock)/1000,0,.1):.04;
    clock=t;
    const playing=motion&&Boolean(track===demoTrack?demoNode:track?.playing);
    const fresh=playing&&reactive&&t-lastSound<400;
    const i=state==='synced'&&position!=null?lineAt(position+offset):-1;
    const e=lines[i];
    const outro=position!=null&&track?.duration>5&&track.duration-position<4;
    section=outro?'Outro':!e?.text?(i<0?'Intro':'Interlude'):
      ({chorus:'Chorus',bridge:'Bridge',pre:'Build'})[e.section]||'Verse';
    const hook=section==='Chorus', quiet=['Bridge','Outro','Intro','Interlude'].includes(section);
    const rate=(e?.group?.length||0)/Math.max(.4,e?.duration||2);
    const density=clamp((rate-2)/4,0,1);
    const tempo=clamp(((fresh&&director.bpm||110)-110)/90,-.5,.75);
    const drop=fresh?Math.exp(-Math.max(0,t-dropAt)/1100):0;
    const weight=clamp((fresh?energy:.38)*.7+(hook?.27:quiet?-.19:.04)+density*.13+drop*.2,0,1);
    const pace=.8+density*.41+weight*.28+tempo*.15;
    const saturation=palette==="auto" ? coverTheme?.saturation ?? .5 : .5;
    const targets={
      bass:.74+weight*.38+(fresh?lows*.28:0),kick:.76+weight*.52, snare:.8+weight*.25+(fresh?highs*.16:0),
      shake:.26+weight*.77+drop*.2,pulse:.56+weight*.63,
      light:.72+weight*.43,soft:1.21-weight*.35,follow:.68+.28*weight+.21*density,
      color:.85+weight*.33+(.5-saturation)*.16,ambient:.8+weight*.28,glow:.76+weight*.25+(fresh?voice*.32:0),
      phrase:pace,camera:.72+weight*.42+density*.18,word:pace+density*.18,
      motion:.63+weight*.53,linger:1.24-density*.72-weight*.24,drift:.38+weight*.85
    };
    for(const k of keys){
      const base=bounds[k][2];
      const aim=values[k]/base*(smart()&&!locks.has(k)?targets[k]:1);
      const cap=bounds[k][1]/base;
      gain[k]+=(Math.min(cap,aim)-gain[k])*(1-Math.exp(-dt/(smart()&&!locks.has(k)?.63:.115)));
      if(Math.abs(gain[k]-aim)<.001)gain[k]=aim;
    }
    if(t-painted<80)return;
    painted=t;
    const style=$('stage').style;
    style.setProperty('--tone-color',gain.color.toFixed(2));
    style.setProperty('--tone-ambient',gain.ambient.toFixed(2));
    style.setProperty('--tone-glow',gain.glow.toFixed(2));
    const status=smart()?section+'  ·  '+(fresh?Math.round(weight*100)+'% energy':playing?'Lyric pacing':'Standby'):'Manual controls';
    if($('director-status').textContent!==status)$('director-status').textContent=status;
    if(!$('settings-panel').hidden)for(const k of keys){
      const {slider}=rows[k];
      slider.style.setProperty('--live',100*gain[k]*bounds[k][2]/bounds[k][1]+'%');
    }
  }
  function save(){store.set('director2',{mode,quality,values,locks:[...locks]})}
  function refresh(){
    $('director-mode').value=mode;
    $('director-details').hidden=mode==='classic';
    $('kinetic').classList.toggle('graded',mode!=='classic');
    $('stage').classList.toggle('directed',mode!=='classic');
    $('director-note').textContent=smart()?'Auto follows the music. Lock a value to keep it fixed.':'Fixed levels. Audio still follows the beat.';
    for(const k of keys){
      const {slider,button,number}=rows[k];
      slider.value=values[k];number.textContent=print(k,values[k]);
      button.hidden=!smart();
      button.textContent=locks.has(k)?'Fixed':'Auto';
      button.setAttribute('aria-pressed',String(locks.has(k)));
    }
    if(mode==='classic'){
      Object.assign(gain,unit());reset();
      for(const k of ['color','ambient','glow'])$('stage').style.removeProperty('--tone-'+k);
    }
    painted=-Infinity;
  }
  function init(){
    const config=store.get('director2',{});
    if(['intelligent','manual'].includes(config.mode))mode=config.mode;
    if(['low','high','ultra'].includes(config.quality))quality=config.quality;
    $('render-quality').value=quality;
    $('render-quality').onchange=e=>{quality=e.target.value;save();renderScene()};
    $('director-mode').onchange=e=>{mode=e.target.value;refresh();save();renderScene()};
    for(const [group,items] of Object.entries(groups)){
      const box=document.createElement('details');
      box.innerHTML='<summary>'+group+'</summary>';
      $('director-groups').append(box);
      for(const [k,name] of Object.entries(items)){
        const [min,max,base]=limits(k),v=config.values?.[k];
        values[k]=Number.isFinite(v)?clamp(v,min,max):base;
        if(Array.isArray(config.locks)&&config.locks.includes(k))locks.add(k);
        const row=document.createElement('div');
        row.className='director-knob';
        row.innerHTML='<label for="mix-'+k+'">'+name+'</label><output></output><button type="button" aria-label="Lock '+name+'"></button><input id="mix-'+k+'" type="range">';
        const slider=row.querySelector('input'),number=row.querySelector('output'),button=row.querySelector('button');
        Object.assign(slider,{min,max,step:k==='linger'?50:1,title:'Double-click to reset'});
        slider.oninput=()=>{values[k]=+slider.value;number.textContent=print(k,values[k]);save()};
        slider.ondblclick=()=>{slider.value=base;slider.oninput()};
        button.onclick=()=>{if(locks.has(k))locks.delete(k);else locks.add(k);refresh();save()};
        rows[k]={slider,number,button};box.append(row);
      }
    }
    $('reset-director').onclick=()=>{locks.clear();for(const k of keys)values[k]=bounds[k][2];refresh();save()};
    refresh();
  }
  function duration(ms,key){
    if(mode==='classic')return ms;
    // Keep dense verses readable even with a very slow manual setting.
    const cap=key==='word'?Math.max(ms,460):Math.max(ms,1100);
    return Math.min(cap,ms/gain[key]);
  }
  const pixels=()=>({low:390000,balanced:780000,high:2073600,ultra:Infinity})[quality];
  const resolution=()=>({low:128,balanced:256,high:512,ultra:768})[quality];
  return {gain,init,reset,frame,audio,duration,pixels,resolution,smart,enabled:()=>mode!=='classic'};
})();
const mixGain=studioDirector.gain;
const visualDuration=studioDirector.duration;

'use strict';
// A score is built once, after word timing and backing vocals are resolved.
const director = {section:'verse', energy:0, bpm:0, lastBeat:-Infinity, beat:0, lastDive:-Infinity, hop:0};
const paths = ['right','down','diagonal','vertical','wave','crescendo','rise','slam','arc','wheel'];
const themes = {
  verse:'wipe rise swing skew fly fade orbit',
  pre:'rubber stretch pop iris spin',
  chorus:'slam zoom gravity drop flip collide squash split',
  bridge:'fade iris cascade wave orbit'
};
const historyFX = new Map();
const choice = id => document.getElementById(id).value;
function directionSettings() {
  for (const id of ['camera','lighting','intensity']) {
    const input = $(id);
    const value = store.get(id,input.value);
    if ([...input.options].some(o=>o.value===value)) input.value=value;
    input.onchange=()=>{
      store.set(id,input.value);
      resetBoard();
      $('active-line').phrase=null;
      lastLine=-2;
      renderScene();
    };
  }
}
function score(events) {
  const groups=[];
  for(const e of events) {
    if(!e.text) continue;
    const prev=groups.at(-1);
    if(!prev || prev.id!==e.phrase) groups.push({id:e.phrase,items:[]});
    groups.at(-1).items.push(e);
  }
  const phrases=[];
  for(const g of groups) {
    const old=phrases.at(-1);
    if(old && g.items[0].time-old[0].time<.35 && old.length+g.items.length<=14)
      old.push(...g.items);
    else for(let start=0;start<g.items.length;) {
      const n=g.items.length-start;
      const count=n>14 ? Math.ceil(n/Math.ceil(n/12)) : n;
      phrases.push(g.items.slice(start,start+count));
      start+=count;
    }
  }
  const lyrics=phrases.map(p=>p.map(e=>e.text).join(' ').toLowerCase().replace(/[^\p{L}\p{N} ]/gu,''));
  const frequency=new Map();
  for(const key of lyrics) frequency.set(key,(frequency.get(key)||0)+1);
  const hook=lyrics.map((key,i)=>phrases[i].length>1 && frequency.get(key)>1);
  const breaks=phrases.map((p,i)=>!i || p[0].time-phrases[i-1].at(-1).time>3.6);
  let chorus=0, verse=0, last='', phase='', left=0;
  const used={};
  for(const [i,p] of phrases.entries()) {
    const start=p[0].time, next=phrases[i+1]?.[0].time ?? p.at(-1).time+1;
    const duration=Math.min(next-start,p.at(-1).time-start+1.4);
    const dense=duration<1.5 || p.length/duration>5;
    const section=hook[i]?'chorus':hook[i+1]&&!breaks[i+1]?'pre':
      chorus>=2 && i>=phrases.length*.62 && (breaks[i] || last==='bridge' || last==='chorus')?'bridge':'verse';
    const change=section!==last || breaks[i];
    if(change) {
      if(section==='verse') verse++;
      if(section==='chorus') chorus++;
      left=0;
    }
    const allowed=paths.filter(name=>name!==phase && i-(used[name]??-100)>=({wheel:10,slam:6,arc:5}[name]||1)
      && (name!=='slam'||p.length<=4) && (name!=='wheel'||p.length>=4));
    if(!left || phase==='slam' || phase==='wheel' || phase==='arc') {
      phase=allowed[(7*i+verse)%allowed.length];
      used[phase]=i;
      left=1+i%3;
    }
    left--;
    const group=p.map(e=>e.text);
    const autoStream=section==='verse' && (verse%3===2 || (i%9>=6 && p.length>=4));
    const data={group,sequence:i+1,section,change,phase,dense,duration,autoStream,
      gap: i ? start-phrases[i-1].at(-1).time : 0};
    p.forEach((e,step)=>Object.assign(e,data,{step}));
    last=section;
  }
}
function cameraFor(e) {
  const mode=choice('camera');
  return mode==='auto' ? (e.autoStream?'stream':'follow') : mode;
}
function strength() {
  return ({calm:.46,balanced:1,hype:1.28}[choice('intensity')]||1)*(choice('camera')==='subtle'?.45:1)*mixGain.motion;
}
function tempoHit(low,sharp,now) {
  const d=director;
  d.energy+=.08*(Math.max(low,sharp)-d.energy);
  if(low>.46 && low>d.beat+.09 && now-d.lastBeat>270) {
    const delta=now-d.lastBeat;
    if(delta<1020) {
      const estimate=60000/delta;
      d.bpm=d.bpm?d.bpm*.72+estimate*.28:estimate;
    }
    d.drop=delta>1250 && Number.isFinite(d.lastBeat) && low>.76 ? 1:0;
    if(choice('camera')==='edit' && motion && poster && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      $('focus').animate([{scale:1+.06*strength()*mixGain.kick*mixGain.shake,rotate:(sharp>.54?.6:0)*mixGain.shake+'deg'},{scale:1,rotate:'0deg'}],{duration:154,easing:'ease-out'});
    d.lastBeat=now;
  }
  d.beat=low;
}
function stageLayout(e) {
  const n=e.group.length;
  if(n===1) return 'solo';
  if(!motion) return n<5?'center':'flow';
  if(e.dense) return takeFresh(n<7?['center','flow','grid','block']:['flow','grid','block','verse'],recentLayouts);
  if(motion && cameraFor(e)==='stream' && n>=2 && takeFresh(['path-'+e.phase],recentLayouts)) return 'path';
  const pool={
    verse:['flow','column','grid','opposite','bookends','tilt','diamond','pillars','cornerRun','banners','echoType','mirror'],
    chorus:['hero','sandwich','shadow','headline','billboard','echoType','fan','ring','mirror'],
    pre:['hero','sandwich','diamond','tilt','cornerRun','pillars','fan'],
    bridge:['quote','center','mirror','typewriter','bookends','shadow']
  }[e.section]||[];
  if(studioDirector.smart() && e.section==='verse' && !e.dense && n>=3 && n<=7){
    if(mixGain.motion<.81) return takeFresh(['quote','center','flow'],recentLayouts);
    if(mixGain.motion>1.02) return takeFresh(['hero','headline','tilt'],recentLayouts);
  }
  const eligible=pool.filter(x=>{
    if(['bookends','diamond','ring'].includes(x)) return n>=4 && n<=8;
    if(['column','banners','fan','cornerRun'].includes(x)) return n>=3 && n<=5;
    if(['echoType','mirror','center'].includes(x)) return n<=7;
    return n>=3;
  });
  if(n===2) eligible.push('hero','opposite','center');
  if(n<=2 || e.section!=='verse' || e.sequence%2) return takeFresh(eligible,recentLayouts);
}
function composeStage(el,e,layout) {
  const names='flow column grid opposite bookends tilt diamond pillars cornerRun banners echoType mirror hero sandwich shadow center fan ring path';
  if(!names.split(' ').includes(layout)) return false;
  const strip=document.createElement('div');
  strip.className='lettering arranged';
  el.append(strip);
  const words=e.group, n=words.length;
  const biggest=words.reduce((a,b)=>a.length>=b.length?a:b);
  const tokens=words.map((word,i)=>{
    const t=document.createElement('span');
    t.className='token';
    t.textContent=word;
    strip.append(t);
    if(layout==='flow') t.style.fontSize=word.length<4?'.64em':'1.1em';
    if(layout==='hero') t.style.fontSize=i===words.indexOf(biggest)?'1.95em':'.65em';
    if(layout==='sandwich') t.style.fontSize=i===0||i===n-1?'1.45em':'.67em';
    if(layout==='banners'||layout==='bookends'&&(i===0||i===n-1)) t.style.writingMode='vertical-rl';
    if(layout==='tilt') t.style.rotate=(i%2?4:-4)+'deg';
    if(layout==='echoType'||layout==='mirror') t.dataset.echo=word;
    return t;
  });
  if(layout==='shadow') {
    const b=document.createElement('b');
    b.textContent=biggest;
    b.setAttribute('aria-hidden','true');
    strip.append(b);
    b.style.scale=Math.min(1,strip.offsetWidth/b.offsetWidth);
    b.dataset.at=words.indexOf(biggest);
  }
  if(layout==='column') {
    const widths=tokens.map(t=>t.offsetWidth);
    tokens.forEach((t,i)=>t.style.scale=Math.min(3,Math.max(...widths)/Math.max(1,widths[i]))+' 1');
  }
  if(['path','fan','ring','cornerRun'].includes(layout)) {
    const path=layout==='path'?e.phase:layout;
    el.dataset.path=path;
    const heights=tokens.map(t=>t.offsetHeight), widths=tokens.map(t=>t.offsetWidth);
    const h=Math.max(...heights), w=Math.max(...widths);
    let cursor=0, posesCorner=0;
    const poses=tokens.map((t,i)=>{
      const u=i/(n-1), a=u*Math.PI, width=widths[i], size=path==='crescendo'?.65+u:1;
      let x=cursor+width*size/2,y=0,r=0;
      cursor+=width*size+h*.3;
      if(path==='down') { x=0; y=i*h*1.12; }
      if(path==='vertical') { y=x; x=0; r=90; }
      if(path==='diagonal') y=i*h*.68;
      if(path==='rise') y=-i*h*.66;
      if(path==='wave') { y=Math.sin(a*2)*h*.72;r=Math.cos(a*2)*10; }
      if(path==='arc') { y=-Math.sin(a)*h*1.25;r=-Math.cos(a)*12; }
      if(path==='slam') {x=i*(w+h);y=0;}
      if(path==='cornerRun' && i>=Math.ceil(n/2)) {x=posesCorner;y=(i-Math.ceil(n/2)+1)*h*1.13;}
      if(path==='cornerRun' && i===Math.ceil(n/2)-1) posesCorner=x;
      if(path==='fan') {r=(u-.5)*50;x=i*(w+h*.45);y=-Math.sin(a)*h;}
      if(path==='wheel'||path==='ring') {
        const center=path==='ring'&&i===0;
        const angle=path==='ring'?(i-1)*2*Math.PI/(n-1):i*2*Math.PI/n;
        const radius=center?0:Math.max(w*1.12,(w+h)*n/6);
        x=Math.sin(angle)*radius;y=-Math.cos(angle)*radius;
        if(path==='wheel')r=angle*180/Math.PI;
      }
      return {x,y,r,size,extent:Math.abs(r%180)===90?h/2:width*size/2,high:r?Math.max(h,width*Math.abs(Math.sin(r*Math.PI/180))+h)/2:h*size/2};
    });
    const left=Math.min(...poses.map(p=>p.x-p.extent)),top=Math.min(...poses.map(p=>p.y-p.high));
    strip.style.width=Math.max(...poses.map(p=>p.x+p.extent-left))+'px';
    strip.style.height=Math.max(...poses.map(p=>p.y+p.high-top))+'px';
    poses.forEach(({x,y,r,size},i)=>{
      Object.assign(tokens[i].style,{position:'absolute',left:x-left+'px',top:y-top+'px',translate:'-50% -50%',rotate:r+'deg',scale:String(size)});
    });
  }
  prepareTokens(el,words);
  return true;
}

function travel(el,step,animate,remaining) {
  const t=el.tokens[step], strip=el.firstElementChild, path=el.dataset.path;
  const fit=Number(el.style.getPropertyValue('--fit')),stage=$('stage');
  const zoom=Math.max(1,Math.min(path==='slam'?30:12,stage.clientWidth*.65/(t.offsetWidth*fit*Number(t.style.scale)),stage.clientHeight*.34/(t.offsetHeight*fit*Number(t.style.scale))));
  const x=strip.offsetWidth/2-t.offsetLeft, y=strip.offsetHeight/2-t.offsetTop;
  const target='scale('+zoom+') rotate('+(-parseFloat(t.style.rotate))+'deg) translate('+x+'px,'+y+'px)';
  const from=step && path==='wheel'?strip.style.transform:getComputedStyle(strip).transform;
  strip.getAnimations().forEach(a=>a.cancel());
  strip.style.transform=target;
  if(animate&&step&&path!=='slam') strip.animate([{transform:from},{transform:target}],{duration:visualDuration(clamp(remaining*520||200,70,305),"camera"),easing:'cubic-bezier(.15,.7,.27,1)'});
}
const actions=new Map();
for(const [kind,words] of Object.entries({
  fall:'fall falls falling fell drop drops dropping down sink sinking crash crashing gravity falla faller föll ner ned sjunker kraschar',
  rise:'rise rising rose up high higher fly flying float floating sky heaven lift soar upp högt hög flyga flyger himmel himlen stiger svävar',
  spin:'spin spinning turn turning around twist round roll rolling circle world snurra snurrar runt världen rullar',
  shake:'shake shaking tremble shiver scared nervous rage angry fire burn burning crazy insane skaka skakar rädd arg eld brinner galen',
  boom:'explode exploding boom bang blow blowing burst blast bomb kaboom pop explodera exploderar smäll pang',
  small:'whisper whispers quiet small little soft softly shh tiny silent silence viska viskar tyst liten lilla små',
  big:'loud louder big bigger huge scream screaming shout giant massive everything forever stor stora större skriker allt föralltid',
  fade:'fade fading gone disappear vanish away lost goodbye ghost empty borta försvinner förlorad adjö spöke tom',
  stretch:'stretch long longer slow slowly wait waiting lång längre långsamt vänta väntar',
  pulse:'heart love loving beat beating pulse alive hjärta hjärtat kärlek älskar puls lever'
})) for(const word of words.split(' ')) actions.set(word,kind);
const gestures={
  fall:['translateY(-65%)','translateY(12%)','translateY(-5%)'],
  rise:['translateY(48%)','translateY(-18%)'],spin:['rotate(-165deg) scale(.5)','rotate(8deg)'],
  shake:['translateX(-6%)','translateX(6%)','translateX(-4%)','translateX(3%)'],
  boom:['scale(.55)','scale(1.38)'],small:['scale(1)','scale(.54)'],big:['scale(.65)','scale(1.27)'],
  stretch:['scaleX(.5)','scaleX(1.28)'],pulse:['scale(1.01)','scale(1.18)','scale(1)','scale(1.13)']
};
function wordGesture(token,event,remaining) {
  const key=event.text.toLowerCase().replace(/[^\p{L}]/gu,'');
  const kind=decorations&&actions.get(key);
  if(!kind && !(remaining>.75)) return false;
  if(!takeFresh([kind||"hold"],historyFX)) return false;
  const frames=kind==='fade'?[{opacity:1},{opacity:.22},{opacity:1}]:
    [...(gestures[kind]||['scale(.96)','scale(1.07)']),'none'].map(transform=>({transform}));
  token.animate(frames,{duration:visualDuration(clamp(remaining*820||280,125,kind?560:1100),"word"),easing:'ease-out'});
  if(kind==='boom') scenePulse=2;
  return true;
}
const arrivals={
  slam:'translateX(-75%) skewX(15deg)',drop:'translateY(-85%)',zoom:'scale(2.5)',spin:'rotate(160deg) scale(.2)',
  pop:'scale(.33)',collide:'translateX(70%) scale(.6)',gravity:'translateY(-105%) rotate(-12deg)',
  flip:'perspective(750px) rotateX(-88deg)',swing:'perspective(750px) rotateY(86deg)',
  stretch:'scale(1.7,.54)',squash:'scale(1.25,.04)',rubber:'scale(.26,1.74)',skew:'skewX(-38deg) translateY(28%)',
  fly:'translate(70%,-60%) rotate(9deg)',orbit:'rotate(-55deg) translateX(58%)',fade:'translateY(10%)'
};
const masks={iris:['circle(0%)','circle(75%)'],wipe:['inset(0 100% 0 0)','inset(0)'],split:['inset(0 49%)','inset(0)'],rise:['inset(100% 0 0)','inset(0)']};
function entrance(el,e,remaining) {
  const d=director;
  const kind=takeFresh((e.dense?'fade wipe rise split':themes[e.section]||themes.verse).split(' '),historyFX);
  el.dataset.theme=kind||'fade';
  if(!kind) return;
  const timing={duration:visualDuration(clamp((remaining||.4)*700/(d.bpm>140||d.energy>.68?1.22:1),95,340),"phrase"),easing:'cubic-bezier(.18,.75,.22,1)'};
  const t=el.tokens[0];
  if(masks[kind]) el.firstElementChild.animate(masks[kind].map(clipPath=>({clipPath})),timing);
  else if(kind==='cascade'||kind==='wave') {
    const letters=Array.from(t.textContent);
    t.replaceChildren(...letters.map((letter,i)=>{
      const s=document.createElement('span');
      s.textContent=letter;
      s.style.display='inline-block';
      s.animate([{translate:kind==='wave'?'0 56%':'0 -70%',opacity:.2},{translate:'0 0',opacity:1}],
        {...timing,duration:timing.duration*.7,delay:i*timing.duration*.3/letters.length});
      return s;
    }));
  } else {
    const frames=[{transform:arrivals[kind],opacity:.36}];
    if(['drop','gravity','rubber','pop'].includes(kind)) frames.push({transform:'scale(1.08,.94) translateY(5%)',opacity:1,offset:.71});
    frames.push({transform:'none',opacity:1});
    if(!['tracking','ribbon'].includes(el.dataset.layout)) el.firstElementChild.animate(frames,timing);
  }
}
// Find an enclosed counter in an actual glyph. Exterior pixels are flood-filled first.
function counter(token) {
  const word=token.textContent.toUpperCase();
  if(!/[OQABDPR0689]/.test(word)||word.length>14) return;
  const c=document.createElement('canvas'),g=c.getContext('2d');
  const css=getComputedStyle(token);
  c.width=640;c.height=84;
  g.font=css.fontWeight+' 64px '+css.fontFamily;
  const w=Math.ceil(g.measureText(word).width)+4;
  if(w>640) return;
  g.fillText(word,2,68);
  const px=g.getImageData(0,0,w,84).data,seen=new Uint8Array(w*84);
  let largest=18, point;
  for(let i=0;i<seen.length;i++) {
    if(seen[i]||px[i*4+3]>64) continue;
    const queue=[i];seen[i]=1;
    let x=0,y=0,edge=false;
    for(const j of queue) {
      const col=j%w,row=Math.floor(j/w);
      x+=col;y+=row;
      if(!col||col===w-1||!row||row===83) edge=true;
      for(const k of [j-w,j+w,j-1,j+1]) if(k>=0&&k<seen.length&&!seen[k]&&px[4*k+3]<=64) {seen[k]=1;queue.push(k);}
    }
    if(!edge&&queue.length>largest) {largest=queue.length;point=[x/largest/w,y/largest/84];}
  }
  return point;
}
function dive(el,ghost,next) {
  if(!next.change || next.dense || !['chorus','bridge'].includes(next.section) ||
    next.time-director.lastDive<45 || el.dataset.layout==='path'||choice('intensity')==='calm') return false;
  for(const t of [...el.tokens].reverse()) {
    const box=t.getBoundingClientRect();
    if(box.height<54 || box.width>innerWidth*.85) continue;
    const point=counter(t);
    if(!point) continue;
    const rect=el.getBoundingClientRect();
    ghost.style.transformOrigin=(box.left+box.width*point[0]-rect.left)/rect.width*100+'% '+(box.top+box.height*point[1]-rect.top)/rect.height*100+'%';
    director.lastDive=next.time;
    const anim=ghost.animate([{scale:1,opacity:1},{scale:3,opacity:.65,offset:.58},{scale:13,opacity:0}],{duration:420,easing:'ease-in',fill:'forwards'});
    anim.onfinish=()=>ghost.remove();
    return true;
  }
}
function moveBoard(el,next) {
  const board=$('lyrics'),trail=$('trail'),mode=cameraFor(next);
  const ghost=el.cloneNode(true);
  ghost.removeAttribute('id');ghost.removeAttribute('data-effect');
  ghost.querySelectorAll('.token').forEach(t=>t.style.visibility='visible');
  const start=getComputedStyle(board).transform;
  for(const node of [board,$('focus')]) node.getAnimations().forEach(a=>a.cancel());
  if(next.change||next.gap>4.2||director.hop>=2+next.sequence%4) {
    director.hop=0;
    for(const old of [...trail.children]) old.animate([{opacity:.09},{opacity:0}],{duration:160}).onfinish=()=>old.remove();
  }
  while(trail.children.length>=2) trail.firstChild.remove();
  const duration=visualDuration(clamp((next.duration||1.7)*245,145,next.dense?235:480),"phrase");
  const timing={duration,easing:'cubic-bezier(.24,.08,.19,1)'};
  for(const old of trail.children) {
    old.animate([{opacity:.12,scale:1},{opacity:.035,scale:.72}],{...timing,fill:'forwards'});
  }
  trail.append(ghost);
  const focus=$('focus');
  if(mode==='follow' && dive(el,ghost,next)) {
    focus.animate([{scale:.68,opacity:.18},{scale:1,opacity:1}],{duration:410});
    return;
  }
  const i=(next.sequence||0)%7;
  const [dx,dy]=[[1,0],[.8,.65],[0,1],[-.85,.56],[-1,0],[-.52,-.8],[.66,-.8]][i];
  const k=strength();
  const x=dx*.404, y=dy*(fullscreen ? .35 : .28);
  const origin=Number(el.dataset.anchor)-.5;
  const a=(origin-x)*100,b=-y*100;
  const move='translate('+a+'%,'+b+'%)';
  const theme=el.dataset.theme;
  const exit={
    slam:'translateX(38cqw) skewX(15deg)',zoom:'scale(2.2)',spin:'rotate(32deg) scale(.25)',
    split:'scaleY(.04)',iris:'scale(.25)',rise:'translateY(-18cqh)',wipe:'translateX(15cqw)',
    pop:'scale(.5)',wave:'translateY(-12cqh)',cascade:'translateY(12cqh)',orbit:'rotate(46deg) scale(.6)'
  }[theme]||arrivals[theme]||'translateY(-8%)';
  if(mode==='off'||mode==='edit'||!next.group) {
    if(['gravity','drop','collide'].includes(theme)) {
      const parts=ghost.querySelectorAll('.token');
      parts.forEach((t,j)=>{
        const angle=j*2*Math.PI/parts.length;
        const dest=theme==='collide' ? Math.cos(angle)*24+'cqw '+Math.sin(angle)*30+'cqh':'0 32cqh';
        t.animate([{translate:'0 0'},{translate:dest,rotate:(j%2?18:-18)+'deg'}],
          {duration:duration*.72,delay:duration*.25*j/parts.length,fill:'forwards',easing:'ease-in'});
      });
    }
    const fade=ghost.animate([{opacity:1,transform:getComputedStyle(ghost).transform},{opacity:0,transform:ghost.style.transform||getComputedStyle(ghost).transform+' '+exit}],{...timing,fill:'forwards'});
    fade.onfinish=()=>ghost.remove();
    if(mode==='edit'&&!next.dense) {
      const poses=['translateX(25%)','translateY(-28%)','rotate(14deg)','perspective(1000px) rotateY(-27deg)','scale(1.38)','translateY(15%) scale(.9)','rotate(-8deg) scale(1.12)'];
      focus.animate([{transform:poses[i]},{transform:'none'}],timing);
    }
    return;
  }
  director.hop++;
  const position='translate(-50%,-50%) translate('+x*100+'cqw,'+y*100+'cqh)';
  const fit=Number(el.style.getPropertyValue('--fit'));
  const strip=ghost.querySelector('.lettering');
  if(strip?.style.transform) {
    const pose=getComputedStyle(el.querySelector('.lettering')).transform;
    strip.style.transform='none';
    strip.animate([{transform:pose},{transform:'none'}],timing);
  }
  const end=position+' scale('+fit*.28+')';
  // Keep old ink in the same world coordinates when the camera travels again.
  for(const old of trail.children) {
    if(old===ghost) continue;
    const px=Number(old.dataset.x||0)-a, py=Number(old.dataset.y||0)-b;
    old.style.translate=px+'cqw '+py+'cqh';
    old.dataset.x=px;old.dataset.y=py;
  }
  ghost.style.transform=end;ghost.style.opacity='.13';
  ghost.animate([{transform:position+' scale('+fit+')',opacity:1},
    {transform:position+' scale('+fit*.85+')',opacity:.88,offset:.38},{transform:end,opacity:.13}],timing);
  const linger=ghost.animate([{opacity:.13},{opacity:0}],{delay:duration+1750*mixGain.linger,duration:1000,fill:'forwards'});
  linger.onfinish=()=>ghost.remove();
  board.animate([{transform:(start==='none'?'':start+' ')+move},
    {transform:'translate('+a*.45+'%,'+b*.45+'%) scale('+(1-.14*k)+') rotate('+dx*k*1.6+'deg)',offset:.44},
    {transform:'none'}],timing);
  focus.animate([{opacity:.36},{opacity:1}],timing);

}



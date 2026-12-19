'use strict';

function sampleCover(image) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 48;
  const context = tile.getContext('2d');
  context.drawImage(image, 0, 0, 48, 48);
  const pixels = context.getImageData(0, 0, 48, 48).data;
  const haze = document.createElement('canvas');
  haze.width = haze.height = 96;
  const blur = haze.getContext('2d');
  blur.filter = 'blur(10px) saturate(145%)';
  blur.drawImage(tile,-28,-28,152,152);
  const groups = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const rgb = Array.from(pixels.slice(i, i + 3));
    const peak = Math.max(...rgb);
    if (peak < 25) continue;
    const saturation = (peak - Math.min(...rgb)) / peak;
    const key = rgb.map(value => Math.round(value / peak * 5)).join();
    const group = groups.get(key) ?? { rgb: [0, 0, 0], count: 0, score: 0 };
    group.count++;
    group.score += (.05 + saturation) * Math.sqrt(peak);
    rgb.forEach((value, channel) => group.rgb[channel] += value);
    groups.set(key, group);
  }
  const ranked = Array.from(groups.values()).sort((a,b) => b.score - a.score)
    .map(group => group.rgb.map(value => value / Math.max(...group.rgb)));
  const main = ranked[0] ?? [.85,.85,.85];
  const second = ranked.find(rgb => rgb.some((v,i) => Math.abs(v - main[i]) > .45)) ?? main;
  const tint = (rgb, floor, range) => rgb.map(value => Math.round(floor + value * range)).join();
  return {
    haze, saturation:Math.max(...main)-Math.min(...main),
    top: 'rgb(' + tint(main, 10, 23) + ')', bottom: 'rgb(' + tint(second, 5, 10) + ')',
    flare: tint(main, 12, 243), blue: tint(second, 9, 206), wire: tint(main, 153, 102)
  };
}

// Schedule at presentation time so the cooldown also holds at higher playback rates.
const recentLayouts = new Map();
const recentMoves = new Map();

const families = [
  'translateY(25%)', 'scale(1.24)', 'translateX(-22%) skewX(-12deg)',
  'perspective(500px) rotateX(-54deg)', 'translateY(-23%) scale(.91)',
  'translateX(21%) rotate(-5deg)', 'scale(.72) rotate(7deg)',
  'perspective(460px) rotateY(48deg)', 'scaleX(.58) scaleY(1.13)',
  'translate(-16%,16%) rotate(-9deg)', 'scaleY(.5) translateY(14%)',
  'translate(15%,-18%) skewY(-6deg)'
];
const accents = ['', ' skewY(8deg)', ' rotate(-12deg)', ' scaleX(1.25)'];
const moves = accents.flatMap(accent => families.map(base => base + accent));

function takeFresh(options, history) {
  const now = performance.now();
  const available = options.filter(key => now - (history.get(key) ?? -Infinity) >= 3000);
  if (!available.length) return null;
  const key = available[Math.floor(Math.random() * available.length)];
  history.set(key,now);
  return key;
}

function animateToken(token, remaining, typewriter = false) {
  const fast = remaining < .15;
  const duration = visualDuration(Number.isFinite(remaining) ? clamp(remaining * 580, 65, 230) : 150,"word");
  if (typewriter && !fast && takeFresh(['clip'],recentMoves)) {
    token.animate([{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0)'}],
      {duration, easing:'steps(' + Math.max(1,token.textContent.length) + ')'});
    return;
  }
  // Prefer a new motion family before combining gestures during dense verses.
  const transform = takeFresh(families,recentMoves) ?? takeFresh(moves,recentMoves);
  if (!transform) return;
  const start = {transform, opacity:.58};
  const finish = {transform:'none',opacity:1};
  if (fast) {
    // Start partway through the same gesture to keep short syllables legible.
    token.animate([start,finish], {duration:visualDuration(105,"word"),delay:visualDuration(-40,"word"),easing:'cubic-bezier(.2,.6,.35,1)'});
  } else {
    token.animate([start,finish],{duration,easing:'cubic-bezier(.14,.79,.25,1.08)'});
  }
}

function enterWord(element, text, animate, remaining) {
  element.replaceChildren();
  if (!text) return;
  const span = document.createElement('span');
  span.textContent = text;
  element.dataset.style = animate ? (Number(element.dataset.style || 0) + 1 + Math.floor(Math.random()*3)) % 4 : 0;
  element.append(span);
  fitWord();
  if (animate) animateToken(span, remaining);
}

function fitWord() {
  const el=$('active-line');
  if (el.dataset.path && lines[lastLine]?.text) {el.phrase=null;revealPhrase(el,lines[lastLine],false,0);return;}
  if (el.dataset.layout) return fitPhrase(el);
  const span = $('active-line').firstElementChild;
  if (!span) return;
  span.style.removeProperty('font-size');
  const factor = Math.min(1, $('stage').clientWidth * .84 / span.offsetWidth,
    $('stage').clientHeight * .48 / span.offsetHeight);
  if (factor < 1) span.style.fontSize = factor + 'em';
}
window.addEventListener('resize', fitWord);

function resetBoard() {
  kinetic.reset();
  $('lyrics').getAnimations().forEach(animation => animation.cancel());
  $('focus').getAnimations().forEach(animation => animation.cancel());
  $('trail').replaceChildren();
}

const effectsByWord = new Map();
for (const [effect, words] of Object.entries({
  ink: 'blood bloody bleeding bleed bleeds blod blodet blodig blöder',
  capsules: 'drug drugs pill pills molly droger drog drogerna piller',
  lights: 'cop cops police siren sirens polis polisen poliser snut snuten aina',
  fire: 'fire flames flame burning burns blaze eld elden brinner brann låga lågor lågorna',
  rain: 'rain rainy raining raindrops tears crying regn regnet regnar regndroppar tårar gråter',
  snow: 'snow snowy ice icy frozen winter cold snö snön snöar isen iskall iskallt frusen fryser vinter vintern kyla kall kallt kalla',
  stars: 'star stars starlight galaxy universe stjärna stjärnan stjärnor stjärnorna stjärnljus galax universum',
  heart: 'love loved loving heart hearts heartbeat kärlek kärleken älskar älskling hjärta hjärtat hjärtan hjärtslag',
  notes: 'money cash dollar dollars bills bankroll pengar pengarna stålar deg laxar sedlar para cashen kronor',
  gem: 'diamond diamonds crystal crystals diamant diamanter diamanterna kristall kristaller',
  storm: 'lightning thunder storm thunderstorm blixt blixtar åska åskan storm stormen',
  smoke: 'smoke smoking fog mist haze rök röken röker dimma dimman dis',
  moon: 'moon moonlight midnight måne månen månsken midnatt'
})) {
  for (const word of words.split(' ')) effectsByWord.set(word,effect);
}

function effectFor(text) {
  return effectsByWord.get(text.toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu,'')) ?? '';
}

let hasIllustration = false;
function clearIllustration() {
  if (!hasIllustration) return;
  const layer = $('illustration');
  layer.getContext('2d').clearRect(0,0,layer.width,layer.height);
  hasIllustration = false;
}

// The song clock also drives the artwork so scrubbing reconstructs each cue.
function paintIllustration(cue, position) {
  clearIllustration();
  if (!cue || position - cue.time >= 1.4) return;
  const layer = $('illustration');
  const w = layer.clientWidth, h = layer.clientHeight;
  const ratio = Math.min(devicePixelRatio,Math.sqrt(840000 / Math.max(1,w*h)));
  if (layer.width !== Math.round(w * ratio) || layer.height !== Math.round(h * ratio)) {
    layer.width = Math.round(w * ratio);
    layer.height = Math.round(h * ratio);
  }
  const brush = layer.getContext('2d');
  const progress = clamp((position - cue.time) / 1.4,0,1);
  brush.save();
  brush.scale(ratio,ratio);
  brush.globalAlpha = Math.min(1,.2 + progress * 14,(1-progress)*2.1);
  const size = Math.min(w,h);
  if (edgeEffects[cue.effect]) {
    drawEdgeEffect(brush, cue.effect, progress, w, h);
  } else if (cue.effect === 'lights') {
    const sweep = Math.cos(progress * Math.PI * 2);
    for (const side of [-1,1]) {
      const rgb = side < 0 ? '255,20,55' : '36,94,255';
      const x = .5 + side * (.43 - progress * .38);
      const y = .53 + side * .17 * sweep;
      glow(w,h,x,y,.55,h/w * 1.3,rgb,.5 + side * sweep * .24);
      glow(w,h,x,y,.48,h/w * .05,rgb,.64);
      glow(w,h,x,y,.12,h/w * .02,'231,246,255',.83);
    }
  } else if (cue.effect === 'ink') {
    glow(w,h,.5,.5,.74,h/w,'202,0,32',.41);
    for (let i=0;i<24;i++) {
      const seed = (i * .618034) % 1;
      const x = w * ((i * .317 + .02) % 1);
      const length = h * (.06 + .47 * seed ** 3) * Math.sqrt(progress);
      const radius = size * (.002 + .013 * seed);
      brush.fillStyle = i % 3 ? '#a20a25' : '#e21636';
      brush.beginPath();
      brush.moveTo(x - radius * 2,0);
      brush.bezierCurveTo(x + radius,0,x - radius * 1.8,length,x,length + radius);
      brush.bezierCurveTo(x + radius * 1.8,length,x - radius,0,x + radius * 2,0);
      brush.fill();
      if (i % 3 === 0) {
        brush.beginPath();
        brush.ellipse(x,length + progress ** 2 * h * seed,radius * .44,radius * .81,0,0,Math.PI*2);
        brush.fill();
      }
    }
  } else {
    glow(w,h,.77,.58,.64,h/w,'157,66,249',.35);
    glow(w,h,.18,.45,.48,h/w,'38,202,214',.31);
    for (let i=0;i<9;i++) {
      const seed = i * .618034 % 1;
      const side = i % 2 ? 1 : -1;
      const r = size * (.009 + seed * .017);
      brush.save();
      brush.translate(w*(.5 + side*(.26 + .22 * seed + .045*Math.sin(i+progress*4))),
        h*((i * .383 % 1) + .21 - progress * .47));
      brush.rotate(i + progress * side * 2.4);
      brush.beginPath();
      brush.roundRect(-2.3*r,-r,4.6*r,2*r,r);
      brush.clip();
      brush.fillStyle = '#fff5e3';
      brush.fillRect(-2.3*r,-r,4.6*r,2*r);
      brush.fillStyle = i % 3 ? '#b456ed' : '#16c7c9';
      brush.fillRect(0,-r,2.3*r,2*r);
      brush.fillStyle = '#ffffff88';
      brush.fillRect(-1.6*r,-.63*r,3.2*r,.19*r);
      brush.restore();
    }
  }
  brush.restore();
  hasIllustration = true;
}

let bass = 0, snap = 0, lastSpark = 0;
let analyser, bins;
const sparks = [];
function connectDemoMeter(audio, node, gain) {
  analyser = audio.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = .16;
  bins = new Float32Array(analyser.frequencyBinCount);
  node.connect(analyser).connect(gain).connect(audio.destination);
}
function resetLevels() {
  bass = snap = scenePulse = 0;
  sparks.length = 0;
  $('active-line').style.removeProperty('--beat-scale');
}
function hit(low, sharp) {
  tempoHit(low,sharp,performance.now());
  bass = Math.max(bass, low);
  sharp=Math.min(1.5,sharp*mixGain.snare);
  snap = Math.max(snap, sharp);
  const now = performance.now();
  if (sharp < .29 || now - lastSpark < 115) return;
  lastSpark = now;
  for (let i = 0; i < 32 * sharp; i++) {
    const side = i % 2 ? 1 : -1;
    sparks.push({ x: .5 + side * (.18 + .26 * Math.random()), y: .49 + .34 * Math.random(),
      vx: side * (.025 + .13 * Math.random()), vy: -.12 - Math.random() * .37, life: .65 + Math.random() * .35 });
  }
}
function advanceLevels(ms, demo) {
  const dt = Math.min(ms, 150) / 1000;
  bass *= Math.exp(-7 * dt);
  snap *= Math.exp(-14 * dt);
  if (demo) {
    analyser.getFloatFrequencyData(bins);
    const resolution = analyser.context.sampleRate / analyser.fftSize;
    let low = 0, sharp = 0;
    const bands=new Float32Array(64);
    for (let i = 1; i < bins.length && i * resolution < 8000; i++) {
      const energy = 10 ** (bins[i] / 10);
      const hz=i*resolution;
      const band=Math.floor(hz<500?hz/25:20+10*Math.log2(hz/500));
      if(band<64)bands[band]+=energy;
      if (i * resolution < 110) low += energy;
      if (i * resolution > 1500) sharp += energy;
    }
    kinetic.audio(bands.map(Math.sqrt));
    hit(Math.min(1, Math.sqrt(low) * 23), Math.min(1, Math.sqrt(sharp) * 240));
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += .38 * dt;
    p.life -= dt * 1.32;
    if (p.life <= 0) sparks.splice(i, 1);
  }
  const lift=director.section==='chorus'?1.6:director.section==='bridge'?.64:1;
  director.drop=(director.drop||0)*Math.exp(-6*dt);
  $('active-line').style.setProperty('--beat-scale', 1 + (bass*.023*lift*mixGain.bass+director.drop*.045*mixGain.kick)*strength());
}


function drawEclipse(ctx, width, height, color, t) {
  const size = Math.min(width * .36, height * .42);
  const x = width / 2, y = height / 2;
  const radius = size * (.87 + bass * .09 * mixGain.bass + .022 * Math.sin(t));
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(-.27 + .06 * Math.sin(t * .6));
  ctx.globalCompositeOperation = 'lighter';
  function halo(cx, cy, rx, ry, rgb, intensity) {
    ctx.save();
    ctx.translate(cx,cy);
    ctx.scale(rx,ry);
    const light = ctx.createRadialGradient(0,0,0,0,0,1);
    light.addColorStop(0, 'rgba(' + rgb + ',' + intensity + ')');
    light.addColorStop(.42, 'rgba(' + rgb + ',' + intensity * .35 + ')');
    light.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = light;
    ctx.fillRect(-1,-1,2,2);
    ctx.restore();
  }
  const pulse = .38 + (.29 * bass * mixGain.bass + .11 * scenePulse)*mixGain.pulse;
  halo(-radius, 0, width * .58, height * .74, color.blue, pulse);
  halo(radius, 0, width * .55, height * .84, color.flare, pulse);
  for (const [px,py,m] of stars) {
    const sx = (px - .5) * width * 1.32;
    const sy = (py - .5) * height * 1.7 + 11 * Math.sin(t + px * 10);
    ctx.fillStyle = 'rgba(238,244,255,' + (.18 + .6 * m ** 4) + ')';
    ctx.fillRect(sx,sy,1 + m ** 4,1 + m ** 4);
  }
  const edge = ctx.createConicGradient(t * .12,0,0);
  [color.flare,color.blue,color.blue,color.flare,color.flare].forEach((rgb,i) =>
    edge.addColorStop(i / 4,'rgb(' + rgb + ')'));
  ctx.strokeStyle = edge;
  for (let i = 0; i < 26; i++) {
    ctx.beginPath();
    ctx.arc(0,0,radius,0,Math.PI * 2);
    ctx.lineWidth = 1 + radius * .002 * i * i;
    ctx.globalAlpha = .56 / (1 + i * 1.6);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  const shadow = ctx.createRadialGradient(0,0,0,0,0,radius);
  shadow.addColorStop(0,'#03040a');
  shadow.addColorStop(.84,'#060811');
  shadow.addColorStop(1,'rgba(4,5,12,.76)');
  ctx.fillStyle = shadow;
  ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  for (const side of [-1,1]) {
    const rgb = side > 0 ? color.flare : color.blue;
    const cx = radius * side;
    const cy = Math.sin(t * .53) * size * .05;
    halo(cx,cy,size * .49,size * .42,rgb,.72);
    halo(cx,cy,width * .49, size * .078,rgb,.65 + snap * .3);
    halo(cx,cy,width * .4,2 + snap * 4,'230,241,255',.83);
    halo(cx,cy,size * .08,size * .08,'255,255,255',.9);
    for (let i = 0; i < 9; i++) {
      const tilt = .15 * Math.sin(t * .42 + i * .12);
      ctx.beginPath();
      ctx.ellipse(0,0,radius * (1.42 + i * .12),radius * (.21 + i * .014),tilt,
        side > 0 ? -.75 : Math.PI - .71, side > 0 ? 1.18 : Math.PI + 1.11);
      ctx.strokeStyle = 'rgba(' + rgb + ',' + (.12 + .08 * Math.cos(i + t)) + ')';
      ctx.lineWidth = .7;
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = 'rgb(' + color.wire + ')';
  ctx.lineWidth = 1.6;
  for (const p of sparks) {
    ctx.globalAlpha = p.life;
    ctx.beginPath();
    ctx.moveTo(p.x * width, p.y * height);
    ctx.lineTo((p.x - p.vx * .032) * width, (p.y - p.vy * .032) * height);
    ctx.stroke();
  }
  ctx.restore();
}

// Critically damped follow. Retarget without restarting the glide or
// losing velocity. A step settles to 95% in about one second at any FPS.
function softSpotlight(){
  let last, vx=0, vy=0;
  return {x:.5,y:.5,alpha:0,boost:0,
    step(now,x,y,level,limit){
      const dt=last==null ? 0 : Math.min(.075,Math.max(0,(now-last)/1000));
      last=now;
      const speed=4.6*mixGain.follow, decay=Math.exp(-speed*dt);
      if(speed===0){vx=vy=0;x=this.x;y=this.y}
      const dx=this.x-x, dy=this.y-y;
      const ux=vx+speed*dx, uy=vy+speed*dy;
      this.x=x+(dx+ux*dt)*decay;
      this.y=y+(dy+uy*dt)*decay;
      vx=(vx-speed*ux*dt)*decay;
      vy=(vy-speed*uy*dt)*decay;
      const target=Math.min(limit,level+this.boost);
      this.alpha+=(target-this.alpha)*(1-Math.exp(-dt/(target > this.alpha ? .16 : .36)));
      this.boost*=Math.exp(-dt/.34);
    }
  };
}
const posterLight=softSpotlight();
function drawSpotlight(ctx, width, height, color, t) {
  const silver = palette === 'silver';
  ctx.fillStyle = silver ? '#29282a' : '#040609';
  ctx.fillRect(0,0,width,height);
  const light=choice('lighting');
  if (light==='gradient') {
    const grad=ctx.createLinearGradient(0,0,width,height);
    grad.addColorStop(0,color.top);grad.addColorStop(1,color.bottom);
    ctx.fillStyle=grad;ctx.fillRect(0,0,width,height);
  }
  if(light==='flow') glow(width,height,.5+.36*Math.cos(t*.62),.44+.27*Math.sin(t*.6),.58,.65,color.blue,.24);
  if (color.haze && ['art','drift'].includes(light)) {
    ctx.globalAlpha = light==='art'?.23:.4;
    const drift=light==='art'?0:t;
    ctx.drawImage(color.haze,width*(-.16+.08*Math.sin(drift*.25)),height*(-.15+.09*Math.cos(drift*.17)),width*1.32,height*1.3);
    ctx.globalAlpha = 1;
  }
  const ink = director.section==='bridge'?color.blue:color.flare;
  const anchor = $('intro').hidden ? director.lightX ?? Number($('active-line').dataset.anchor ?? .5) : .5;
  const energy=(bass*.08*mixGain.bass+scenePulse*.033+(director.drop||0)*.07*mixGain.kick)*strength()*mixGain.pulse;
  const level=.14+energy*(director.section==='chorus'?1.2:director.section==='bridge'?.6:1);
  posterLight.step(performance.now(),clamp(anchor,.12,.88),.5,level*mixGain.light,Math.min(.6,.31*mixGain.light));
  if(!motion) posterLight.alpha=.14*mixGain.light;
  const center=posterLight.x+.032*Math.sin(t*.53);
  glow(width,height,center,.5+.04*Math.sin(t),.46*(.55+.45*mixGain.soft),height/width*1.32,ink,posterLight.alpha);
  glow(width,height,1-center,.26,.92,height/width*.41,ink,.075+posterLight.alpha*.14);
  glow(width,height,.23 + .24 * Math.sin(t * .22),.98,.65,height / width,color.blue,.12);
  glow(width,height,.81,.94,.47,height / width,silver ? color.blue : '236,146,69',.1);
  if (silver) {
    glow(width,height,.19,.68,.34,height / width,'0,0,0',.38);
    glow(width,height,.81,.68,.34,height / width,'0,0,0',.38);
  }
  ctx.save();
  ctx.fillStyle = 'rgb(' + ink + ')';
  for (const p of sparks) {
    ctx.globalAlpha = p.life * .44;
    ctx.fillRect(p.x * width,p.y * height,2,2);
  }
  ctx.restore();
}

function fitPhrase(element) {
  const stage = $('stage');
  const available = stage.clientHeight - (fullscreen ? 94 : stage.clientHeight < 520 ? 152 : 216);
  const quote = element.dataset.layout === 'quote';
  const em = quote ? parseFloat(getComputedStyle(element).fontSize) : 0;
  const width = stage.clientWidth * (filmLayouts.includes(element.dataset.layout) ? .78 : .62);
  const factor=director.section==='bridge'?.78:director.section==='chorus'?1.18:1;
  const scale = Math.min(factor, width*factor / (element.offsetWidth + 3.3 * em), available / (element.offsetHeight + em));
  element.style.setProperty('--fit', Math.max(.02,scale));
  if (element.visibleStep >= 0) followToken(element,element.visibleStep,false,0);
}

const filmLayouts = ['billboard','collage','contrast','tracking','ribbon','descent'];
let preferFilm = true;

function layoutFor(event) {
  const length = event.group.length;
  const directed=stageLayout(event);
  if(directed) return directed;
  const layouts = ['typewriter','block','initial','headline','quote','corner','offset','split','slant','verse','masthead','stanza'];
  if(event.dense) return takeFresh(['stanza','offset','slant','contrast','masthead','typewriter'],recentLayouts)??'plain';
  if (length >= 5) layouts.push('pivot');
  if (length <= 6) layouts.push('cascade','stack');
  if (length === 1) return 'solo';
  const film = filmLayouts.filter(name => {
    if (name === 'descent') return length >= 4 && length <= 9;
    if (name === 'billboard') return length >= 3 && length <= 13;
    if (name === 'ribbon') return length >= 5 && length <= 16;
    return length >= 3;
  });
  if (!motion) return [...layouts,...film][event.sequence % (layouts.length + film.length)];
  const [first,second] = preferFilm ? [film,layouts] : [layouts,film];
  preferFilm = !preferFilm;
  return takeFresh(first,recentLayouts) ?? takeFresh(second,recentLayouts) ?? 'plain';
}

function composePhrase(element, event) {
  element.getAnimations().forEach(animation => animation.cancel());
  const layout = layoutFor(event);
  element.replaceChildren();
  element.className = 'active-line composition';
  element.removeAttribute('data-style');
  element.dataset.layout = layout;
  delete element.dataset.path;
  element.style.setProperty('--rows',Math.max(2,event.group.length-1));
  element.dataset.anchor = filmLayouts.includes(layout) || ['path','center','ring','fan'].includes(layout) || event.section==='chorus' ? .5 : event.sequence % 2 ? .405 : .595;
  element.dataset.side = event.sequence % 2 ? 'left' : 'right';
  element.style.setProperty('--shift', (Number(element.dataset.anchor) - .5) * 100 + 'cqw');
  const words = event.group;
  if(composeStage(element,event,layout)) return;
  if (filmLayouts.includes(layout)) return composeFilm(element,words,layout);
  if (layout === 'pivot') {
    const pivot = Math.floor(words.length / 2);
    for (const part of [words.slice(0,pivot),[words[pivot]],words.slice(pivot+1)]) {
      const section = document.createElement('div');
      section.className = 'pivot-part';
      for (const word of part) {
        const token = document.createElement('span');
        token.className = 'token';
        token.textContent = word;
        section.append(token);
      }
      element.append(section);
    }
    prepareTokens(element, words);
    return;
  }
  if (layout === 'initial') {
    const initial = document.createElement('b');
    initial.textContent = words[0].match(/[\p{L}\p{N}]/u)?.[0] ?? '';
    initial.setAttribute('aria-hidden','true');
    element.append(initial);
  }
  const block = document.createElement('div');
  block.className = 'lettering';
  element.append(block);
  const singleRows = ['solo','stack','cascade'].includes(layout);
  const columns = Math.max(3, Math.round(Math.sqrt(words.length)));
  const count = singleRows ? words.length : ['headline','masthead'].includes(layout)
    ? 2 + Math.ceil((words.length - 2) / columns) : Math.ceil((words.length - 1) / columns) + 1;
  let index = 0;
  for (let r = 0; r < count; r++) {
    const row = document.createElement('div');
    row.className = 'type-row';
    const headline = ['headline','masthead'].includes(layout) && r === 0;
    const amount = singleRows || headline || r === count - 1 ? 1 : Math.ceil((words.length - 1 - index) / (count - 1 - r));
    if (layout === 'cascade') row.style.marginLeft = r * 1.25 + 'em';
    if (layout === 'block') row.style.fontSize = [1.12,.91,1,.97][r % 4] + 'em';
    for (let j = 0; j < amount; j++) {
      const token = document.createElement('span');
      token.textContent = words[index++];
      token.className = 'token';
      if (layout === 'block' && token.textContent.length === 1) token.classList.add('serif');
      row.append(token);
    }
    block.append(row);
  }
  prepareTokens(element, words);
}

function prepareTokens(element, words) {
  element.phrase = words;
  element.tokens = Array.from(element.querySelectorAll('.token'));
  element.visibleStep = -1;
  fitPhrase(element);
}

function revealPhrase(element, event, animate, remaining) {
  const fresh = element.phrase !== event.group || !element.dataset.layout;
  if (fresh) { composePhrase(element, event); element.dataset.theme='fade'; }
  if (fresh && animate && !$('lyrics').getAnimations().length) {
    element.animate([{scale:.94,opacity:.45},{scale:1,opacity:1}],
      {duration:185,easing:'ease-out'});
  }
  const tokens = element.tokens;
  const shadow=element.querySelector('b[data-at]');
  if(shadow) shadow.style.visibility=event.step>=Number(shadow.dataset.at)?'visible':'hidden';
  const previous = element.visibleStep;
  if (previous >= 0) tokens[previous].classList.remove('spoken');
  for (let i = previous + 1; i <= event.step; i++) tokens[i].style.visibility = 'visible';
  for (let i = event.step + 1; i <= previous; i++) tokens[i].style.visibility = 'hidden';
  element.visibleStep = event.step;
  const current = tokens[event.step];
  current.classList.add('spoken');
  followToken(element,event.step,animate,remaining);
  const anchor=Number(element.dataset.anchor);
  // Keep the pool of light near the phrase, even on rapid alternating words.
  director.lightX=.5;
  if(!['tracking','ribbon','path'].includes(element.dataset.layout)){
    const start=Math.max(0,event.step-3);
    let center=0;
    for(let i=start;i<=event.step;i++)center+=tokens[i].offsetLeft+tokens[i].offsetWidth/2;
    center/=event.step-start+1;
    const fit=Number(element.style.getPropertyValue('--fit'));
    director.lightX=anchor+clamp((center-element.offsetWidth/2)*fit/Math.max(1,$('stage').clientWidth),-.17,.17);
  }
  if (!animate) return;
  const layout = element.dataset.layout;
  if(fresh && !event.step && layout!=='path') entrance(element,event,remaining);
  if(wordGesture(current,event,remaining)) return;
  const duration = visualDuration(clamp(remaining * 620 || 160,75,310),"word");
  if (layout === 'billboard' && takeFresh(['billHit'],recentMoves) && current.parentElement === element.querySelector('.type-row:nth-child(2)')) {
    current.animate([{transform:'scale(1.42)',opacity:.15},{transform:'scale(.96)',offset:.74},{transform:'none'}],
      {duration,easing:'ease-out'});
  } else if (layout === 'collage' && remaining > .13 && takeFresh(['clip'],recentMoves)) {
    current.animate([{clipPath:'inset(0 49% 0 49%)',filter:'blur(3px)'},{clipPath:'inset(0)',filter:'none'}],
      {duration,easing:'ease-out'});
  } else animateToken(current,remaining,layout === 'typewriter');
}

const edgeEffects = {
  fire: ['255,98,24', 48],
  rain: ['122,191,255', 72],
  snow: ['198,237,255', 36],
  stars: ['251,222,141', 19],
  heart: ['255,88,138', 8],
  notes: ['112,218,162', 8],
  gem: ['128,231,255', 6],
  storm: ['174,163,255', 2],
  smoke: ['172,184,220', 9],
  moon: ['255,230,174', 1]
};

function drawEdgeEffect(brush, kind, t, w, h) {
  const [rgb,count] = edgeEffects[kind];
  const size = Math.min(w,h);
  glow(w,h,.12,kind === 'fire' ? 1 : .35,.45,h/w,rgb,.22);
  glow(w,h,.92,.72,.44,h/w,rgb,.14);
  const ink = 'rgb(' + rgb + ')';
  brush.lineCap = 'round';
  brush.lineJoin = 'round';
  for (let i=0; i<count; i++) {
    // Deterministic paths keep the decoration aligned when playback seeks.
    const a = (i * .618034 + .3) % 1;
    const b = (i * .414214 + .17) % 1;
    const side = i % 2 ? -1 : 1;
    const phase = a * 6.28 + t * 4;
    const edge = .5 + side * (.33 + .15 * a);
    brush.save();
    brush.strokeStyle = brush.fillStyle = ink;
    brush.globalAlpha *= .40 + b * .52;
    brush.lineWidth = Math.max(1,size*.002);
    brush.beginPath();
    if (kind === 'rain') {
      const x = w * ((i * .371 + .2) % 1) - t * h * .12;
      const y = h * ((a + t * (1.1 + b)) % 1);
      brush.globalAlpha *= .5;
      brush.moveTo(x,y);
      brush.lineTo(x - size*.008,y + size*(.025 + b*.064));
      brush.stroke();
    } else if (kind === 'fire') {
      const age = (b + t * .98) % 1;
      const x = w * a + Math.sin(phase*1.8)*size*.02;
      const y = h * (1 - age*(.17+.54*b));
      brush.globalAlpha *= 1-age;
      brush.fillStyle = i%2 ? '#ffca61' : '#ff6121';
      brush.ellipse(x,y,size*.003,size*(.005+.012*a),Math.sin(phase)*.36,0,Math.PI*2);
      brush.fill();
    } else if (kind === 'storm') {
      brush.globalAlpha *= Math.sin(t*Math.PI);
      brush.shadowBlur = 14;
      brush.shadowColor = ink;
      for (let k=0;k<=14;k++) {
        const x = w * edge + side * size * (.05*Math.sin(k*17+i) - k*.006);
        const y = h * k * .049 * Math.min(1,t*5);
        brush.lineTo(x,y);
      }
      brush.stroke();
    } else if (kind === 'smoke') {
      const x = edge * w + .055*w*Math.cos(phase);
      const y = h * (.84 - .51*t + .3*(b-.5));
      const radius = size * (.1 + t*.22);
      const mist = brush.createRadialGradient(x,y,0,x,y,radius);
      mist.addColorStop(0,'rgba(' + rgb + ',.26)');
      mist.addColorStop(1,'rgba(' + rgb + ',0)');
      brush.fillStyle = mist;
      brush.fillRect(x-radius,y-radius,radius*2,radius*2);
    } else if (kind === 'moon') {
      brush.translate(w*.83,h*(.33-.13*t));
      brush.scale(size*.087,size*.087);
      brush.rotate(-.56);
      brush.arc(0,0,1,Math.PI*.31,Math.PI*1.69);
      brush.bezierCurveTo(-.45,-.58,-.45,.58,.562,.827);
      brush.shadowColor = ink;
      brush.shadowBlur = 30;
      brush.fill();
    } else {
      const falling = kind === 'notes' || kind === 'snow';
      const fixed = kind === 'stars' || kind === 'gem';
      const y = fixed ? .12+b*.76 : falling ? (b+t*.6)%1 : .98-b*.36-t*.52;
      brush.translate(w * edge + size*.037*Math.sin(phase),h*y);
      const radius = size * (.014 + a*.017);
      brush.scale(radius,radius);
      brush.lineWidth = .075;
      if (kind === 'stars') {
        const pulse = .63 + .43*Math.sin(phase*2);
        brush.scale(pulse,pulse);
        brush.rotate(.28*t);
        for (let j=0;j<4;j++) {
          brush.moveTo(0,-1);
          brush.quadraticCurveTo(.04,-.05,1,0);
          brush.lineTo(0,0);
          brush.rotate(Math.PI/2);
        }
        brush.fill();
      } else if (kind === 'snow') {
        brush.rotate(phase*.35);
        brush.scale(.3,.3);
        brush.lineWidth=.16;
        for (let j=0;j<6;j++) {
          brush.moveTo(0,0);
          brush.lineTo(0,1);
          brush.moveTo(-.3,.52);
          brush.lineTo(0,.74);
          brush.lineTo(.3,.52);
          brush.rotate(Math.PI/3);
        }
        brush.stroke();
      } else if (kind === 'heart') {
        brush.rotate(Math.sin(phase)*.32);
        brush.moveTo(0,1);
        brush.bezierCurveTo(-2,-.4,-.54,-1.48,0,-.52);
        brush.bezierCurveTo(.54,-1.48,2,-.4,0,1);
        brush.closePath();
        if (i%3) brush.stroke(); else brush.fill();
      } else if (kind === 'gem') {
        brush.rotate(.28*Math.sin(phase));
        brush.moveTo(-1,-.28);
        for (const [x,y] of [[-.55,-.77],[.55,-.77],[1,-.28],[0,1],[-1,-.28],[1,-.28]]) brush.lineTo(x,y);
        brush.moveTo(-.53,-.77);
        brush.lineTo(0,1);
        brush.lineTo(.53,-.77);
        brush.stroke();
      } else if (kind === 'notes') {
        brush.rotate(side*phase*.63);
        brush.scale(1.3,Math.cos(phase)*.87);
        brush.rect(-1,-.5,2,1);
        brush.rect(-.87,-.37,1.74,.74);
        brush.moveTo(.24,0);
        brush.arc(0,0,.24,0,Math.PI*2);
        brush.stroke();
      }
    }
    brush.restore();
  }
}

function composeFilm(element, words, layout) {
  const block = document.createElement('div');
  block.className = 'lettering';
  element.append(block);
  const groups = [];
  if (layout === 'billboard') {
    // Feature a substantial interior word and keep the surrounding lyrics in order.
    const weight = i => Math.min(7,words[i].length) - Math.abs(i-words.length*.4)*.5;
    let hero = 1;
    for (let i=2;i<words.length-1;i++) {
      if (weight(i)>weight(hero)) hero=i;
    }
    groups.push(words.slice(0,hero),[words[hero]],words.slice(hero+1));
  } else {
    const rows = words.length <= 6 ? 2 : words.length <= 11 ? 3 : 4;
    let columns = Math.ceil(words.length/rows);
    if (layout === 'ribbon') columns = words.length;
    if (layout === 'descent') columns = 1;
    for (let i=0;i<words.length;i+=columns) groups.push(words.slice(i,i+columns));
  }
  let index = 0;
  for (const [r, group] of groups.entries()) {
    const row = document.createElement('div');
    row.className = 'type-row';
    if (layout === 'descent') row.style.marginLeft = r * 1.12 + 'em';
    for (const word of group) {
      const token = document.createElement('span');
      token.className = 'token';
      token.textContent = word;
      if (layout === 'collage') token.classList.add(['heavy','round','italic','outline','round','spaced'][index%6]);
      if (layout === 'contrast' || layout === 'tracking')
        token.classList.add(word.length < 4 ? (layout === 'contrast' ? 'italic' : 'spaced') : 'round');
      if (layout === 'descent' && r%2) token.classList.add('outline');
      row.append(token);
      index++;
    }
    block.append(row);
  }
  prepareTokens(element, words);
}

function followToken(element, step, animate, remaining) {
  const layout = element.dataset.layout;
  if(layout==='path') return travel(element,step,animate,remaining);
  if(choice('camera')==='off') return;
  if (layout !== 'tracking' && layout !== 'ribbon') {
    if (!motion || !animate || choice('camera')==='off' || element.tokens.length<4 ||
      !['flow','grid','block','stanza','headline','sandwich'].includes(layout) || remaining<.23) return;
    const strip=element.querySelector('.lettering');
    if(!strip) return;
    const t=element.tokens[step], k=strength();
    const x=(strip.offsetWidth/2-t.offsetLeft-t.offsetWidth/2)*.14*k;
    const y=(strip.offsetHeight/2-t.offsetTop-t.offsetHeight/2)*.12*k;
    const transform=step===element.tokens.length-1?'none':'translate('+x+'px,'+y+'px) scale('+(1+.056*k)+')';
    const old=getComputedStyle(strip).transform;
    strip.style.transform=transform;
    if(step) strip.animate([{transform:old},{transform}],{duration:visualDuration(clamp(remaining*500,90,330),"camera"),easing:'ease-out'});
    return;
  }
  const current = element.tokens[step];
  const strip = element.firstElementChild;
  const stage = $('stage');
  const fit = Number(element.style.getPropertyValue('--fit'));
  const ribbon = layout === 'ribbon';
  const zoom = motion ? Math.max(1,Math.min(ribbon ? 4.5 : 1.48,
    stage.clientWidth * .67 / Math.max(1,current.offsetWidth * fit),
    stage.clientHeight * .42 / Math.max(1,current.offsetHeight * fit))) : 1;
  const x = (strip.offsetWidth/2 - current.offsetLeft - current.offsetWidth/2) * zoom;
  const y = (strip.offsetHeight/2 - current.offsetTop - current.offsetHeight/2) * zoom;
  const target = motion ? 'translate(' + x*(ribbon ? 1 : .72) + 'px,' + y*.74 + 'px) scale(' + zoom + ')' : 'none';
  const previous = getComputedStyle(strip).transform;
  strip.getAnimations().forEach(animation => animation.cancel());
  strip.style.transform = target;
  if (animate && previous !== 'none') {
    strip.animate([{transform:previous},{transform:target}],
      {duration:visualDuration(clamp(remaining * 680 || 180,65,330),"word"),easing:'cubic-bezier(.21,.64,.27,1)'});
  }
}

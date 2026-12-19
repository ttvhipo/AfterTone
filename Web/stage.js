'use strict';

const $ = id => document.getElementById(id);
const bridge = window.chrome?.webview;
const send = message => bridge?.postMessage(message);
const setText = (id, value) => { if ($(id).textContent !== value) $(id).textContent = value; };
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem('aftertone.' + key)) ?? fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('aftertone.' + key, JSON.stringify(value)); return true; }
    catch { return false; }
  },
  remove(key) { localStorage.removeItem('aftertone.' + key); }
};

const demoLines = [
  [0, ''], [4, 'Streetlights fold into the rain'], [9, 'We let the whole night slow'],
  [15, 'Stay inside the glow (stay)'], [21, 'Let the city fall away'],
  [27, 'Every window holds a star'], [33, 'We could follow where they go'],
  [39, 'Leave the morning at the door'], [45, 'Stay inside the glow'],
  [51, 'Till the sky comes back in blue'], [58, '']
].map(([time, text]) => ({ time, text }));
const demoTrack = { key: 'demo', title: 'Windowlight', artist: 'Aftertone Demo', duration: 62,
  position: 0, rate: 1, playing: false, canToggle: true, canPrevious: true, canSeek: true };
const palettes = {
  silver: { top: '#343235', bottom: '#18181a', flare: '218,200,209', blue: '113,110,118', wire: '226,212,220' },
  jade: { top: '#080c1a', bottom: '#04080e', flare: '32,232,193', blue: '109,82,255', wire: '165,255,226' },
  amber: { top: '#251912', bottom: '#160c0a', flare: '221,131,55', blue: '143,48,38', wire: '254,191,110' },
  violet: { top: '#21182e', bottom: '#100c1e', flare: '147,104,235', blue: '63,75,174', wire: '198,157,255' }
};

let palette = store.get('palette', 'auto');
if (!Object.hasOwn(palettes, palette)) palette = 'auto';
let poster = store.get('poster', true);
let decorations = store.get('decorations', true);
let reactive = store.get('reactive', true);
let coverTheme;
let motion = store.get('motion', !matchMedia('(prefers-reduced-motion: reduce)').matches) === true;
let offset = Number(store.get('offset', 0)) || 0;
let mode = 'auto';
let liveTrack = null;
let mediaError = false;
let hadTrack = false;
let track = null;
let trackReceived = performance.now();
let lines = [];
let sourceLines = [];
let backing = [];
let introEnd = 0;
let lastBacking = null;
let state = '';
let lastLine = -2;
let requestId = 0;
let scrub = false;
let toastTimer;
let demoAudio;
let demoBuffer;
let demoNode;
let demoAnchor = 0;
let demoPosition = 0;
let demoStarting = false;
let toneFrame = 0;
let scenePulse = 0;
let sceneTime = 0;
let fullscreen = false;

function parseLrc(source) {
  const shift = Number(source.match(/^\s*\[offset\s*:\s*([+-]?\d+)\s*\]/im)?.[1] ?? 0) / 1000;
  const cues = [];
  for (const row of source.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d{1,4}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const text = row.slice(stamps.at(-1).index + stamps.at(-1)[0].length).trim();
    for (const [, min, sec, fraction] of stamps) {
      if (Number(sec) >= 60) continue;
      cues.push({ time: Math.max(0, Number(min) * 60 + Number(sec) + Number('0.' + (fraction ?? '0')) - shift), text, shift });
    }
  }
  return cues.sort((a, b) => a.time - b.time).reduce((merged, cue) => {
    const previous = merged.at(-1);
    if (previous?.time !== cue.time) merged.push(cue);
    else if (cue.text && previous.text !== cue.text) {
      const joiner = /^[（(\[]/.test(cue.text) || /^[（(\[]/.test(previous.text) ? ' ' : ' / ';
      previous.text = [previous.text, cue.text].filter(Boolean).join(joiner);
    }
    return merged;
  }, []);
}

function lineAt(time) {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (lines[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

function importKey() { return 'lrc.' + JSON.stringify([track?.title, track?.artist, track?.album]); }
function activeTrack() {
  if (mode === 'demo' || (mode === 'auto' && !liveTrack && !hadTrack && !mediaError)) return demoTrack;
  return liveTrack;
}

// Kinetic Lyrics title ticker. Both backgrounds share a clock so a Blend
// handoff or resize keeps the same part of the title in view.
const titleStrips = [...document.querySelectorAll('.song-title')];
let tickerTitle = '';
function updateTicker() {
  const title = track?.title?.trim() || '';
  const sample = titleStrips[0];
  const phase = title === tickerTitle ? sample.getAnimations()[0]?.currentTime ?? 0 : 0;
  tickerTitle = title;
  const unit = title + ' — ';
  sample.textContent = title ? unit : '';
  const width = Math.max(1, sample.getBoundingClientRect().width);
  const copies = Math.max(1, Math.ceil(1.15 * $('stage').clientWidth / width));
  const half = title ? unit.repeat(copies) : '';
  for (const strip of titleStrips) {
    strip.getAnimations().forEach(a => a.cancel());
    strip.textContent = half + half;
    if (!title || !motion) continue;
    const loop = strip.animate([{transform:'translateX(0)'},{transform:'translateX(-50%)'}],
      {duration:90000, iterations:Infinity, easing:'linear'});
    loop.currentTime = phase;
  }
}
new ResizeObserver(updateTicker).observe($('stage'));

function reconcile() {
  const next = activeTrack();
  const changed = next?.key !== track?.key;
  const predicted = positionNow();
  if (track === demoTrack && next !== demoTrack) stopDemo();
  // Absorb small Windows timeline corrections without replaying fast words.
  if (!changed && next?.playing && track?.playing && predicted != null && next.position != null) {
    const drift = next.position - predicted;
    if (Math.abs(drift) < .12) next.position = predicted + drift * .2;
  }
  track = next;
  trackReceived = performance.now();
  $('mode').dataset.state = track ? 'active' : 'idle';
  setText('mode-label', track === demoTrack ? 'Demo track' : track?.source ?? 'Windows playback');
  setText('switch-mode', track === demoTrack ? 'Switch to Windows playback' : 'Play the demo track');
  setText('track-title', track?.title || 'No track playing');
  setText('track-artist', track?.artist || track?.source || 'Windows playback');
  const active = Boolean(track && track !== demoTrack);
  $('import').disabled = !active;
  $('import').title = active ? 'Import time-stamped lyrics for this track' : 'Start a track in Windows to import lyrics';
  if (changed || (track?.artwork && $('artwork').hidden)) {
    coverTheme = null;
    const art = $('artwork');
    art.onload = () => { coverTheme = sampleCover(art); setPalette(); };
    art.onerror = () => { art.hidden = true; };
    art.hidden = !track?.artwork;
    if (track?.artwork) art.src = track.artwork;
    else art.removeAttribute('src');
    setPalette();
  }
  if (changed) {
    scrub = false;
    updateTicker();
    syncMeter();
    lookup();
  } else if (!track && state !== (mediaError ? 'media-error' : 'idle')) {
    lookup();
  } else if (state === 'synced' || state === 'timeline') {
    showLyrics(sourceLines, $('lyric-source').textContent);
  }
  updatePlayer();
}

function lookup() {
  requestId++;
  $('clear').hidden = true;
  send({ type: 'cancelLyrics' });
  if (!track) {
    showState(mediaError ? 'media-error' : 'idle');
    return;
  }
  if (track === demoTrack) {
    showLyrics(demoLines, 'BUILT-IN DEMO');
    return;
  }
  const imported = store.get(importKey(), null);
  if (typeof imported === 'string') {
    const cues = parseLrc(imported);
    if (cues.some(cue => cue.text)) {
      $('clear').hidden = false;
      showLyrics(cues, 'IMPORTED LRC');
      return;
    }
  }
  if (!track.artist) {
    showState('no-artist');
    return;
  }
  showState('loading');
  send({ type: 'lyrics', id: requestId, key: track.key });
}

const emptyStates = {
  idle: ['WAITING', 'Play something', 'Start a song in a Windows player and its lyrics will appear here when available.'],
  'media-error': ['WINDOWS PLAYBACK', 'Waiting for Windows', 'Aftertone is reconnecting to the Windows media session.'],
  loading: ['LOOKING UP LYRICS', 'Finding the words', 'Searching for timed lyrics.'],
  missing: ['LYRICS UNAVAILABLE', 'No lyrics found', 'You can import a timestamped LRC file for this track.'],
  'no-artist': ['TRACK INFO', 'Artist unavailable', 'This player shared a title only. Import an LRC file to add lyrics.'],
  failed: ['LOOKUP OFFLINE', 'Couldn’t load lyrics', 'Retry the search or import an LRC file for this track.'],
  instrumental: ['INSTRUMENTAL', 'Let it play', 'This track is listed as instrumental.'],
  timeline: ['TIMING UNAVAILABLE', 'Waiting for timing', 'This player hasn’t shared a playback position with Windows.']
};

function showState(kind, source = '') {
  document.querySelectorAll('.title-copy').forEach(copy => copy.remove());
  $('intro').hidden = true;
  $('backing').hidden = true;
  lastBacking = null;
  clearIllustration();
  resetBoard();
  state = kind;
  lastLine = -2;
  $('lyrics').hidden = kind !== 'synced';
  $('plain').hidden = kind !== 'plain';
  $('empty').hidden = kind === 'loading' || !(kind in emptyStates);
  if (kind === 'loading') showIntro(0, Infinity);
  $('retry').hidden = kind !== 'failed';
  $('import-empty').hidden = !['missing', 'failed', 'no-artist'].includes(kind);
  $('try-demo').hidden = !['idle', 'media-error'].includes(kind);
  setText('line-count', '');
  setText('lyric-source', source);
  if (kind in emptyStates) {
    const [badge, title, copy] = emptyStates[kind];
    setText('lyric-status', badge);
    setText('empty-title', title);
    setText('empty-copy', copy);
  } else {
    setText('lyric-status', kind === 'synced' ? 'LINE SYNC' : 'UNSYNCED LYRICS');
  }
}

function showLyrics(cues, source) {
  if (sourceLines !== cues) {
    sourceLines = cues;
    director.bpm=director.energy=director.beat=director.drop=0;director.lastBeat=-Infinity;
    const vocals = splitVocals(cues);
    backing = vocals.backing;
    lines = wordTimeline(vocals.lead, track.duration, track === demoTrack);
    kinetic.prepare(lines);
    introEnd = Math.min(lines.find(event => event.text)?.time ?? Infinity, backing[0]?.time ?? Infinity);
    lastBacking = null;
    $('backing').hidden = true;
    lastLine = -2;
  }
  const kind = track?.position == null ? 'timeline' : 'synced';
  if (state !== kind || $('lyric-source').textContent !== source) showState(kind, source);
}

function useLyrics(result, error) {
  const source = result?.source ?? 'LRCLIB';
  if (error) return showState('failed');
  const timed = result?.timedLines?.filter(line => line && (line.startMs != null || line.words?.[0]?.startMs != null))
    .map(line => ({
      time: (line.startMs ?? line.words[0].startMs) / 1000,
      text: line.text ?? '', end: line.endMs == null ? null : line.endMs / 1000,
      words: line.words?.filter(word => word?.startMs != null && word.text?.trim())
        .map(word => ({ time: word.startMs / 1000, text: word.text.trim() }))
    }));
  if (timed?.some(line => line.words?.length)) return showLyrics(timed, source);
  const cues = parseLrc(result?.syncedLyrics ?? '');
  if (cues.some(line => line.text)) return showLyrics(cues, source);
  if (result?.instrumental) return showState('instrumental', source);
  if (result?.plainLyrics?.trim()) {
    showState('plain', source);
    setText('plain', result.plainLyrics);
    $('plain').scrollTop = 0;
    return;
  }
  showState('missing');
}

function splitVocals(cues) {
  const lead = [];
  const backing = [];
  const credits = /^(?:作词|作曲|编曲|制作人|混音|录音|词|曲|lyrics by|written by|produced by)\s*[:：]/i;
  const section = /^\[(?:verse|chorus|bridge|intro|outro|hook|pre-chorus)\b[^\]]*\]$/i;
  for (const [i, cue] of cues.entries()) {
    if (credits.test(cue.text.trim()) || section.test(cue.text.trim())) continue;
    const inline = /<\d+:\d{1,2}(?:\.\d+)?>/g;
    const markers = [...cue.text.matchAll(inline)];
    const clean = cue.text.replace(inline, '');
    const groups = [...clean.matchAll(/\([^()]+\)|（[^（）]+）|\[[^\[\]]+\]/gu)];
    if (!groups.length) {
      lead.push(cue);
      continue;
    }
    const words = cue.words?.length ? cue.words : markers.map((match, j) => {
      const [min,sec] = match[0].slice(1,-1).split(':');
      return {text:cue.text.slice(match.index+match[0].length,markers[j+1]?.index).trim(),
        time:Number(min)*60 + Number(sec) - (cue.shift ?? 0)};
    });
    const timed = [];
    let inside = false;
    let group = -1;
    for (const word of words) {
      if (/[（(\[]/.test(word.text)) { inside = true; group++; }
      if (inside) (timed[group] ??= []).push(word);
      if (/[）)\]]/.test(word.text)) inside = false;
    }
    const text = clean.replace(/\([^()]+\)|（[^（）]+）|\[[^\[\]]+\]/gu,' ').replace(/\s+/g,' ').trim();
    const next = cue.end ?? cues[i+1]?.time ?? cue.time + 3;
    for (const [j, match] of groups.entries()) {
      const time = timed[j]?.[0].time ?? cue.time;
      const end = Math.max(time + .85, Math.min(time + 5, next, timed[j+1]?.[0].time ?? Infinity));
      backing.push({time,end,text:match[0],words:timed[j]});
    }
    if (text) {
      const excluded = new Set(timed.flat());
      const main = words.filter(w => !excluded.has(w) && w.text);
      lead.push({...cue,text,words:excluded.size ? main : [],time:main[0]?.time ?? cue.time,end:next});
    }
  }
  return {lead,backing:backing.sort((a,b)=>a.time-b.time)};
}

function showIntro(time, end) {
  const title = $('intro');
  if (!track) return;
  const changed = title.hidden || $('intro-title').textContent !== track.title;
  title.hidden = false;
  if (changed) {
    document.querySelectorAll('.title-copy').forEach(copy => copy.remove());
    setText('intro-title',track.title);
    setText('intro-artist',track.artist);
    fitTitle();
  }
  const settle = end > 2.5 && end - time <= Math.min(end * .35, 3.2);
  title.classList.toggle('settled',settle);
  title.classList.toggle('still',!motion);
}

function fitTitle() {
  const title = $('intro-title');
  if ($('intro').hidden) return;
  title.style.removeProperty('font-size');
  const ratio = Math.min(1, $('stage').clientWidth * .84 / title.offsetWidth);
  title.style.fontSize = parseFloat(getComputedStyle(title).fontSize) * ratio + 'px';
}
window.addEventListener('resize', fitTitle);

let backingSlot = -1;
function placeBacking(layer) {
  // Read the transformed bounds after this frame's camera and word changes.
  const stage = $('stage').getBoundingClientRect();
  const width = stage.width, height = stage.height;
  const occupied = [];
  function avoid(node) {
    const r = node.getBoundingClientRect();
    if (r.width && r.height) occupied.push(r);
  }
  const immersed = document.body.classList.contains('immersed');
  if (!immersed) {
    document.querySelectorAll('.brand,.top-actions,.player,.stage-foot,#lyric-status').forEach(avoid);
  } else avoid(document.querySelector('.track'));
  avoid($('settings-panel'));
  if (!$('intro').hidden) avoid($('intro-title'));
  if (!$('kinetic').hidden) {
    $('kinetic').shadowRoot.querySelectorAll('.u.on').forEach(avoid);
  }
  if (!$('active-line').hidden) {
    const active=$('active-line');
    if (!active.dataset.layout) avoid(active);
    else {
      for (let i=0;i<=active.visibleStep;i++) avoid(active.tokens[i]);
      active.querySelectorAll('b').forEach(avoid);
    }
    $('trail').querySelectorAll('.composition').forEach(avoid);
  }
  const pad = Math.max(6, Math.min(16, width * .01));
  const box = layer.getBoundingClientRect();
  const top = immersed ? height * .057 : Math.max(height * .078,height <= 520 ? 55 : 68);
  const bottom = height - box.height - (immersed ? height * .075 : height <= 520 ? 81 : 111);
  const left = width * .05, right = width - left - box.width, center = (width - box.width) / 2;
  const slots = [[right,top],[left,top],[right,bottom],[left,bottom],[center,top],[center,bottom],
    [center,18],[right,height*.26],[left,height*.26],[right,bottom-height*.17],[left,bottom-height*.17]];
  const clear = ([x,y]) => {
    if (x<0 || y<0 || x+box.width>width || y+box.height>height) return false;
    x += stage.left; y += stage.top;
    return occupied.every(r=>x+box.width+pad<=r.left || x>=r.right+pad ||
      y+box.height+pad<=r.top || y>=r.bottom+pad);
  };
  // Stay put until the camera or a growing phrase reaches the caption.
  if (!slots[backingSlot] || !clear(slots[backingSlot])) backingSlot=slots.findIndex(clear);
  let spot=slots[backingSlot];
  if (!spot) {
    // Try the gaps immediately above and below moving words on either edge.
    for (const r of occupied) {
      const above=r.top-stage.top-pad-box.height, below=r.bottom-stage.top+pad;
      spot=[[right,above],[left,above],[right,below],[left,below]].find(clear);
      if (spot) break;
    }
  }
  if (!spot) {
    // A close-up can cover the entire stage. Resume as soon as an edge clears.
    layer.style.visibility='hidden';
    return;
  }
  const [x,y]=spot;
  layer.style.left=Math.round(x)+'px';
  layer.style.top=Math.round(y)+'px';
  layer.style.visibility='visible';
}

function renderBacking(now) {
  const cue = backing.findLast(item => item.time <= now && now < item.end);
  const layer = $('backing');
  if (cue !== lastBacking) {
    lastBacking = cue;
    backingSlot = -1;
    layer.hidden = !cue;
    if (cue && motion) layer.animate([{opacity:0},{opacity:1}],{duration:140});
  }
  if (!cue) return;
  const text = cue.words ? cue.words.filter(w=>w.time<=now).map(w=>w.text).join(' ') : cue.text;
  setText('backing',text);
  placeBacking(layer);
  layer.style.opacity = motion ? clamp((cue.end-now)/.28,0,1) : 1;
}

function wordTimeline(cues, duration, demo) {
  const events = [];
  for (const [i, cue] of cues.entries()) {
    const next = cues[i + 1]?.time ?? duration ?? cue.time + 4;
    const end = Math.min(next, cue.end ?? next);
    const markers = [...cue.text.matchAll(/<(\d+):(\d{1,2})(?:\.(\d+))?>/g)];
    let words = cue.words;
    if (markers.length) {
      const prefix = cue.text.slice(0, markers[0].index).trim();
      words = prefix ? [{ time: cue.time, text: prefix }] : [];
      for (const [j, marker] of markers.entries()) {
        const time = Number(marker[1]) * 60 + Number(marker[2]) + Number('0.' + (marker[3] ?? 0)) - (cue.shift ?? 0);
        const text = cue.text.slice(marker.index + marker[0].length, markers[j + 1]?.index).trim();
        words.push({ time, text });
      }
    }
    // Some word maps omit part of the printed line. Keep the complete text,
    // anchoring any missing words between their nearest timed neighbours.
    if (!markers.length && words?.length && cue.text.trim()) {
      words = completeWords(cue, words, end);
    }
    const label = demo ? 'DEMO' : words?.length ? 'WORD SYNC' : 'ESTIMATED';
    if (!words?.length) words = [{time: cue.time, text: cue.text}];
    for (const [j, word] of words.entries()) {
      const pieces = word.text.split(/\s+/);
      const stop = words[j + 1]?.time ?? end;
      const span = Math.min(Math.max(0, stop - word.time), pieces.length * (demo ? 1 : .53));
      const weights = pieces.map(piece => demo ? 1 : Math.sqrt(Math.min(9, piece.length + 1)));
      const total = weights.reduce((sum, n) => sum + n, 0);
      let time = word.time;
      for (const [k, text] of pieces.entries()) {
        if (text) events.push({ time, text, phrase: i, label: (pieces.length > 1 || word.estimated) && !demo ? 'ESTIMATED' : label });
        time += span * weights[k] / total;
      }
    }
    // Let the last word settle before the next phrase takes over.
    const release = Math.max(!cue.end && next-cue.time>9 ? cue.time+3 : end, (events.at(-1)?.time ?? end) + .36);
    if (next - release > 1.65 || i === cues.length - 1)
      events.push({ time: Math.min(next, release + .65), text: '', label });
  }
  events.sort((a,b) => a.time - b.time);
  score(events);
  let cue;
  for (const event of events) {
    const effect = effectFor(event.text);
    if (effect) cue = { effect, time: event.time };
    if (cue && event.time - cue.time < 1.4) event.cue = cue;
  }
  return events;
}

function completeWords(cue, words, end) {
  const printed = cue.text.trim().split(/\s+/);
  const key = text => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  if (printed.length <= words.length || key(printed.join('')) === key(words.map(w => w.text).join(''))) return words;
  const result = [];
  let cursor = 0;
  for (const word of words) {
    const target = key(word.text);
    const at = printed.findIndex((text, i) => i >= cursor && key(text) === target);
    if (at < 0) return words;
    while (cursor < at) result.push({text: printed[cursor++], estimated:true});
    result.push({...word, text:printed[cursor++]});
  }
  while (cursor < printed.length) result.push({text:printed[cursor++], estimated:true});
  for (let i = 0; i < result.length; i++) {
    if (!result[i].estimated) continue;
    let stop = i + 1;
    while (result[stop]?.estimated) stop++;
    const start = result[i-1]?.time ?? cue.time;
    const span = Math.max(0, (result[stop]?.time ?? end) - start);
    const first = i === 0 ? 0 : i - 1;
    for (let j=i; j<stop; j++) result[j].time = start + span * (j-first)/(stop-first);
    i = stop - 1;
  }
  return result;
}

let lastSongTime = null;
let lastRenderTime = 0;
function renderLyrics(position) {
  if (state !== 'synced' || position === null) return;
  const now = position + offset + kinetic.correction(position);
  const index = lineAt(now);
  const interlude = index>=0 && !lines[index].text && lines[index+1]?.time-lines[index].time>5;
  if (now < introEnd || interlude) showIntro(now,interlude?lines[index+1].time:introEnd);
  else if (!$('intro').hidden) {
    $('intro').hidden = true;
    if (motion && now - introEnd < .3) {
      const copy = $('intro').cloneNode(true);
      copy.hidden = false;
      copy.removeAttribute('id');
      copy.classList.add('title-copy');
      for (const child of copy.children) child.removeAttribute('id');
      $('stage').append(copy);
      const fade = copy.animate([{opacity:.36,translate:'0 0'},{opacity:0,translate:'0 -14vh'}],
        {duration:300,easing:'ease-out',fill:'forwards'});
      fade.onfinish = () => copy.remove();
    }
  }

  if (decorations && motion && (hasIllustration || lines[index]?.cue)) paintIllustration(lines[index]?.cue, now);
  const frameTime = performance.now();
  const elapsed = (frameTime - lastRenderTime) / 1000 * (track.rate || 1);
  const jump = lastLine === -2 || lastSongTime == null || now < lastSongTime - .25 ||
    now - lastSongTime > Math.min(2,elapsed + 1.1);
  lastRenderTime = frameTime;
  lastSongTime = now;
  if (!jump && index <= lastLine) {
    kinetic.anticipate(now,index);
    kinetic.tick(now);
    renderBacking(now);
    return;
  }
  // The system preference initializes motion. An explicit setting takes precedence.
  const animate = motion;
  if (jump || !animate) resetBoard();
  if(jump && !animate) $('active-line').phrase=null;
  if (jump) { director.lastDive=-Infinity; director.hop=0; }
  const first = jump || !poster ? index : lastLine + 1;
  for (let n = first; n <= index; n++) displayCue(n, now, animate, !jump);
  lastLine = index;
  kinetic.tick(now);
  renderBacking(now);
}

function displayCue(index, now, animate, continuous) {
  const event = lines[index];
  const active = $('active-line');
  const word = event?.text ?? '';
  setText('lyric-status', event?.label ?? lines[0]?.label ?? '');
  if(kinetic.wants(event)){
    if(!kinetic.active()) {
      resetBoard();
      active.removeAttribute('data-layout');
      active.phrase=null;
      active.replaceChildren();
    }
    kinetic.show(event);
    if(index!==lineAt(now))kinetic.tick(now);
    return;
  }
  if(kinetic.active()){
    kinetic.leave();
    if(animate) $('focus').animate([{opacity:.1,scale:.92},{opacity:1,scale:1}],{duration:220});
  }
  const remaining = (lines[index + 1]?.time - now) / (track.rate || 1);
  if (continuous && animate && poster && active.dataset.layout && active.phrase !== event?.group)
    moveBoard(active, event ?? { sequence: 0 });
  director.section=event?.section||"verse";
  if (poster && word) revealPhrase(active, event, animate, remaining);
  else {
    active.getAnimations().forEach(animation => animation.cancel());
    active.className = 'active-line';
    active.removeAttribute('data-layout');
    enterWord(active, word, animate, remaining);
  }
  if (animate && word) scenePulse = 1;
  active.dataset.effect = decorations ? effectFor(word) : '';
}

function positionNow() {
  if (track === demoTrack) {
    return clamp(demoNode ? demoPosition + Math.max(0, demoAudio.currentTime - demoAnchor) : demoPosition, 0, demoTrack.duration);
  }
  if (track?.position == null) return null;
  const elapsed = track.playing ? (performance.now() - trackReceived) / 1000 * track.rate : 0;
  return clamp(track.position + elapsed, 0, track.duration ?? Infinity);
}

function clock(seconds) {
  if (seconds == null) return '–:––';
  const n = Math.floor(seconds);
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
}

function updatePlayer() {
  const playing = track === demoTrack ? Boolean(demoNode) : Boolean(track?.playing);
  $('play').dataset.playing = String(playing);
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  setText('play-health', playing ? '❚❚' : '▶');
  $('play').disabled = !track?.canToggle;
  $('previous').disabled = !track?.canPrevious;
  $('next').disabled = !track?.canNext;
  $('seek').disabled = !track?.canSeek;
  setText('duration', clock(track?.duration));
}

function updateProgress(position) {
  const seek = $('seek');
  const value = scrub ? Number(seek.value) : position != null && track?.duration ? position / track.duration * 1000 : 0;
  if (!scrub) seek.value = value;
  seek.style.background = 'linear-gradient(90deg, var(--accent) ' + value / 10 + '%, #334246 ' + value / 10 + '%)';
  const time = scrub ? value / 1000 * track.duration : position;
  const label = clock(time);
  setText('elapsed', label);
  if (seek.getAttribute('aria-valuetext') !== label) seek.setAttribute('aria-valuetext', label);
}

function demoSound() {
  // An original, looping harmonic bed synthesized locally. The audio clock drives the demo lyrics.
  const rate = demoAudio.sampleRate;
  const duration = demoTrack.duration;
  const buffer = demoAudio.createBuffer(2, duration * rate, rate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const chords = [[45, 52, 59, 60], [41, 48, 55, 57], [48, 55, 62, 64], [43, 50, 57, 59]];
  const frequency = note => 440 * 2 ** ((note - 69) / 12);
  const tau = Math.PI * 2;
  const beat = .5;
  for (let section = 0; section * 4 < duration; section++) {
    const start = section * 4;
    const notes = chords[section % chords.length];
    for (let voice = 0; voice < notes.length; voice++) {
      const pitch = frequency(notes[voice]);
      const pan = .25 + voice * .16;
      for (let i = 0; i < rate * 4.65 && start * rate + i < left.length; i++) {
        const t = i / rate;
        const env = Math.min(1, t / .5, (4.65 - t) / .95);
        const vibrato = .3 * Math.sin(t * (2.1 + voice * .2));
        const phase = tau * pitch * t + vibrato;
        const wave = env * (.029 * Math.sin(phase) + .008 * Math.sin(phase * 2.003));
        left[start * rate + i] += wave * (1 - pan);
        right[start * rate + i] += wave * pan;
      }
    }
    for (let step = 0; step < 8; step++) {
      const startSample = Math.floor((start + step * beat) * rate);
      const pitch = frequency(notes[[0, 2, 1, 3, 0, 1, 2, 3][step]] + 12);
      for (let i = 0; i < rate * 1.05 && startSample + i < left.length; i++) {
        const t = i / rate;
        const env = Math.min(1, t / .017) * Math.exp(-5 * t);
        const phase = tau * pitch * t;
        const wave = env * (.066 * Math.sin(phase) + .013 * Math.sin(phase * 2.01));
        if (step === 0 || step === 3 || step === 5 || step === 6) {
          const sub = .24 * Math.min(1, t * 170) * Math.exp(-4.2 * t) *
            Math.sin(tau * (frequency(notes[0] - 12) * t + 2.4 * (1 - Math.exp(-38 * t))));
          left[startSample + i] += sub;
          right[startSample + i] += sub;
        }
        if (step % 4 === 2 && t < .32) {
          const snare = (.13 * (Math.random() - .5) + .07 * Math.sin(tau * 190 * t)) * Math.exp(-21 * t);
          left[startSample + i] += snare;
          right[startSample + i] += snare;
        }
        left[startSample + i] += wave * (step % 2 ? .54 : .87);
        right[startSample + i] += wave * (step % 2 ? .87 : .54);
      }
    }
  }
  for (let i = left.length - 1; i >= 0; i--) {
    const echo = Math.floor(rate * .36);
    const fade = Math.min(1, (left.length - i) / (rate * 1.4));
    left[i] = (left[i] + (i > echo ? right[i - echo] * .24 : 0)) * fade;
    right[i] = (right[i] + (i > echo ? left[i - echo] * .24 : 0)) * fade;
  }
  return buffer;
}

async function playDemo() {
  if (demoStarting || demoNode || track !== demoTrack) return;
  demoStarting = true;
  try {
    demoAudio ??= new AudioContext();
    await demoAudio.resume();
    if (track !== demoTrack) return;
    demoBuffer ??= demoSound();
    const node = demoAudio.createBufferSource();
    const gain = demoAudio.createGain();
    gain.gain.value = .65;
    node.buffer = demoBuffer;
    connectDemoMeter(demoAudio, node, gain);
    if (demoPosition >= demoTrack.duration) demoPosition = 0;
    demoAnchor = demoAudio.currentTime;
    demoNode = node;
    node.onended = () => {
      node.disconnect();
      gain.disconnect();
      if (demoNode !== node) return;
      demoNode = null;
      demoPosition = demoTrack.duration;
      updatePlayer();
    };
    node.start(demoAnchor, demoPosition);
  } catch {
    demoNode = null;
    notice('Demo audio could not start.');
  } finally { demoStarting = false; updatePlayer(); }
}

function stopDemo() {
  if (!demoNode) return;
  demoPosition = positionNow();
  const node = demoNode;
  demoNode = null;
  node.stop();
  updatePlayer();
}

function transport(action, position = 0) {
  if (track === demoTrack) {
    if (action === 'toggle') {
      if (demoNode) stopDemo();
      else void playDemo();
    } else {
      const resume = Boolean(demoNode);
      stopDemo();
      demoPosition = action === 'previous' ? 0 : position;
      if (resume && demoPosition < demoTrack.duration) void playDemo();
    }
  } else if (track) {
    send({ type: 'transport', key: track.key, action, position });
  }
}

function notice(message) {
  clearTimeout(toastTimer);
  setText('toast', message);
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3400);
}

function settings(open) {
  $('settings-panel').hidden = !open;
  $('settings').setAttribute('aria-expanded', String(open));
}
function applyStyle() {
  resetBoard();
  document.body.classList.toggle('poster', poster);
  $('poster').checked = poster;
  lastLine = -2;
  setPalette();
}
$('poster').onchange = e => {
  poster = e.target.checked;
  store.set('poster', poster);
  applyStyle();
};
function setPalette() {
  document.documentElement.dataset.palette = palette;
  kinetic.refresh();
  const style = document.documentElement.style;
  const theme = palette === 'auto' ? coverTheme : null;
  for (const key of ['--accent','--accent-rgb','--stage','--page','--panel','--border']) style.removeProperty(key);
  if (poster && palette === 'auto' && !theme) {
    style.setProperty('--accent', '#74f6d5');
    style.setProperty('--accent-rgb', '116,246,213');
  }
  if (theme) {
    style.setProperty('--accent', 'rgb(' + theme.wire + ')');
    style.setProperty('--accent-rgb', theme.wire);
    style.setProperty('--stage', theme.top);
    style.setProperty('--page', theme.bottom);
    style.setProperty('--panel', theme.top);
    style.setProperty('--border', 'rgba(' + theme.wire + ',.19)');
  }
  document.querySelectorAll('.swatch').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.palette === palette)));
  renderScene();
}
function adjustOffset(value) {
  offset = clamp(Math.round(value * 100) / 100, -15, 15);
  store.set('offset', offset);
  const formatted = (offset > 0 ? '+' : '') + offset.toFixed(2) + ' s';
  setText('offset-reset', formatted);
  setText('sync-shift', 'LYRIC TIMING ' + formatted);
  $('sync-shift').hidden = !offset;
}
function selectMode(value) {
  mode = value;
  if (mode === 'windows') hadTrack = true;
  reconcile();
}
function switchMode() { selectMode(track === demoTrack ? 'windows' : 'demo'); }

$('mode').onclick = switchMode;
$('switch-mode').onclick = () => { switchMode(); settings(false); };
$('try-demo').onclick = () => selectMode('demo');
$('settings').onclick = () => settings($('settings-panel').hidden);
$('fullscreen').onclick = () => bridge ? send({ type: 'fullscreen' }) : toggleBrowserFullscreen();
$('pin').onclick = () => send({ type: 'pin' });
$('pin').disabled = !bridge;
$('previous').onclick = () => transport('previous');
$('play').onclick = () => transport('toggle');
$('next').onclick = () => transport('next');
$('retry').onclick = lookup;
$('import').onclick = $('import-empty').onclick = () => $('file').click();
$('clear').onclick = () => { store.remove(importKey()); lookup(); };
$('motion').checked = motion;
$('decorations').checked = decorations;
$('decorations').onchange = e => {
  decorations = e.target.checked;
  store.set('decorations', decorations);
  clearIllustration();
  lastLine = -2;
};
function syncMeter() {
  kinetic.resetSync();
  resetLevels();
  send({ type: 'reactive', enabled: Boolean(motion && reactive && track && track !== demoTrack) });
  $('reactive').disabled = !motion;
  setText('meter-info', track === demoTrack ? 'Demo audio' : 'Default PC output');
}
$('reactive').checked = reactive;
$('reactive').onchange = e => { reactive = e.target.checked; store.set('reactive', reactive); syncMeter(); renderScene(); };
$('motion').onchange = e => {
  motion = e.target.checked;
  updateTicker();
  store.set('motion', motion);
  clearIllustration();
  applyStyle();
  syncMeter();
  renderScene();
};
$('offset-up').onclick = () => adjustOffset(offset + .05);
$('offset-down').onclick = () => adjustOffset(offset - .05);
$('offset-reset').onclick = () => adjustOffset(0);
document.querySelectorAll('.swatch').forEach(button => {
  button.onclick = () => { palette = button.dataset.palette; store.set('palette', palette); setPalette(); };
});

$('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !track || track === demoTrack) return;
  if (file.size > 300000) return notice('Choose an LRC file smaller than 300 KB.');
  const key = track.key;
  try {
    const text = await file.text();
    const cues = parseLrc(text);
    if (!cues.some(cue => cue.text)) return notice('This file has no timestamped lyric lines.');
    if (track?.key !== key) return notice('The track changed. Start it again to import these lyrics.');
    const saved = store.set(importKey(), text);
    requestId++;
    send({ type: 'cancelLyrics' });
    $('clear').hidden = !saved;
    showLyrics(cues, 'IMPORTED LRC');
    settings(false);
    notice(saved ? 'Lyrics imported for this track.' : 'Lyrics imported for this session.');
  } catch { notice('Aftertone couldn’t read this file.'); }
};

$('seek').oninput = () => { scrub = true; updateProgress(positionNow()); };
$('seek').onchange = () => {
  if (track?.duration) transport('seek', Number($('seek').value) / 1000 * track.duration);
  scrub = false;
};
$('seek').onpointercancel = () => { scrub = false; };
$('seek').onblur = () => { scrub = false; };

let hideTimer;
function revealControls() {
  clearTimeout(hideTimer);
  document.body.classList.remove('immersed');
  if (fullscreen) hideTimer = setTimeout(() => {
    if ($('settings-panel').hidden && !scrub) document.body.classList.add('immersed');
  }, 2100);
}
document.addEventListener('pointermove', revealControls);
document.addEventListener('keydown', revealControls);
function showFullscreen(enabled) {
  fullscreen = enabled;
  document.body.classList.toggle('cinema', enabled);
  revealControls();
  $('fullscreen').setAttribute('aria-pressed', String(enabled));
}
async function toggleBrowserFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { notice('Fullscreen is unavailable.'); }
}
document.addEventListener('fullscreenchange', () => showFullscreen(Boolean(document.fullscreenElement)));
document.addEventListener('pointerdown', e => {
  if (!$('settings-panel').hidden && !$('settings-panel').contains(e.target) && !$('settings').contains(e.target)) settings(false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('settings-panel').hidden) { settings(false); $('settings').focus(); }
    else if (fullscreen && bridge) send({ type: 'exitFullscreen' });
  }
  if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.code === 'Space' && !e.target.closest('button,input,select,summary,[tabindex]') && track?.canToggle) {
    e.preventDefault();
    transport('toggle');
  }
  if (e.target.closest('select')) return;
  if (e.key.toLowerCase() === 'f') $('fullscreen').click();
});

bridge?.addEventListener('message', e => {
  const message = e.data;
  switch (message.type) {
    case 'levels':
      if (motion && reactive && track !== demoTrack) { hit(message.bass, message.snap);kinetic.audio(message.bands); }
      break;
    case 'meter':
      if (track !== demoTrack) setText('meter-info', message.available ? 'Default PC output' : 'Output unavailable · retrying');
      break;
    case 'media':
      if (message.track && message.track.key === liveTrack?.key && !message.track.artwork)
        message.track.artwork = liveTrack.artwork;
      liveTrack = message.track;
      mediaError = Boolean(message.error);
      if (liveTrack) hadTrack = true;
      reconcile();
      break;
    case 'lyrics':
      if (message.id === requestId) useLyrics(message.result, message.error);
      break;
    case 'fullscreen':
      showFullscreen(message.enabled);
      break;
    case 'pin':
      $('pin').setAttribute('aria-pressed', String(message.enabled));
      break;
    case 'notice':
      notice(message.message);
      break;
  }
});

const canvas = $('scene');
const ctx = canvas.getContext('2d', { alpha: false });
const noise = document.createElement('canvas');
noise.width = noise.height = 128;
const noiseContext = noise.getContext('2d');
const noisePixels = noiseContext.createImageData(128, 128);
let seed = 391;
function random() {
  seed = (1664525 * seed + 1013904223) >>> 0;
  return seed / 4294967296;
}
for (let i = 0; i < noisePixels.data.length; i += 4) {
  const tone = random() > .54 ? 223 : 3;
  noisePixels.data[i] = noisePixels.data[i + 1] = noisePixels.data[i + 2] = tone;
  noisePixels.data[i + 3] = random() * 22;
}
noiseContext.putImageData(noisePixels, 0, 0);
const stars = Array.from({ length: 265 }, () => [random(), random(), random()]);
const grain = ctx.createPattern(noise, 'repeat');

function glow(width, height, x, y, radius, vertical, color, strength) {
  ctx.save();
  ctx.translate(x * width, y * height);
  ctx.scale(1, vertical);
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * width);
  fade.addColorStop(0, 'rgba(' + color + ',' + strength + ')');
  fade.addColorStop(.37, 'rgba(' + color + ',' + strength * .48 + ')');
  fade.addColorStop(1, 'rgba(' + color + ',0)');
  ctx.fillStyle = fade;
  ctx.fillRect(-radius * width, -radius * width, radius * width * 2, radius * width * 2);
  ctx.restore();
}

function renderScene() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  // Keep the soft lighting layer inexpensive. Typography stays at native resolution.
  const ratio = Math.min(devicePixelRatio, Math.sqrt(studioDirector.pixels() / (width * height)));
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const color = palettes[palette] ?? coverTheme ?? palettes.jade;
  const base = ctx.createLinearGradient(0, 0, width * .16, height);
  base.addColorStop(0, color.top);
  base.addColorStop(.65, color.bottom);
  base.addColorStop(1, '#080d12');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);
  if (poster && choice("lighting")==="black") { ctx.fillStyle="#030303";ctx.fillRect(0,0,width,height); }
  else if (poster) drawSpotlight(ctx, width, height, color, sceneTime);
  else drawEclipse(ctx, width, height, color, sceneTime);
  ctx.globalAlpha = poster ? .26 : .68;
  ctx.fillStyle = grain;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;
}

new ResizeObserver(renderScene).observe(canvas);
let lastProgress = -Infinity;
function frame(now) {
  const position = positionNow();
  studioDirector.frame(now,position);
  renderLyrics(position);
  if (now - lastProgress >= 65) {
    updateProgress(position);
    lastProgress = now;
  }
  if (motion && now - toneFrame > 31) {
    advanceLevels(now - toneFrame, reactive && Boolean(demoNode));
    sceneTime += mixGain.drift * Math.min(now - toneFrame, 55) / (track?.playing || demoNode ? 1450 : 3600);
    toneFrame = now;
    scenePulse *= .86;
    if(!kinetic.active()) renderScene();
  }
  requestAnimationFrame(frame);
}

studioDirector.init();
directionSettings();
kinetic.init();
applyStyle();
adjustOffset(offset);
reconcile();
requestAnimationFrame(frame);
send({ type: 'ready' });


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
  [15, 'Stay inside the glow'], [21, 'Let the city fall away'],
  [27, 'Every window holds a star'], [33, 'We could follow where they go'],
  [39, 'Leave the morning at the door'], [45, 'Stay inside the glow'],
  [51, 'Till the sky comes back in blue'], [58, '']
].map(([time, text]) => ({ time, text }));
const demoTrack = { key: 'demo', title: 'Windowlight', artist: 'Aftertone Demo', duration: 62,
  position: 17, rate: 1, playing: false, canToggle: true, canPrevious: true, canSeek: true };
const palettes = {
  jade: { top: '#101d22', bottom: '#071013', flare: '75,215,168', blue: '29,106,131', wire: '104,245,196' },
  amber: { top: '#251912', bottom: '#160c0a', flare: '221,131,55', blue: '143,48,38', wire: '254,191,110' },
  violet: { top: '#21182e', bottom: '#100c1e', flare: '147,104,235', blue: '63,75,174', wire: '198,157,255' }
};

let palette = store.get('palette', 'jade');
if (!Object.hasOwn(palettes, palette)) palette = 'jade';
let motion = store.get('motion', !matchMedia('(prefers-reduced-motion: reduce)').matches) === true;
let offset = Number(store.get('offset', 0)) || 0;
let mode = 'auto';
let liveTrack = null;
let mediaError = false;
let hadTrack = false;
let track = null;
let trackReceived = performance.now();
let lines = [];
let state = '';
let lastLine = -2;
let requestId = 0;
let scrub = false;
let toastTimer;
let demoAudio;
let demoBuffer;
let demoNode;
let demoAnchor = 0;
let demoPosition = 17;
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
      cues.push({ time: Math.max(0, Number(min) * 60 + Number(sec) + Number('0.' + (fraction ?? '0')) - shift), text });
    }
  }
  return cues.sort((a, b) => a.time - b.time).reduce((merged, cue) => {
    const previous = merged.at(-1);
    if (previous?.time !== cue.time) merged.push(cue);
    else if (cue.text && previous.text !== cue.text) previous.text = [previous.text, cue.text].filter(Boolean).join(' / ');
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

function reconcile() {
  const next = activeTrack();
  const changed = next?.key !== track?.key;
  if (track === demoTrack && next !== demoTrack) stopDemo();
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
  if (changed) {
    scrub = false;
    const art = $('artwork');
    art.hidden = !track?.artwork;
    if (track?.artwork) art.src = track.artwork;
    else art.removeAttribute('src');
    lookup();
  } else if (!track && state !== (mediaError ? 'media-error' : 'idle')) {
    lookup();
  } else if (state === 'synced' || state === 'timeline') {
    showLyrics(lines, $('lyric-source').textContent);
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
  loading: ['LOOKING UP LYRICS', 'Finding the words', 'Checking LRCLIB for this track.'],
  missing: ['LYRICS UNAVAILABLE', 'No lyrics found', 'You can import a timestamped LRC file for this track.'],
  'no-artist': ['TRACK INFO', 'Artist unavailable', 'This player shared a title only. Import an LRC file to add lyrics.'],
  failed: ['LOOKUP OFFLINE', 'Couldn’t load lyrics', 'Try LRCLIB again or import an LRC file for this track.'],
  instrumental: ['INSTRUMENTAL', 'Let it play', 'This track is listed as instrumental.'],
  timeline: ['TIMING UNAVAILABLE', 'Waiting for timing', 'This player hasn’t shared a playback position with Windows.']
};

function showState(kind, source = '') {
  state = kind;
  lastLine = -2;
  $('lyrics').hidden = kind !== 'synced';
  $('plain').hidden = kind !== 'plain';
  $('empty').hidden = !(kind in emptyStates);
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
  lines = cues;
  const kind = track?.position == null ? 'timeline' : 'synced';
  if (state !== kind || $('lyric-source').textContent !== source) showState(kind, source);
}

function useLyrics(result, error) {
  if (error) return showState('failed');
  const cues = parseLrc(result?.syncedLyrics ?? '');
  if (cues.some(line => line.text)) return showLyrics(cues, 'LRCLIB');
  if (result?.instrumental) return showState('instrumental', 'LRCLIB');
  if (result?.plainLyrics?.trim()) {
    showState('plain', 'LRCLIB');
    setText('plain', result.plainLyrics);
    $('plain').scrollTop = 0;
    return;
  }
  showState('missing');
}

function renderLyrics(position) {
  if (state !== 'synced' || position === null) return;
  const index = lineAt(position + offset);
  if (index === lastLine) return;
  const active = $('active-line');
  const line = lines[index]?.text || '· · ·';
  setText('previous-line', lines[index - 1]?.text || '');
  setText('active-line', line);
  setText('next-line', lines[index + 1]?.text || '');
  setText('line-count', lines[index]?.text ? String(index + 1).padStart(2, '0') + ' / ' + String(lines.length).padStart(2, '0') : '');
  active.className = 'active-line' + (line.length > 67 ? ' extra-long' : line.length > 29 ? ' long' : '');
  if (lastLine !== -2 && motion) {
    void active.offsetWidth;
    active.classList.add('arrive');
    scenePulse = 1;
  }
  lastLine = index;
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
    node.connect(gain).connect(demoAudio.destination);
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
function setPalette() {
  document.documentElement.dataset.palette = palette;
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
$('motion').onchange = e => { motion = e.target.checked; store.set('motion', motion); renderScene(); };
$('offset-up').onclick = () => adjustOffset(offset + .25);
$('offset-down').onclick = () => adjustOffset(offset - .25);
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

function showFullscreen(enabled) {
  fullscreen = enabled;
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
  if (e.code === 'Space' && !e.target.closest('button,input,[tabindex]') && track?.canToggle) {
    e.preventDefault();
    transport('toggle');
  }
  if (e.key.toLowerCase() === 'f') $('fullscreen').click();
});

bridge?.addEventListener('message', e => {
  const message = e.data;
  switch (message.type) {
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
const stars = Array.from({ length: 76 }, () => [random(), random(), random()]);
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
  const ratio = Math.min(devicePixelRatio, 1.7);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const color = palettes[palette];
  const base = ctx.createLinearGradient(0, 0, width * .16, height);
  base.addColorStop(0, color.top);
  base.addColorStop(.65, color.bottom);
  base.addColorStop(1, '#080d12');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);
  glow(width, height, .17, .81, .63, height / width * .58, color.flare, .38 + scenePulse * .09);
  glow(width, height, .80, .69, .67, height / width * .71, color.blue, .38);
  glow(width, height, .56, .26, .64, height / width * 1.04, color.blue, .20);

  const t = sceneTime;
  for (const [x, y, brightness] of stars) {
    const opacity = (.05 + brightness * .30) * (.8 + .2 * Math.sin(t * 3 + x * 40));
    ctx.fillStyle = 'rgba(' + color.wire + ',' + opacity + ')';
    const size = brightness > .93 ? 1.8 : 1;
    ctx.fillRect(x * width, (.12 + y * .74) * height, size, size);
  }

  const wireColor = ctx.createLinearGradient(0, 0, width, 0);
  wireColor.addColorStop(0, 'rgba(' + color.wire + ',.09)');
  wireColor.addColorStop(.19, 'rgba(' + color.wire + ',.67)');
  wireColor.addColorStop(.52, 'rgba(' + color.wire + ',.20)');
  wireColor.addColorStop(.77, 'rgba(' + color.wire + ',.35)');
  wireColor.addColorStop(1, 'rgba(' + color.wire + ',.05)');
  ctx.strokeStyle = wireColor;
  for (let row = 0; row < 31; row++) {
    const depth = row / 30;
    ctx.beginPath();
    ctx.globalAlpha = .26 + depth * .49;
    ctx.lineWidth = row % 7 === 0 ? 1 : .65;
    for (let segment = 0; segment <= 105; segment++) {
      const x = segment / 105;
      const bend = Math.sin(x * 8.6 - t + depth * 2.8) * (.035 + depth * .05);
      const crest = Math.exp(-((x - .20 + depth * .045) ** 2) / .017);
      const farCrest = Math.exp(-((x - .74 - depth * .08) ** 2) / .035);
      const curl = .019 * Math.sin(x * 19 + depth * 5 + t * .83);
      const y = .692 + depth ** 1.63 * .41 - crest * (.050 + depth * .15) - farCrest * .072 + bend + curl;
      if (segment) ctx.lineTo(x * width, y * height);
      else ctx.moveTo(x * width, y * height);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = .46;
  ctx.fillStyle = grain;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;
}

new ResizeObserver(renderScene).observe(canvas);
function frame(now) {
  const position = positionNow();
  renderLyrics(position);
  updateProgress(position);
  if (motion && now - toneFrame > 31) {
    sceneTime += Math.min(now - toneFrame, 55) / (track?.playing || demoNode ? 1450 : 3600);
    toneFrame = now;
    scenePulse *= .86;
    renderScene();
  }
  requestAnimationFrame(frame);
}

setPalette();
adjustOffset(offset);
reconcile();
requestAnimationFrame(frame);
send({ type: 'ready' });

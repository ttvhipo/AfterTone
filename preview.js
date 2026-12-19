// The preview is silent. Respect an explicit pause across scroll and tab changes.
const clip = document.querySelector('#preview');
const toggle = document.querySelector('#preview-toggle');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let requested = !reduced.matches;
let visible = false;

function showState() {
  toggle.setAttribute('aria-label', clip.paused ? 'Play preview' : 'Pause preview');
  toggle.dataset.playing = String(!clip.paused);
}
function syncPlayback() {
  if (requested && visible && !document.hidden) {
    clip.muted = true;
    clip.play().catch(showState);
  } else {
    clip.pause();
  }
}
clip.addEventListener('play', showState);
clip.addEventListener('pause', showState);
function fallback() {
  toggle.hidden = true;
  clip.hidden = true;
  document.querySelector('#still').hidden = false;
}
clip.addEventListener('error', fallback);
toggle.addEventListener('click', () => {
  requested = clip.paused;
  syncPlayback();
});
reduced.addEventListener('change', () => {
  requested = !reduced.matches;
  syncPlayback();
});
document.addEventListener('visibilitychange', syncPlayback);
if (clip.error) fallback();
else {
  showState();
  toggle.hidden = false;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncPlayback();
  }).observe(clip);
}
